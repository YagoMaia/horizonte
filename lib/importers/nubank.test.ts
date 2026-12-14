import {
  buildTransactionFingerprint,
  detectNubankFormat,
  parseNubankContent,
} from './nubank';

const SAMPLE_CARD_CSV = `\uFEFFdate,title,amount
2026-11-02,"Amazon - Parcela 3/6",420.00
2026-11-04,"Supermercado, Extra",185.50
2026-11-05,Pagamento recebido,-2190.00
2026-11-06,Estorno Uber,-32.40
`;

const SAMPLE_CARD_CSV_WITH_CATEGORY = `date,category,title,amount
2026-11-10,transporte,Uber *Trip,24.90
2026-11-11,eletronicos,Kabum (2/4),350.00
`;

const SAMPLE_ACCOUNT_CSV = `Data,Valor,Identificador,Descrição
05/11/2026,6200.00,uuid-sal-001,Transferência recebida pelo Pix - Empresa ACME
08/11/2026,-1850.00,uuid-alu-002,Transferência enviada pelo Pix - Imobiliária Central
10/11/2026,-600.00,uuid-rdb-003,Aplicação RDB - Reserva de Emergência
15/11/2026,-2190.00,uuid-fat-004,Pagamento de fatura
16/11/2026,-89.90,uuid-deb-005,Compra no débito - Padaria Pão Quente
`;

const SAMPLE_OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKACCTFROM>
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261105120000[-3:BRT]
<TRNAMT>6200.00
<FITID>ofx-fit-001
<MEMO>Transferência recebida pelo Pix - Empresa ACME
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261115120000[-3:BRT]
<TRNAMT>-2190.00
<FITID>ofx-fit-002
<MEMO>Pagamento de fatura
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>4010.00
<DTASOF>20261120120000[-3:BRT]
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

describe('Nubank importer (CSV Card, CSV Account, OFX)', () => {
  it('detects all three Nubank export formats automatically', () => {
    expect(detectNubankFormat(SAMPLE_CARD_CSV, 'nubank-2026-11.csv')).toBe('nubank_card_csv');
    expect(detectNubankFormat(SAMPLE_CARD_CSV_WITH_CATEGORY)).toBe('nubank_card_csv');
    expect(detectNubankFormat(SAMPLE_ACCOUNT_CSV, 'NU_123_01NOV2026.csv')).toBe('nubank_account_csv');
    expect(detectNubankFormat(SAMPLE_OFX, 'NU_123.ofx')).toBe('nubank_ofx');
  });

  it('parses Nubank credit card CSV with installments, quoted commas, refunds, and invoice payments', () => {
    const result = parseNubankContent(SAMPLE_CARD_CSV, 'nubank-2026-11.csv');
    expect(result.format).toBe('nubank_card_csv');
    expect(result.transactions).toHaveLength(4);

    const [amazon, market, payment, refund] = result.transactions;

    expect(amazon).toMatchObject({
      date: '2026-11-02',
      description: 'Amazon',
      amount: 420,
      type: 'despesa',
      paymentMethod: 'credito',
      kind: 'credit_purchase',
      installmentNumber: 3,
      totalInstallments: 6,
    });

    expect(market).toMatchObject({
      date: '2026-11-04',
      description: 'Supermercado, Extra',
      amount: 185.5,
      type: 'despesa',
      paymentMethod: 'credito',
    });

    expect(payment).toMatchObject({
      date: '2026-11-05',
      amount: 2190,
      kind: 'invoice_payment',
      skipByDefault: true,
    });

    expect(refund).toMatchObject({
      date: '2026-11-06',
      amount: 32.4,
      type: 'receita',
      kind: 'refund',
    });
  });

  it('parses Nubank credit card CSV with 4-column category header and parenthesized installments', () => {
    const result = parseNubankContent(SAMPLE_CARD_CSV_WITH_CATEGORY);
    expect(result.transactions).toHaveLength(2);
    expect(result.transactions[1]).toMatchObject({
      description: 'Kabum',
      installmentNumber: 2,
      totalInstallments: 4,
      amount: 350,
    });
  });

  it('parses Nubank checking account CSV with UUID externalId and smart kind classification', () => {
    const result = parseNubankContent(SAMPLE_ACCOUNT_CSV, 'nuconta.csv');
    expect(result.format).toBe('nubank_account_csv');
    expect(result.transactions).toHaveLength(5);

    expect(result.transactions[0]).toMatchObject({
      date: '2026-11-05',
      amount: 6200,
      type: 'receita',
      paymentMethod: 'debito',
      externalId: 'uuid-sal-001',
      kind: 'pix_in',
    });
    expect(result.transactions[2]).toMatchObject({
      date: '2026-11-10',
      amount: 600,
      type: 'despesa',
      kind: 'goal_rdb_deposit',
      externalId: 'uuid-rdb-003',
    });
    expect(result.transactions[3]).toMatchObject({
      date: '2026-11-15',
      amount: 2190,
      kind: 'invoice_payment',
      externalId: 'uuid-fat-004',
    });
    expect(result.transactions[4]).toMatchObject({
      date: '2026-11-16',
      amount: 89.9,
      kind: 'debit_purchase',
      externalId: 'uuid-deb-005',
    });
  });

  it('parses Nubank OFX including FITID and official LEDGERBAL statement balance', () => {
    const result = parseNubankContent(SAMPLE_OFX, 'extrato.ofx');
    expect(result.format).toBe('nubank_ofx');
    expect(result.statementBalance).toBe(4010);
    expect(result.statementBalanceDate).toBe('2026-11-20');
    expect(result.transactions).toHaveLength(2);
    expect(result.transactions[0]).toMatchObject({
      externalId: 'ofx-fit-001',
      date: '2026-11-05',
      amount: 6200,
      type: 'receita',
    });
    expect(result.transactions[1]).toMatchObject({
      externalId: 'ofx-fit-002',
      date: '2026-11-15',
      amount: 2190,
      kind: 'invoice_payment',
    });
  });

  it('produces deterministic fingerprints using externalId when present or normalized fields otherwise', () => {
    const fpWithId = buildTransactionFingerprint({
      source: 'nubank_account_csv',
      externalId: 'uuid-sal-001',
      date: '2026-11-05',
      amount: 6200,
      description: 'Salário',
    });
    expect(fpWithId).toBe('ext:uuid-sal-001');

    const fp1 = buildTransactionFingerprint({
      source: 'nubank_card_csv',
      date: '2026-11-02',
      amount: 420.0,
      description: 'Amazon  ',
      installmentNumber: 3,
      totalInstallments: 6,
    });
    const fp2 = buildTransactionFingerprint({
      source: 'nubank_card_csv',
      date: '2026-11-02',
      amount: 420,
      description: 'amazon',
      installmentNumber: 3,
      totalInstallments: 6,
    });
    expect(fp1).toBe(fp2);
  });
});
