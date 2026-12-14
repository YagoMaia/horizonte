import type { TransactionType } from '@/constants/types';
import type { NubankFileFormat } from '@/lib/desktop/types';

export type ParsedTxKind =
  | 'credit_purchase'
  | 'refund'
  | 'invoice_payment'
  | 'pix_in'
  | 'pix_out'
  | 'goal_rdb_deposit'
  | 'goal_rdb_withdraw'
  | 'debit_purchase'
  | 'boleto'
  | 'other';

export interface ParsedBankTransaction {
  fingerprint: string;
  externalId?: string;
  source: NubankFileFormat;
  date: string; // YYYY-MM-DD
  rawDescription: string;
  description: string;
  amount: number; // Always positive
  type: TransactionType;
  paymentMethod: 'debito' | 'credito';
  kind: ParsedTxKind;
  installmentNumber?: number;
  totalInstallments?: number;
  skipByDefault?: boolean;
  notes?: string;
}

export interface NubankParseResult {
  format: NubankFileFormat;
  fileName?: string;
  contentHash: string;
  transactions: ParsedBankTransaction[];
  statementBalance?: number;
  statementBalanceDate?: string;
  periodStart: string | null;
  periodEnd: string | null;
  warnings: string[];
}

/** Platform-agnostic deterministic hash (FNV-1a 64-bit hex) safe in Browser, RN, and Node. */
export function hashStringDeterministic(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTransactionFingerprint(input: {
  source: NubankFileFormat;
  externalId?: string;
  date: string;
  amount: number;
  description: string;
  installmentNumber?: number;
  totalInstallments?: number;
}): string {
  if (input.externalId && input.externalId.trim().length > 0) {
    return `ext:${input.externalId.trim()}`;
  }
  const cents = Math.round(Math.abs(input.amount) * 100);
  const normDesc = normalizeText(input.description);
  const inst =
    input.installmentNumber && input.totalInstallments
      ? `:${input.installmentNumber}/${input.totalInstallments}`
      : '';
  const payload = `${input.source}|${input.date}|${cents}|${normDesc}${inst}`;
  return `fp:${hashStringDeterministic(payload)}`;
}

export function detectNubankFormat(content: string, fileName?: string): NubankFileFormat {
  const cleaned = content.replace(/^\uFEFF/, '').trim();
  if (
    /^OFXHEADER:/i.test(cleaned) ||
    /<OFX>/i.test(cleaned) ||
    /<STMTTRN>/i.test(cleaned) ||
    (fileName && /\.ofx$/i.test(fileName))
  ) {
    return 'nubank_ofx';
  }
  const firstLine = (cleaned.split(/\r?\n/)[0] || '').toLowerCase();
  if (firstLine.includes('identificador') || (firstLine.includes('data') && firstLine.includes('valor'))) {
    return 'nubank_account_csv';
  }
  if (firstLine.includes('date') && firstLine.includes('amount')) {
    return 'nubank_card_csv';
  }
  throw new Error(
    'Formato Nubank não reconhecido. Envie CSV de fatura (date,title,amount), CSV de conta (Data,Valor,Identificador,Descrição) ou arquivo OFX.',
  );
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseBrOrIsoDate(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const ofx = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (ofx) return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  return null;
}

function parseAmountNumber(raw: string): number | null {
  let s = raw.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!s) return null;
  // Handle Brazilian decimal comma when there is no dot or dot is thousand separator
  if (s.includes(',') && (!s.includes('.') || s.lastIndexOf(',') > s.lastIndexOf('.'))) {
    s = s.replace(/\./g, '').replace(',', '.');
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

function extractInstallmentInfo(rawTitle: string): {
  description: string;
  installmentNumber?: number;
  totalInstallments?: number;
} {
  const patterns = [
    /\s*[-–—]\s*parcela\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i,
    /\s+parcela\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i,
    /\s*\((\d{1,2})\s*\/\s*(\d{1,2})\)\s*$/,
    /\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/,
  ];
  for (const re of patterns) {
    const match = re.exec(rawTitle);
    if (match) {
      const num = Number(match[1]);
      const total = Number(match[2]);
      if (Number.isInteger(num) && Number.isInteger(total) && num >= 1 && total >= 2 && num <= total && total <= 60) {
        return {
          description: rawTitle.slice(0, match.index).trim() || rawTitle.trim(),
          installmentNumber: num,
          totalInstallments: total,
        };
      }
    }
  }
  return { description: rawTitle.trim() };
}

function classifyAccountDescription(desc: string, signedAmount: number): {
  kind: ParsedTxKind;
  type: TransactionType;
  skipByDefault?: boolean;
} {
  const norm = normalizeText(desc);
  if (norm.includes('pagamento de fatura') || norm.includes('pagamento fatura')) {
    return { kind: 'invoice_payment', type: 'despesa' };
  }
  if (norm.includes('aplicacao rdb') || norm.includes('dinheiro guardado') || norm.includes('guardar dinheiro')) {
    return { kind: 'goal_rdb_deposit', type: 'despesa' };
  }
  if (norm.includes('resgate rdb') || norm.includes('resgate de dinheiro guardado') || norm.includes('resgate planejamento')) {
    return { kind: 'goal_rdb_withdraw', type: 'receita' };
  }
  if (norm.includes('pix')) {
    return signedAmount >= 0
      ? { kind: 'pix_in', type: 'receita' }
      : { kind: 'pix_out', type: 'despesa' };
  }
  if (norm.includes('compra no debito') || norm.includes('debito')) {
    return { kind: 'debit_purchase', type: 'despesa' };
  }
  if (norm.includes('boleto')) {
    return { kind: 'boleto', type: 'despesa' };
  }
  return { kind: 'other', type: signedAmount >= 0 ? 'receita' : 'despesa' };
}

function parseNubankCardCsv(content: string): { transactions: ParsedBankTransaction[]; warnings: string[] } {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const warnings: string[] = [];
  if (lines.length < 2) return { transactions: [], warnings: ['CSV de fatura vazio.'] };

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h) => normalizeText(h));
  const dateIdx = headers.findIndex((h) => h === 'date' || h === 'data');
  const titleIdx = headers.findIndex((h) => h === 'title' || h === 'descricao' || h === 'description');
  const amountIdx = headers.findIndex((h) => h === 'amount' || h === 'valor');
  const catIdx = headers.findIndex((h) => h === 'category' || h === 'categoria');

  if (dateIdx < 0 || titleIdx < 0 || amountIdx < 0) {
    throw new Error('Cabeçalho do CSV de fatura Nubank inválido (esperado date, title, amount).');
  }

  const transactions: ParsedBankTransaction[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const date = parseBrOrIsoDate(cols[dateIdx] || '');
    const rawTitle = cols[titleIdx] || '';
    const signed = parseAmountNumber(cols[amountIdx] || '');
    if (!date || !rawTitle || signed === null) {
      warnings.push(`Linha ${i + 1} ignorada por formato inválido.`);
      continue;
    }

    const normTitle = normalizeText(rawTitle);
    const isInvoicePayment =
      signed < 0 && (normTitle.includes('pagamento recebido') || normTitle.includes('pagamento de fatura'));

    const inst = extractInstallmentInfo(rawTitle);
    const amount = Math.round(Math.abs(signed) * 100) / 100;
    const kind: ParsedTxKind = isInvoicePayment
      ? 'invoice_payment'
      : signed < 0
        ? 'refund'
        : 'credit_purchase';
    const type: TransactionType = signed < 0 ? 'receita' : 'despesa';
    const categoryNote = catIdx >= 0 && cols[catIdx] ? `Nubank (${cols[catIdx]})` : undefined;

    const fingerprint = buildTransactionFingerprint({
      source: 'nubank_card_csv',
      date,
      amount,
      description: inst.description,
      installmentNumber: inst.installmentNumber,
      totalInstallments: inst.totalInstallments,
    });

    transactions.push({
      fingerprint,
      source: 'nubank_card_csv',
      date,
      rawDescription: rawTitle,
      description: inst.description,
      amount,
      type,
      paymentMethod: 'credito',
      kind,
      installmentNumber: inst.installmentNumber,
      totalInstallments: inst.totalInstallments,
      skipByDefault: isInvoicePayment,
      notes: categoryNote,
    });
  }

  return { transactions, warnings };
}

function parseNubankAccountCsv(content: string): { transactions: ParsedBankTransaction[]; warnings: string[] } {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const warnings: string[] = [];
  if (lines.length < 2) return { transactions: [], warnings: ['CSV de conta Nubank vazio.'] };

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h) => normalizeText(h));
  const dateIdx = headers.findIndex((h) => h === 'data' || h === 'date');
  const amountIdx = headers.findIndex((h) => h === 'valor' || h === 'amount');
  const idIdx = headers.findIndex((h) => h === 'identificador' || h === 'id');
  const descIdx = headers.findIndex((h) => h === 'descricao' || h === 'description' || h === 'title');

  if (dateIdx < 0 || amountIdx < 0 || descIdx < 0) {
    throw new Error('Cabeçalho do CSV de conta Nubank inválido (esperado Data, Valor, Identificador, Descrição).');
  }

  const transactions: ParsedBankTransaction[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const date = parseBrOrIsoDate(cols[dateIdx] || '');
    const signed = parseAmountNumber(cols[amountIdx] || '');
    const rawDesc = cols[descIdx] || '';
    const externalId = idIdx >= 0 && cols[idIdx] ? cols[idIdx].trim() : undefined;

    if (!date || signed === null || !rawDesc) {
      warnings.push(`Linha ${i + 1} ignorada por formato inválido.`);
      continue;
    }

    const classified = classifyAccountDescription(rawDesc, signed);
    const amount = Math.round(Math.abs(signed) * 100) / 100;

    transactions.push({
      fingerprint: buildTransactionFingerprint({
        source: 'nubank_account_csv',
        externalId,
        date,
        amount,
        description: rawDesc,
      }),
      externalId,
      source: 'nubank_account_csv',
      date,
      rawDescription: rawDesc,
      description: rawDesc.trim(),
      amount,
      type: classified.type,
      paymentMethod: 'debito',
      kind: classified.kind,
      skipByDefault: classified.skipByDefault,
    });
  }

  return { transactions, warnings };
}

