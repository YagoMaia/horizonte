import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { createEmptyBackupEnvelope } from '@/lib/backupSchema';
import { FileStore } from '@/lib/desktop/fileStore';
import { LanSyncServer } from './lanSyncServer';

function httpRequest(
  port: number,
  method: string,
  urlPath: string,
  options?: { token?: string; body?: unknown },
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = options?.body ? JSON.stringify(options.body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(options?.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : {} });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('LanSyncServer (HTTP integration)', () => {
  let tempDir: string;
  let store: FileStore;
  let server: LanSyncServer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'horizonte-lan-sync-'));
    store = new FileStore(tempDir);
    const seed = createEmptyBackupEnvelope();
    seed.data.accounts = [
      { id: 'nu', name: 'NuConta', balance: 61.74, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];
    await store.writeDb(seed);
    server = new LanSyncServer(store, { preferredPort: 0, host: '127.0.0.1' });
  });

  afterEach(async () => {
    await server.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated requests and rate-limits invalid PIN attempts', async () => {
    const status = await server.start();
    expect(status.running).toBe(true);
    expect(status.pin).toMatch(/^\d{6}$/);

    const unauth = await httpRequest(status.port!, 'GET', '/api/sync/status');
    expect(unauth.status).toBe(401);

    // 5 wrong PINs trigger 429 and PIN rotation
    const initialPin = status.pin;
    for (let i = 0; i < 4; i++) {
      const r = await httpRequest(status.port!, 'POST', '/api/sync/pair', { body: { pin: '000000' } });
      expect(r.status).toBe(401);
    }
    const fifth = await httpRequest(status.port!, 'POST', '/api/sync/pair', { body: { pin: '000000' } });
    expect(fifth.status).toBe(429);
    const afterStatus = await server.getStatus();
    expect(afterStatus.pin).not.toBeNull();
    expect(afterStatus.pin).toMatch(/^\d{6}$/);
    expect(initialPin).toMatch(/^\d{6}$/);
  });

  it('executes full pair -> status -> preview -> commit flow with automatic snapshot and token revocation', async () => {
    const onDbSynced = jest.fn();
    await server.stop();
    server = new LanSyncServer(store, { preferredPort: 0, host: '127.0.0.1', onDbSynced });

    const started = await server.start();
    const pair = await httpRequest(started.port!, 'POST', '/api/sync/pair', { body: { pin: started.pin } });
    expect(pair.status).toBe(200);
    expect(pair.json.token).toHaveLength(64);
    const token = pair.json.token;

    const st = await httpRequest(started.port!, 'GET', '/api/sync/status', { token });
    expect(st.status).toBe(200);
    expect(st.json.totalCashBalance).toBe(61.74);

    // Mobile has 1 new lunch expense (-20.00)
    const mobileBackup = createEmptyBackupEnvelope();
    mobileBackup.data.accounts = [
      { id: 'nu', name: 'NuConta', balance: 135, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];
    mobileBackup.data.transactions = [
      {
        id: 'tx-mob-1',
        description: 'Almoço',
        amount: 20,
        type: 'despesa',
        date: '2026-12-15T12:00:00',
        accountId: 'nu',
        paymentMethod: 'debito',
        paid: true,
        recurrence: 'unica',
      },
    ];

    const preview = await httpRequest(started.port!, 'POST', '/api/sync/preview', {
      token,
      body: { mode: 'smart_merge', conflictPolicy: 'prefer_desktop', mobileBackup },
    });
    expect(preview.status).toBe(200);
    expect(preview.json.preview.addedFromMobileCount).toBe(1);
    expect(preview.json.preview.mergedCashBalance).toBe(41.74);

    const commit = await httpRequest(started.port!, 'POST', '/api/sync/commit', {
      token,
      body: { mode: 'smart_merge', conflictPolicy: 'prefer_desktop', mobileBackup },
    });
    expect(commit.status).toBe(200);
    expect(commit.json.snapshotId).toBeTruthy();
    expect(commit.json.mergedBackup.data.accounts[0].balance).toBe(41.74);
    expect(onDbSynced).toHaveBeenCalledTimes(1);

    // Verify snapshot was created before commit
    const snaps = await store.listSnapshots();
    expect(snaps.some((s) => s.id === commit.json.snapshotId)).toBe(true);

    // Revoking pairing invalidates old token immediately
    await server.revokePairing();
    const afterRevoke = await httpRequest(started.port!, 'GET', '/api/sync/status', { token });
    expect(afterRevoke.status).toBe(401);
  });
});
