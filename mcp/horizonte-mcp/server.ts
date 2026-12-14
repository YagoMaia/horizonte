import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { FileStore } from '@/lib/desktop/fileStore';
import { createHorizonteHandlers } from './handlers';

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

const reviewActionSchema = z.object({
  id: z.string().optional(),
  type: z.enum([
    'add_transaction',
    'update_transaction',
    'delete_transaction',
    'mark_paid',
    'create_installments',
    'adjust_balance',
    'reconcile_invoice',
  ]),
  summary: z.string().min(1),
  rationale: z.string().min(1),
  fingerprint: z.string().optional(),
  payload: z.record(z.string(), z.any()),
});

export function buildHorizonteMcpServer(store = new FileStore()) {
  const handlers = createHorizonteHandlers(store);
  const server = new McpServer({
    name: 'horizonte-mcp',
    version: '1.0.0',
  });

  server.tool(
    'horizonte_get_overview',
    'Retorna visão geral do Horizonte: contas, saldos líquidos, cartões de crédito (total em aberto), metas, planejamento e lotes de revisão pendentes.',
    {},
    async () => jsonResult(await handlers.getOverview()),
  );

  server.tool(
    'horizonte_query_transactions',
    'Busca transações do Horizonte com filtros por conta, período (YYYY-MM-DD), tipo, método de pagamento, status paid, faixa de valor e texto.',
    {
      accountId: z.string().optional(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      type: z.enum(['receita', 'despesa', 'transferencia']).optional(),
      paymentMethod: z.enum(['debito', 'credito']).optional(),
      paid: z.boolean().optional(),
      search: z.string().optional(),
      minAmount: z.number().optional(),
      maxAmount: z.number().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
    async (args) => jsonResult(await handlers.queryTransactions(args)),
  );

  server.tool(
    'horizonte_get_projection',
    'Executa o motor de projeção diária do Horizonte (30/60/90 dias), retornando menor saldo, data crítica abaixo da reserva mínima, limite extra disponível hoje/diário e drivers de risco.',
    {
      days: z.number().int().min(7).max(180).optional(),
      referenceDate: z.string().optional(),
    },
    async (args) => jsonResult(await handlers.getProjection(args)),
  );

  server.tool(
    'horizonte_simulate_scenario',
    'Simula uma nova despesa ou receita (inclusive parcelada no cartão) na projeção de 90 dias SEM alterar nenhum dado salvo.',
    {
      type: z.enum(['receita', 'despesa']),
      amount: z.number().positive(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
      installments: z.number().int().min(1).max(120).default(1),
      accountId: z.string().min(1),
      paymentMethod: z.enum(['debito', 'credito']).default('debito'),
      referenceDate: z.string().optional(),
    },
    async (args) => jsonResult(await handlers.simulateScenario(args)),
  );

  server.tool(
    'horizonte_list_inbox_files',
    'Lista os arquivos CSV/OFX do Nubank presentes na pasta inbox/ do Horizonte Desktop, indicando quais já foram importados.',
    {},
    async () => jsonResult(await handlers.listInboxFiles()),
  );

  server.tool(
    'horizonte_parse_nubank_file',
    'Faz parsing de um arquivo CSV (fatura ou NuConta) ou OFX do Nubank. Quando targetAccountId é informado, cruza com o Horizonte, detecta duplicatas/faltantes e opcionalmente cria um ReviewBatch de importação.',
    {
      filePath: z.string().optional(),
      inboxFileName: z.string().optional(),
      content: z.string().optional(),
      fileName: z.string().optional(),
      targetAccountId: z.string().optional(),
      proposeImportBatch: z.boolean().optional(),
      createMissingFutureInstallments: z.boolean().optional(),
    },
    async (args) => jsonResult(await handlers.parseNubankFile(args)),
  );

  server.tool(
    'horizonte_analyze_gaps',
    'Executa diagnóstico completo de gaps financeiros: divergência de saldo real vs Horizonte, lançamentos atrasados pendentes, parcelas futuras ausentes, risco de bitributação em pagamento de fatura, metas fora de sincronia e riscos na projeção de 90 dias.',
    {
      realBalancesByAccountId: z.record(z.string(), z.number()).optional(),
      nubankFilePath: z.string().optional(),
      nubankInboxFileName: z.string().optional(),
      targetAccountId: z.string().optional(),
      referenceDate: z.string().optional(),
    },
    async (args) => jsonResult(await handlers.analyzeGaps(args)),
  );

  server.tool(
    'horizonte_propose_changes',
    'Cria um Lote de Revisão (ReviewBatch) com ações estruturadas e justificativa por item, já simulando o impacto no saldo e na projeção de 90 dias. Aparece instantaneamente na tela Revisão IA do App Desktop.',
    {
      title: z.string().min(1),
      summary: z.string().min(1),
      actions: z.array(reviewActionSchema).min(1),
    },
    async (args) => jsonResult(await handlers.proposeChanges(args as any)),
  );

  server.tool(
    'horizonte_list_review_batches',
    'Lista lotes de revisão (pending, applied ou rejected) com resumo das ações e impacto calculado.',
    {
      status: z.enum(['pending', 'applied', 'rejected']).optional(),
    },
    async (args) => jsonResult(await handlers.listReviewBatches(args.status)),
  );

  server.tool(
    'horizonte_apply_review_batch',
    'Aplica um lote de revisão pendente no banco local (criando snapshot automático antes da escrita atômica). Use somente após revisão ou autorização explícita do usuário.',
    {
      batchId: z.string().min(1),
      selectedActionIds: z.array(z.string()).optional(),
    },
    async (args) => jsonResult(await handlers.applyReviewBatch(args)),
  );

  server.tool(
    'horizonte_reject_review_batch',
    'Marca um lote de revisão pendente como rejeitado.',
    {
      batchId: z.string().min(1),
    },
    async (args) => jsonResult(await handlers.rejectReviewBatch(args.batchId)),
  );

  server.tool(
    'horizonte_rollback_snapshot',
    'Lista snapshots disponíveis (sem argumentos) ou restaura o banco local para um snapshot específico (com snapshotId).',
    {
      snapshotId: z.string().optional(),
    },
    async (args) => jsonResult(await handlers.rollbackSnapshot(args.snapshotId)),
  );

  server.tool(
    'horizonte_backup_v2',
    'Exporta ou importa um arquivo Backup JSON v2.0 (100% compatível com o app Android Horizonte). Na importação, cria snapshot automático antes de sobrescrever.',
    {
      action: z.enum(['export', 'import']),
      filePath: z.string().min(1),
    },
    async (args) => jsonResult(await handlers.backupV2(args)),
  );

  return server;
}

async function main() {
  const server = buildHorizonteMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[horizonte-mcp] fatal error:', err);
    process.exit(1);
  });
}
