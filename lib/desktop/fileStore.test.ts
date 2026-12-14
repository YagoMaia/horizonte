import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileStore, resolveDefaultDataDir } from './fileStore';
import { createEmptyBackupEnvelope } from '@/lib/backupSchema';

function makeTempDir(prefix = 'horizonte-filestore-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('FileStore', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('initializes directories and returns empty valid Backup v2.0 on first read', async () => {
    const store = new FileStore(tempDir);
    const db = await store.readDb();

    expect(db.version).toBe('2.0');
    expect(db.data.accounts).toEqual([]);
    expect(db.data.transactions).toEqual([]);
    expect(fs.existsSync(store.inboxDir)).toBe(true);
    expect(fs.existsSync(store.snapshotsDir)).toBe(true);
  });

  it('persists Backup v2.0 atomically and round-trips AsyncStorage-compatible key operations', async () => {
    const store = new FileStore(tempDir);
    const account = {
      id: 'acc-nu',
      name: 'Nubank',
      balance: 1500.5,
      type: 'corrente',
      color: '#820AD1',
      icon: 'wallet',
    };

    await store.setItem('@horizonte:accounts', JSON.stringify([account]));
    await store.setItem('@horizonte:theme_mode', 'dark');

    const [[, rawAccounts], [, rawTheme], [, rawMissing]] = await store.multiGet([
      '@horizonte:accounts',
      '@horizonte:theme_mode',
      '@horizonte:primary_color',
    ]);

    expect(JSON.parse(rawAccounts!)).toEqual([account]);
    expect(rawTheme).toBe('dark');
    expect(rawMissing).toBeNull();

    // Verify horizonte-db.json is a valid v2.0 envelope directly on disk
    const onDisk = JSON.parse(fs.readFileSync(store.dbPath, 'utf8'));
    expect(onDisk.version).toBe('2.0');
    expect(onDisk.data.accounts).toEqual([account]);
    expect(onDisk.data.themeMode).toBe('dark');
  });

  it('handles multiSet and multiRemove cleanly without leaving temp or lock files', async () => {
    const store = new FileStore(tempDir);
    await store.multiSet([
      ['@horizonte:theme_mode', 'light'],
      ['@horizonte:primary_color', '#E64A19'],
      ['@horizonte:show_pending', JSON.stringify(false)],
    ]);

    expect(await store.getItem('@horizonte:theme_mode')).toBe('light');
    expect(await store.getItem('@horizonte:primary_color')).toBe('#E64A19');
    expect(await store.getItem('@horizonte:show_pending')).toBe('false');

    await store.multiRemove(['@horizonte:primary_color', '@horizonte:show_pending']);
    expect(await store.getItem('@horizonte:primary_color')).toBeNull();
    expect(await store.getItem('@horizonte:show_pending')).toBeNull();
    expect(await store.getItem('@horizonte:theme_mode')).toBe('light');

    const files = fs.readdirSync(tempDir);
    expect(files.some((f) => f.endsWith('.tmp') || f.endsWith('.lock'))).toBe(false);
  });

  it('creates rolling snapshots (max 10) and restores previous state on rollback', async () => {
    const store = new FileStore(tempDir);

    const env1 = createEmptyBackupEnvelope();
    env1.data.accounts = [
      { id: 'acc-1', name: 'NuConta', balance: 500, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];
    await store.writeDb(env1);

    const snap = await store.createSnapshot('before-import');
    expect(snap.reason).toBe('before-import');

    const env2 = createEmptyBackupEnvelope();
    env2.data.accounts = [
      { id: 'acc-1', name: 'NuConta', balance: 9999, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];
    await store.writeDb(env2);
    expect((await store.readDb()).data.accounts[0].balance).toBe(9999);

    await store.rollbackSnapshot(snap.id);
    expect((await store.readDb()).data.accounts[0].balance).toBe(500);

    // Rolling limit of 10 snapshots
    for (let i = 0; i < 12; i++) {
      await store.createSnapshot(`batch-${i}`);
    }
    const list = await store.listSnapshots();
    expect(list.length).toBeLessThanOrEqual(10);
  });

  it('serializes concurrent writes safely via lockfile', async () => {
    const store = new FileStore(tempDir);
    await Promise.all([
      store.setItem('@horizonte:theme_mode', 'dark'),
      store.setItem('@horizonte:primary_color', '#1976D2'),
      store.setItem('@horizonte:view_mode', 'chart'),
    ]);

    const db = await store.readDb();
    expect(db.data.themeMode).toBe('dark');
    expect(db.data.primaryColor).toBe('#1976D2');
    expect(db.data.viewMode).toBe('chart');
  });

  it('persists desktop-state.json separately from horizonte-db.json', async () => {
    const store = new FileStore(tempDir);
    const initial = await store.readDesktopState();
    expect(initial.reviewBatches).toEqual([]);
    expect(initial.importedFiles).toEqual([]);

    initial.externalTxMap['ext:uuid-1'] = 'tx-100';
    await store.writeDesktopState(initial);

    const reloaded = await store.readDesktopState();
    expect(reloaded.externalTxMap['ext:uuid-1']).toBe('tx-100');
  });

  it('resolves default data dir using HORIZONTE_DATA_DIR override or APPDATA on Windows', () => {
    expect(resolveDefaultDataDir({ HORIZONTE_DATA_DIR: 'C:\\Custom\\Horizonte' }, 'win32')).toBe(
      'C:\\Custom\\Horizonte',
    );
    expect(resolveDefaultDataDir({ APPDATA: 'C:\\Users\\Test\\AppData\\Roaming' }, 'win32')).toBe(
      path.join('C:\\Users\\Test\\AppData\\Roaming', 'Horizonte'),
    );
  });
});
