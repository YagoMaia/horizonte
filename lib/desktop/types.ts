import type { Transaction, TransactionType } from '@/constants/types';
import type { LanSyncServerStatus } from '@/lib/sync/types';

export type NubankFileFormat = 'nubank_card_csv' | 'nubank_account_csv' | 'nubank_ofx';

export interface ImportedFileRecord {
  sha256: string;
  fileName: string;
  format: NubankFileFormat;
  importedAt: string;
  rowCount: number;
  targetAccountId?: string;
}

export type ReviewActionType =
  | 'add_transaction'
  | 'update_transaction'
  | 'delete_transaction'
  | 'mark_paid'
  | 'create_installments'
  | 'adjust_balance'
  | 'reconcile_invoice';

export interface ReviewAction {
  id: string;
  type: ReviewActionType;
  summary: string;
  rationale: string;
  fingerprint?: string;
  payload: {
    transaction?: Omit<Transaction, 'id'> & { id?: string };
    transactionId?: string;
    patch?: Partial<Transaction>;
    accountId?: string;
    targetBalance?: number;
    description?: string;
    amount?: number;
    date?: string;
    installmentNumber?: number;
    totalInstallments?: number;
    paymentAccountId?: string;
    cardAccountId?: string;
    invoiceTransactionIds?: string[];
    transactionType?: TransactionType;
  };
}

export interface ReviewBatchImpact {
  balanceBefore: number;
  balanceAfter: number;
  balanceDelta: number;
  minProjected90dBefore: number;
  minProjected90dAfter: number;
  criticalDateBefore: string | null;
  criticalDateAfter: string | null;
  addedCount: number;
  updatedCount: number;
  deletedCount: number;
}

export type ReviewBatchStatus = 'pending' | 'applied' | 'rejected';

export interface ReviewBatch {
  id: string;
  title: string;
  summary: string;
  source: 'mcp' | 'nubank_import' | 'gap_analyzer';
  createdAt: string;
  appliedAt?: string;
  rejectedAt?: string;
  status: ReviewBatchStatus;
  snapshotIdBeforeApply?: string;
  actions: ReviewAction[];
  appliedActionIds?: string[];
  impact?: ReviewBatchImpact;
}

export interface SnapshotMeta {
  id: string;
  fileName: string;
  reason: string;
  createdAt: string;
  sizeBytes: number;
}

export interface DesktopState {
  version: '1.0';
  importedFiles: ImportedFileRecord[];
  /** Maps externalId or deterministic fingerprint -> Horizonte Transaction.id */
  externalTxMap: Record<string, string>;
  reviewBatches: ReviewBatch[];
  lanSync?: {
    token?: string;
    lastSyncedAt?: string;
    lastSyncedTxIds?: string[];
  };
}

export interface InboxFileEntry {
  fileName: string;
  filePath: string;
  sizeBytes: number;
  modifiedAt: string;
  sha256: string;
  alreadyImported: boolean;
}

export interface DesktopInfo {
  dataDir: string;
  dbPath: string;
  inboxDir: string;
  snapshotsDir: string;
  snapshotCount: number;
  pendingBatchCount: number;
}

export interface PickedNubankFile {
  fileName: string;
  filePath: string;
  content: string;
}

export interface HorizonteDesktopBridge {
  storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
    multiGet(keys: string[]): Promise<[string, string | null][]>;
    multiSet(entries: [string, string][]): Promise<void>;
    multiRemove(keys: string[]): Promise<void>;
  };
  getInfo(): Promise<DesktopInfo>;
  getDesktopState(): Promise<DesktopState>;
  listInboxFiles(): Promise<InboxFileEntry[]>;
  readInboxFile(fileName: string): Promise<PickedNubankFile>;
  pickNubankFiles(): Promise<PickedNubankFile[]>;
  openDataFolder(sub?: 'root' | 'inbox'): Promise<void>;
  proposeReviewBatch(batch: ReviewBatch): Promise<ReviewBatch>;
  applyReviewBatch(batchId: string, selectedActionIds?: string[]): Promise<{ batch: ReviewBatch; snapshotId: string }>;
  rejectReviewBatch(batchId: string): Promise<ReviewBatch>;
  listSnapshots(): Promise<SnapshotMeta[]>;
  rollbackSnapshot(snapshotId: string): Promise<{ restoredSnapshotId: string }>;
  exportBackupV2(): Promise<{ savedPath: string | null }>;
  importBackupV2(): Promise<{ imported: boolean; txCount?: number }>;
  sync: {
    start(): Promise<LanSyncServerStatus>;
    stop(): Promise<LanSyncServerStatus>;
    getStatus(): Promise<LanSyncServerStatus>;
    revokePairing(): Promise<LanSyncServerStatus>;
    onStatusChanged(cb: () => void): () => void;
  };
  onDbChanged(cb: () => void): () => void;
  onReviewChanged(cb: () => void): () => void;
  onInboxChanged(cb: () => void): () => void;
}