function extractOfxTag(block: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
  const match = re.exec(block);
  return match ? match[1].trim() : undefined;
}

function parseNubankOfx(content: string): {
  transactions: ParsedBankTransaction[];
  statementBalance?: number;
  statementBalanceDate?: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  const acctType = (extractOfxTag(content, 'ACCTTYPE') || '').toUpperCase();
  const isCreditCard = acctType.includes('CREDIT') || /<CCSTMTRS>/i.test(content);

  const ledgerBlockMatch = /<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|<\/CCSTMTRS>|$)/i.exec(
    content,
  );
  let statementBalance: number | undefined;
  let statementBalanceDate: string | undefined;
  if (ledgerBlockMatch) {
    const balRaw = extractOfxTag(ledgerBlockMatch[1], 'BALAMT');
    const balDateRaw = extractOfxTag(ledgerBlockMatch[1], 'DTASOF');
    if (balRaw) {
      const parsedBal = parseAmountNumber(balRaw);
      if (parsedBal !== null) statementBalance = Math.round(parsedBal * 100) / 100;
    }
    if (balDateRaw) statementBalanceDate = parseBrOrIsoDate(balDateRaw) ?? undefined;
  }

  const transactions: ParsedBankTransaction[] = [];
  const trnRegex = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|<\/BANKTRANLIST>)/gi;
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = trnRegex.exec(content)) !== null) {
    index++;
    const block = match[1];
    const dtRaw = extractOfxTag(block, 'DTPOSTED');
    const amtRaw = extractOfxTag(block, 'TRNAMT');
    const fitId = extractOfxTag(block, 'FITID');
    const memo = extractOfxTag(block, 'MEMO') || extractOfxTag(block, 'NAME') || '';

    const date = dtRaw ? parseBrOrIsoDate(dtRaw) : null;
    const signed = amtRaw ? parseAmountNumber(amtRaw) : null;

    if (!date || signed === null || !memo) {
      warnings.push(`Transação OFX #${index} ignorada por campos ausentes.`);
      continue;
    }

    const amount = Math.round(Math.abs(signed) * 100) / 100;
    if (isCreditCard) {
      const inst = extractInstallmentInfo(memo);
      const norm = normalizeText(memo);
      const isInvPayment = signed > 0 && (norm.includes('pagamento recebido') || norm.includes('pagamento'));
      transactions.push({
        fingerprint: buildTransactionFingerprint({
          source: 'nubank_ofx',
          externalId: fitId,
          date,
          amount,
          description: inst.description,
          installmentNumber: inst.installmentNumber,
          totalInstallments: inst.totalInstallments,
        }),
        externalId: fitId,
        source: 'nubank_ofx',
        date,
        rawDescription: memo,
        description: inst.description,
        amount,
        type: signed > 0 ? 'receita' : 'despesa',
        paymentMethod: 'credito',
        kind: isInvPayment ? 'invoice_payment' : signed > 0 ? 'refund' : 'credit_purchase',
        installmentNumber: inst.installmentNumber,
        totalInstallments: inst.totalInstallments,
        skipByDefault: isInvPayment,
      });
    } else {
      const classified = classifyAccountDescription(memo, signed);
      transactions.push({
        fingerprint: buildTransactionFingerprint({
          source: 'nubank_ofx',
          externalId: fitId,
          date,
          amount,
          description: memo,
        }),
        externalId: fitId,
        source: 'nubank_ofx',
        date,
        rawDescription: memo,
        description: memo.trim(),
        amount,
        type: classified.type,
        paymentMethod: 'debito',
        kind: classified.kind,
        skipByDefault: classified.skipByDefault,
      });
    }
  }

  return { transactions, statementBalance, statementBalanceDate, warnings };
}

export function parseNubankContent(content: string, fileName?: string): NubankParseResult {
  const format = detectNubankFormat(content, fileName);
  const contentHash = hashStringDeterministic(content.replace(/^\uFEFF/, ''));

  let transactions: ParsedBankTransaction[] = [];
  let warnings: string[] = [];
  let statementBalance: number | undefined;
  let statementBalanceDate: string | undefined;

  if (format === 'nubank_card_csv') {
    ({ transactions, warnings } = parseNubankCardCsv(content));
  } else if (format === 'nubank_account_csv') {
    ({ transactions, warnings } = parseNubankAccountCsv(content));
  } else {
    ({ transactions, warnings, statementBalance, statementBalanceDate } = parseNubankOfx(content));
  }

  const dates = transactions.map((t) => t.date).sort();
  return {
    format,
    fileName,
    contentHash,
    transactions,
    statementBalance,
    statementBalanceDate,
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
    warnings,
  };
}
