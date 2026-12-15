import * as crypto from 'crypto';
import * as http from 'http';
import * as os from 'os';
import { validateBackup } from '@/lib/backupSchema';
import { FileStore } from '@/lib/desktop/fileStore';
import { computeSyncMerge } from '@/lib/sync/mergeBackup';
import { DEFAULT_LAN_SYNC_PORT } from '@/lib/sync/networkGuard';
import type {
  ConflictPolicy,
  DesktopSyncStatusResponse,
  LanSyncAddress,
  LanSyncServerStatus,
  SyncCommitResponse,
  SyncMode,
} from '@/lib/sync/types';

const MAX_BODY_BYTES = 20 * 1024 * 1024; // 20 MB
const INACTIVITY_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PIN_ATTEMPTS = 5;

function generatePin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function listLocalLanAddresses(port: number): LanSyncAddress[] {
  const ifaces = os.networkInterfaces();
  const out: LanSyncAddress[] = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = info.address;
      const octets = ip.split('.').map(Number);
      let kind: LanSyncAddress['kind'] = 'other';
      if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) {
        kind = 'tailscale';
      } else if (
        octets[0] === 192 &&
        octets[1] === 168
      ) {
        kind = 'wifi';
      } else if (octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)) {
        kind = 'wifi';
      }
      out.push({
        label: kind === 'tailscale' ? `Tailscale (${name})` : name,
        ip,
        url: `http://${ip}:${port}`,
        kind,
      });
    }
  }
  // Prefer Wi-Fi / RFC1918 first, then Tailscale, then other
  const order = { wifi: 0, tailscale: 1, other: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

function readJsonBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload excede o limite máximo de 20 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON inválido na requisição.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

export class LanSyncServer {
  private server: http.Server | null = null;
  private port: number | null = null;
  private pin: string | null = null;
  private failedPinAttempts = 0;
  private expiresAt: number | null = null;
  private inactivityTimer: NodeJS.Timeout | null = null;
  private lastClientIp: string | null = null;
  private lastSyncedAt: string | null = null;

  constructor(
    private readonly store: FileStore,
    private readonly hooks?: {
      onDbSynced?: () => void;
      onStatusChanged?: () => void;
      preferredPort?: number;
      host?: string;
      ttlMs?: number;
    },
  ) {}

  private resetInactivityTimer() {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    const ttl = this.hooks?.ttlMs ?? INACTIVITY_TTL_MS;
    this.expiresAt = Date.now() + ttl;
    this.inactivityTimer = setTimeout(() => {
      void this.stop();
    }, ttl);
    if (typeof this.inactivityTimer.unref === 'function') {
      this.inactivityTimer.unref();
    }
  }

  private async ensureToken(): Promise<string> {
    const state = await this.store.readDesktopState();
    if (state.lanSync?.token) return state.lanSync.token;
    const token = generateToken();
    state.lanSync = { ...(state.lanSync ?? {}), token };
    await this.store.writeDesktopState(state);
    return token;
  }

  private async isAuthorized(req: http.IncomingMessage): Promise<boolean> {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return false;
    const provided = auth.slice(7).trim();
    if (!provided) return false;
    const state = await this.store.readDesktopState();
    const expected = state.lanSync?.token;
    if (!expected) return false;
    return safeEqual(provided, expected);
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    const method = req.method || 'GET';
    const urlPath = (req.url || '/').split('?')[0];
    const clientIp = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');

    try {
      // 1. Pairing endpoint (PIN -> persistent Bearer token)
      if (method === 'POST' && urlPath === '/api/sync/pair') {
        const body = await readJsonBody(req);
        const providedPin = String(body?.pin ?? '').trim();
        if (!this.pin || !providedPin || !safeEqual(providedPin, this.pin)) {
          this.failedPinAttempts++;
          if (this.failedPinAttempts >= MAX_PIN_ATTEMPTS) {
            this.pin = generatePin();
            this.failedPinAttempts = 0;
            this.hooks?.onStatusChanged?.();
            return sendJson(res, 429, {
              error: 'Muitas tentativas inválidas. Um novo PIN foi gerado no Desktop.',
            });
          }
          return sendJson(res, 401, { error: 'PIN incorreto.' });
        }

        this.failedPinAttempts = 0;
        this.lastClientIp = clientIp || null;
        this.resetInactivityTimer();
        const token = await this.ensureToken();
        this.hooks?.onStatusChanged?.();
        return sendJson(res, 200, {
          token,
          desktopName: os.hostname(),
          port: this.port,
        });
      }

      // All remaining endpoints require Bearer token
      if (!(await this.isAuthorized(req))) {
        return sendJson(res, 401, {
          error: 'Não autorizado. Pareie novamente usando o PIN exibido no Horizonte Desktop.',
        });
      }

      this.lastClientIp = clientIp || this.lastClientIp;
      this.resetInactivityTimer();

      // 2. Status summary
      if (method === 'GET' && urlPath === '/api/sync/status') {
        const db = await this.store.readDb();
        const totalCashBalance =
          Math.round(
            db.data.accounts
              .filter((a) => a.type !== 'cartao_credito')
              .reduce((s, a) => s + a.balance, 0) * 100,
          ) / 100;
        const payload: DesktopSyncStatusResponse = {
          desktopName: os.hostname(),
          dbTimestamp: db.timestamp,
          accountsCount: db.data.accounts.length,
          transactionsCount: db.data.transactions.length,
          totalCashBalance,
        };
        return sendJson(res, 200, payload);
      }

      // 3. Dry-run preview merge
      if (method === 'POST' && urlPath === '/api/sync/preview') {
        const body = await readJsonBody(req);
        const mode: SyncMode = body?.mode || 'smart_merge';
        const conflictPolicy: ConflictPolicy = body?.conflictPolicy || 'prefer_desktop';
        const mobileData = validateBackup(body?.mobileBackup);
        const [desktopDb, desktopState] = await Promise.all([
          this.store.readDb(),
          this.store.readDesktopState(),
        ]);
        const lastSyncedTxIds: string[] = Array.isArray(body?.lastSyncedTxIds)
          ? body.lastSyncedTxIds
          : desktopState.lanSync?.lastSyncedTxIds ?? [];

        const { preview } = computeSyncMerge(
          desktopDb,
          { version: '2.0', timestamp: new Date().toISOString(), data: mobileData },
          { mode, conflictPolicy, lastSyncedTxIds },
        );
        return sendJson(res, 200, { preview });
      }

      // 4. Commit sync atomically with automatic snapshot
      if (method === 'POST' && urlPath === '/api/sync/commit') {
        const body = await readJsonBody(req);
        const mode: SyncMode = body?.mode || 'smart_merge';
        const conflictPolicy: ConflictPolicy = body?.conflictPolicy || 'prefer_desktop';
        const mobileData = validateBackup(body?.mobileBackup);
        const syncedAt = new Date().toISOString();

        const { result, snapshotId } = await this.store.mutateAll(
          (desktopDb, desktopState) => {
            const lastSyncedTxIds: string[] = Array.isArray(body?.lastSyncedTxIds)
              ? body.lastSyncedTxIds
              : desktopState.lanSync?.lastSyncedTxIds ?? [];

            const { mergedEnvelope, preview } = computeSyncMerge(
              desktopDb,
              { version: '2.0', timestamp: syncedAt, data: mobileData },
              { mode, conflictPolicy, lastSyncedTxIds },
            );

            const syncedTxIds = mergedEnvelope.data.transactions.map((t) => t.id);
            const nextState = {
              ...desktopState,
              lanSync: {
                ...(desktopState.lanSync ?? {}),
                lastSyncedAt: syncedAt,
                lastSyncedTxIds: syncedTxIds,
              },
            };

            return {
              db: mergedEnvelope,
              state: nextState,
              result: { mergedEnvelope, preview, syncedTxIds },
            };
          },
          'before-lan-sync',
        );

        this.lastSyncedAt = syncedAt;
        this.hooks?.onDbSynced?.();
        this.hooks?.onStatusChanged?.();

        const response: SyncCommitResponse = {
          mergedBackup: result.mergedEnvelope,
          syncedAt,
          snapshotId: snapshotId ?? '',
          preview: result.preview,
          syncedTxIds: result.syncedTxIds,
        };
        return sendJson(res, 200, response);
      }

      return sendJson(res, 404, { error: 'Rota de sincronização não encontrada.' });
    } catch (err: any) {
      return sendJson(res, 400, { error: err?.message ?? 'Erro ao processar sincronização.' });
    }
  }

  async start(): Promise<LanSyncServerStatus> {
    if (this.server && this.port !== null) {
      this.resetInactivityTimer();
      return this.getStatus();
    }

    const host = this.hooks?.host ?? '0.0.0.0';
    const preferredPort = this.hooks?.preferredPort ?? DEFAULT_LAN_SYNC_PORT;

    const listenOn = (port: number) =>
      new Promise<number>((resolve, reject) => {
        const srv = http.createServer((req, res) => {
          void this.handleRequest(req, res);
        });
        srv.once('error', reject);
        srv.listen(port, host, () => {
          srv.removeListener('error', reject);
          this.server = srv;
          const addr = srv.address();
          if (!addr || typeof addr === 'string') {
            reject(new Error('Não foi possível obter a porta do servidor LAN.'));
            return;
          }
          resolve(addr.port);
        });
      });

    try {
      this.port = await listenOn(preferredPort);
    } catch (err: any) {
      if (err?.code === 'EADDRINUSE' && preferredPort !== 0) {
        this.port = await listenOn(0);
      } else {
        throw err;
      }
    }

    this.pin = generatePin();
    this.failedPinAttempts = 0;
    this.resetInactivityTimer();
    this.hooks?.onStatusChanged?.();
    return this.getStatus();
  }

  async stop(): Promise<LanSyncServerStatus> {
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
    this.expiresAt = null;
    this.pin = null;
    this.failedPinAttempts = 0;

    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.port = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    this.hooks?.onStatusChanged?.();
    return this.getStatus();
  }

  async revokePairing(): Promise<LanSyncServerStatus> {
    const state = await this.store.readDesktopState();
    state.lanSync = {
      ...(state.lanSync ?? {}),
      token: undefined,
    };
    await this.store.writeDesktopState(state);
    if (this.server) {
      this.pin = generatePin();
      this.failedPinAttempts = 0;
    }
    this.hooks?.onStatusChanged?.();
    return this.getStatus();
  }

  async getStatus(): Promise<LanSyncServerStatus> {
    const state = await this.store.readDesktopState();
    const running = !!this.server && this.port !== null;
    return {
      running,
      port: this.port,
      addresses: running && this.port ? listLocalLanAddresses(this.port) : [],
      pin: running ? this.pin : null,
      pairedTokenActive: !!state.lanSync?.token,
      expiresAt: this.expiresAt ? new Date(this.expiresAt).toISOString() : null,
      lastSyncedAt: this.lastSyncedAt ?? state.lanSync?.lastSyncedAt ?? null,
      lastClientIp: this.lastClientIp,
    };
  }
}
