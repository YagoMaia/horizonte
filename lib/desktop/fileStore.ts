import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  BackupEnvelopeV2,
  KEY_TO_BACKUP_FIELD,
  STRING_BACKUP_FIELDS,
  createEmptyBackupEnvelope,
  validateBackup,
} from '@/lib/backupSchema';
import type { DesktopInfo, DesktopState, InboxFileEntry, SnapshotMeta } from './types';

const DB_FILE = 'horizonte-db.json';
const DESKTOP_STATE_FILE = 'desktop-state.json';
const LOCK_FILE = 'horizonte-db.lock';
const MAX_SNAPSHOTS = 10;
const STALE_LOCK_MS = 10_000;
const LOCK_TIMEOUT_MS = 8_000;

export function resolveDefaultDataDir(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  if (env.HORIZONTE_DATA_DIR && env.HORIZONTE_DATA_DIR.trim().length > 0) {
    return env.HORIZONTE_DATA_DIR.trim();
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Horizonte');
  }
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Horizonte');
  }
  const xdg = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'Horizonte');
}

function createEmptyDesktopState(): DesktopState {
  return {
    version: '1.0',
    importedFiles: [],
    externalTxMap: {},
    reviewBatches: [],
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sha256(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function atomicWriteFileSync(targetPath: string, content: string): void {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch (err: any) {
    // On Windows, brief file-watcher locks can throw EPERM/EACCES on rename; retry briefly.
    if (err?.code === 'EPERM' || err?.code === 'EACCES' || err?.code === 'EBUSY') {
      fs.copyFileSync(tmpPath, targetPath);
      fs.unlinkSync(tmpPath);
      return;
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup errors
    }
    throw err;
  }
}

export class FileStore {
  readonly dataDir: string;
  readonly dbPath: string;
  readonly desktopStatePath: string;
  readonly lockPath: string;
  readonly snapshotsDir: string;
  readonly inboxDir: string;
  private inProcessQueue: Promise<void> = Promise.resolve();
  private lastWrittenDbHash: string | null = null;
  private lastWrittenStateHash: string | null = null;

  constructor(dataDir?: string) {
    this.dataDir = dataDir ?? resolveDefaultDataDir();
    this.dbPath = path.join(this.dataDir, DB_FILE);
    this.desktopStatePath = path.join(this.dataDir, DESKTOP_STATE_FILE);
    this.lockPath = path.join(this.dataDir, LOCK_FILE);
    this.snapshotsDir = path.join(this.dataDir, 'snapshots');
    this.inboxDir = path.join(this.dataDir, 'inbox');
    this.ensureDirs();
  }

  ensureDirs(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
    fs.mkdirSync(this.inboxDir, { recursive: true });
  }

  /** Used by fs.watch in Electron Main to suppress self-write reload echoes. */
  isOwnDbWrite(): boolean {
    if (!this.lastWrittenDbHash || !fs.existsSync(this.dbPath)) return false;
    try {
      const current = sha256(fs.readFileSync(this.dbPath, 'utf8'));
      return current === this.lastWrittenDbHash;
    } catch {
      return false;
    }
  }

  isOwnDesktopStateWrite(): boolean {
    if (!this.lastWrittenStateHash || !fs.existsSync(this.desktopStatePath)) return false;
    try {
      const current = sha256(fs.readFileSync(this.desktopStatePath, 'utf8'));
      return current === this.lastWrittenStateHash;
    } catch {
      return false;
    }
  }

  private async withFileLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const previous = this.inProcessQueue;
    let releaseQueue!: () => void;
    this.inProcessQueue = new Promise<void>((r) => {
      releaseQueue = r;
    });

    await previous;
    try {
      this.ensureDirs();
      const deadline = Date.now() + LOCK_TIMEOUT_MS;
      let acquired = false;
      while (!acquired) {
        try {
          const fd = fs.openSync(this.lockPath, 'wx');
          fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8');
          fs.closeSync(fd);
          acquired = true;
        } catch (err: any) {
          if (err?.code !== 'EEXIST') throw err;
          // Break stale lock if abandoned by a crashed process
          try {
            const stat = fs.statSync(this.lockPath);
            if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
              fs.unlinkSync(this.lockPath);
              continue;
            }
          } catch {
            // Lock already vanished; retry immediately
            continue;
          }
          if (Date.now() >= deadline) {
            throw new Error('Tempo limite excedido aguardando lock do banco local do Horizonte.');
          }
          await sleep(15 + Math.floor(Math.random() * 25));
        }
      }

      try {
        return await fn();
      } finally {
        try {
          if (fs.existsSync(this.lockPath)) fs.unlinkSync(this.lockPath);
        } catch {
          // ignore
        }
      }
    } finally {
      releaseQueue();
    }
  }

  private readDbUnlocked(): BackupEnvelopeV2 {
    this.ensureDirs();
    if (!fs.existsSync(this.dbPath)) {
      return createEmptyBackupEnvelope();
    }
    const raw = fs.readFileSync(this.dbPath, 'utf8');
    if (!raw.trim()) return createEmptyBackupEnvelope();
    const parsed = JSON.parse(raw);
    const data = validateBackup(parsed);
    return {
      version: '2.0',
      timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : new Date().toISOString(),
      data,
    };
  }

  private writeDbUnlocked(envelope: BackupEnvelopeV2): BackupEnvelopeV2 {
    this.ensureDirs();
    const validatedData = validateBackup(envelope);
    const normalized: BackupEnvelopeV2 = {
      version: '2.0',
      timestamp: new Date().toISOString(),
      data: validatedData,
    };
    const serialized = JSON.stringify(normalized, null, 2);
    this.lastWrittenDbHash = sha256(serialized);
    atomicWriteFileSync(this.dbPath, serialized);
    return normalized;
  }

  async readDb(): Promise<BackupEnvelopeV2> {
    return this.withFileLock(() => this.readDbUnlocked());
  }

  async writeDb(input: unknown): Promise<BackupEnvelopeV2> {
    return this.withFileLock(() => {
      const data = validateBackup(input);
      return this.writeDbUnlocked({
        version: '2.0',
        timestamp: new Date().toISOString(),
        data,
      });
    });
  }

  private readDesktopStateUnlocked(): DesktopState {
    this.ensureDirs();
    if (!fs.existsSync(this.desktopStatePath)) {
      return createEmptyDesktopState();
    }
    try {
      const raw = fs.readFileSync(this.desktopStatePath, 'utf8');
      if (!raw.trim()) return createEmptyDesktopState();
      const parsed = JSON.parse(raw);
      return {
        version: '1.0',
        importedFiles: Array.isArray(parsed.importedFiles) ? parsed.importedFiles : [],
        externalTxMap:
          parsed.externalTxMap && typeof parsed.externalTxMap === 'object' ? parsed.externalTxMap : {},
        reviewBatches: Array.isArray(parsed.reviewBatches) ? parsed.reviewBatches : [],
        lanSync: parsed.lanSync && typeof parsed.lanSync === 'object' ? parsed.lanSync : undefined,
      };
    } catch {
      return createEmptyDesktopState();
    }
  }

  private writeDesktopStateUnlocked(state: DesktopState): DesktopState {
    this.ensureDirs();
    const normalized: DesktopState = {
      version: '1.0',
      importedFiles: state.importedFiles ?? [],
      externalTxMap: state.externalTxMap ?? {},
      reviewBatches: state.reviewBatches ?? [],
      lanSync: state.lanSync,
    };
    const serialized = JSON.stringify(normalized, null, 2);
    this.lastWrittenStateHash = sha256(serialized);
    atomicWriteFileSync(this.desktopStatePath, serialized);
    return normalized;
  }

  async readDesktopState(): Promise<DesktopState> {
    return this.withFileLock(() => this.readDesktopStateUnlocked());
  }

  async writeDesktopState(state: DesktopState): Promise<DesktopState> {
    return this.withFileLock(() => this.writeDesktopStateUnlocked(state));
  }

  /** Atomic read-modify-write across BOTH horizonte-db.json and desktop-state.json under one lock. */
  async mutateAll<T>(
    mutator: (
      db: BackupEnvelopeV2,
      state: DesktopState,
    ) => Promise<{ db: BackupEnvelopeV2; state: DesktopState; result: T }> | {
      db: BackupEnvelopeV2;
      state: DesktopState;
      result: T;
    },
    snapshotReason?: string,
  ): Promise<{ result: T; snapshotId?: string }> {
    return this.withFileLock(async () => {
      const currentDb = this.readDbUnlocked();
      const currentState = this.readDesktopStateUnlocked();
      let snapshotId: string | undefined;
      if (snapshotReason) {
        snapshotId = this.createSnapshotUnlocked(currentDb, snapshotReason).id;
      }
      const { db: nextDb, state: nextState, result } = await mutator(currentDb, currentState);
      this.writeDbUnlocked(nextDb);
      this.writeDesktopStateUnlocked(nextState);
      return { result, snapshotId };
    });
  }

  // --- AsyncStorage-compatible key/value bridge ---

  private readKeyFromDb(db: BackupEnvelopeV2, key: string): string | null {
    const field = KEY_TO_BACKUP_FIELD[key];
    if (!field) return null;
    const value = db.data[field];
    if (value === null || value === undefined) return null;
    if (STRING_BACKUP_FIELDS.has(field)) return String(value);
    return JSON.stringify(value);
  }

  private applyKeyToDb(db: BackupEnvelopeV2, key: string, rawValue: string | null): void {
    const field = KEY_TO_BACKUP_FIELD[key];
    if (!field) return;
    if (rawValue === null) {
      db.data[field] = field === 'accounts' || field === 'transactions' ? [] : null;
      return;
    }
    if (STRING_BACKUP_FIELDS.has(field)) {
      db.data[field] = rawValue;
    } else {
      db.data[field] = JSON.parse(rawValue);
    }
  }

  async getItem(key: string): Promise<string | null> {
    const db = await this.readDb();
    return this.readKeyFromDb(db, key);
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.withFileLock(() => {
      const db = this.readDbUnlocked();
      this.applyKeyToDb(db, key, value);
      this.writeDbUnlocked(db);
    });
  }

  async removeItem(key: string): Promise<void> {
    await this.withFileLock(() => {
      const db = this.readDbUnlocked();
      this.applyKeyToDb(db, key, null);
      this.writeDbUnlocked(db);
    });
  }

  async multiGet(keys: string[]): Promise<[string, string | null][]> {
    const db = await this.readDb();
    return keys.map((key) => [key, this.readKeyFromDb(db, key)]);
  }

  async multiSet(entries: [string, string][]): Promise<void> {
    await this.withFileLock(() => {
      const db = this.readDbUnlocked();
      for (const [key, value] of entries) {
        this.applyKeyToDb(db, key, value);
      }
      this.writeDbUnlocked(db);
    });
  }

  async multiRemove(keys: string[]): Promise<void> {
    await this.withFileLock(() => {
      const db = this.readDbUnlocked();
      for (const key of keys) {
        this.applyKeyToDb(db, key, null);
      }
      this.writeDbUnlocked(db);
    });
  }

  // --- Rolling Snapshots & Rollback ---

  private createSnapshotUnlocked(db: BackupEnvelopeV2, reason: string): SnapshotMeta {
    this.ensureDirs();
    const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'snapshot';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rand = Math.random().toString(36).slice(2, 6);
    const id = `${stamp}_${safeReason}_${rand}`;
    const fileName = `${id}.json`;
    const filePath = path.join(this.snapshotsDir, fileName);
    const payload = JSON.stringify(
      {
        snapshotId: id,
        reason,
        createdAt: new Date().toISOString(),
        backup: db,
      },
      null,
      2,
    );
    atomicWriteFileSync(filePath, payload);
    this.pruneSnapshotsUnlocked();
    return {
      id,
      fileName,
      reason,
      createdAt: new Date().toISOString(),
      sizeBytes: Buffer.byteLength(payload, 'utf8'),
    };
  }

  private pruneSnapshotsUnlocked(): void {
    const files = fs
      .readdirSync(this.snapshotsDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({
        name: f,
        fullPath: path.join(this.snapshotsDir, f),
        mtime: fs.statSync(path.join(this.snapshotsDir, f)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    for (const extra of files.slice(MAX_SNAPSHOTS)) {
      try {
        fs.unlinkSync(extra.fullPath);
      } catch {
        // ignore
      }
    }
  }

  async createSnapshot(reason = 'manual'): Promise<SnapshotMeta> {
    return this.withFileLock(() => {
      const db = this.readDbUnlocked();
      return this.createSnapshotUnlocked(db, reason);
    });
  }

  async listSnapshots(): Promise<SnapshotMeta[]> {
    this.ensureDirs();
    const files = fs
      .readdirSync(this.snapshotsDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const fullPath = path.join(this.snapshotsDir, f);
        const stat = fs.statSync(fullPath);
        try {
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
          return {
            id: parsed.snapshotId || f.replace(/\.json$/, ''),
            fileName: f,
            reason: parsed.reason || 'snapshot',
            createdAt: parsed.createdAt || stat.mtime.toISOString(),
            sizeBytes: stat.size,
          };
        } catch {
          return {
            id: f.replace(/\.json$/, ''),
            fileName: f,
            reason: 'snapshot',
            createdAt: stat.mtime.toISOString(),
            sizeBytes: stat.size,
          };
        }
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return files;
  }

  async rollbackSnapshot(snapshotId: string): Promise<BackupEnvelopeV2> {
    return this.withFileLock(() => {
      const safeId = path.basename(snapshotId);
      const filePath = path.join(this.snapshotsDir, safeId.endsWith('.json') ? safeId : `${safeId}.json`);
      if (!fs.existsSync(filePath)) {
        throw new Error(`Snapshot não encontrado: ${snapshotId}`);
      }
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const backupPayload = parsed.backup ?? parsed;
      const data = validateBackup(backupPayload);
      return this.writeDbUnlocked({
        version: '2.0',
        timestamp: new Date().toISOString(),
        data,
      });
    });
  }

  // --- Inbox Folder Helpers ---

  async listInboxFiles(): Promise<InboxFileEntry[]> {
    this.ensureDirs();
    const state = await this.readDesktopState();
    const importedHashes = new Set(state.importedFiles.map((f) => f.sha256));
    const entries = fs
      .readdirSync(this.inboxDir)
      .filter((f) => /\.(csv|ofx)$/i.test(f))
      .map((fileName) => {
        const filePath = path.join(this.inboxDir, fileName);
        const stat = fs.statSync(filePath);
        const content = fs.readFileSync(filePath);
        const hash = sha256(content);
        return {
          fileName,
          filePath,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          sha256: hash,
          alreadyImported: importedHashes.has(hash),
        };
      })
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return entries;
  }

  readInboxFile(fileName: string): { fileName: string; filePath: string; content: string } {
    const safeName = path.basename(fileName);
    const filePath = path.join(this.inboxDir, safeName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Arquivo não encontrado na inbox: ${safeName}`);
    }
    return {
      fileName: safeName,
      filePath,
      content: fs.readFileSync(filePath, 'utf8'),
    };
  }

  async getInfo(): Promise<DesktopInfo> {
    const [snapshots, state] = await Promise.all([this.listSnapshots(), this.readDesktopState()]);
    return {
      dataDir: this.dataDir,
      dbPath: this.dbPath,
      inboxDir: this.inboxDir,
      snapshotsDir: this.snapshotsDir,
      snapshotCount: snapshots.length,
      pendingBatchCount: state.reviewBatches.filter((b) => b.status === 'pending').length,
    };
  }
}
