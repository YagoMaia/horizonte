import type { BackupEnvelopeV2 } from '@/lib/backupSchema';

export type SyncMode = 'desktop_to_mobile' | 'mobile_to_desktop' | 'smart_merge';
export type ConflictPolicy = 'prefer_desktop' | 'prefer_mobile';

export interface SyncConflictItem {
  transactionId: string;
  description: string;
  desktopSummary: string;
  mobileSummary: string;
}

export interface SyncPreview {
  mode: SyncMode;
  conflictPolicy: ConflictPolicy;
  desktopTxCount: number;
  mobileTxCount: number;
  mergedTxCount: number;
  addedFromMobileCount: number;
  addedFromDesktopCount: number;
  deletedOnDesktopCount: number;
  deletedOnMobileCount: number;
  conflicts: SyncConflictItem[];
  desktopCashBalanceBefore: number;
  mobileCashBalanceBefore: number;
  mergedCashBalance: number;
}

export interface LanSyncAddress {
  label: string;
  ip: string;
  url: string;
  kind: 'wifi' | 'tailscale' | 'other';
}

export interface LanSyncServerStatus {
  running: boolean;
  port: number | null;
  addresses: LanSyncAddress[];
  pin: string | null;
  pairedTokenActive: boolean;
  expiresAt: string | null;
  lastSyncedAt: string | null;
  lastClientIp: string | null;
}

export interface MobileLanSyncConfig {
  baseUrl: string;
  recentHosts: string[];
  token: string;
  desktopName?: string;
  lastSyncedAt?: string;
  lastSyncedTxIds: string[];
}

export interface DesktopSyncStatusResponse {
  desktopName: string;
  dbTimestamp: string;
  accountsCount: number;
  transactionsCount: number;
  totalCashBalance: number;
}

export interface SyncPreviewRequest {
  mode: SyncMode;
  conflictPolicy: ConflictPolicy;
  mobileBackup: BackupEnvelopeV2;
  lastSyncedTxIds?: string[];
}

export interface SyncCommitResponse {
  mergedBackup: BackupEnvelopeV2;
  syncedAt: string;
  snapshotId: string;
  preview: SyncPreview;
  syncedTxIds: string[];
}
