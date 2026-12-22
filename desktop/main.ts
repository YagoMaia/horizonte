import { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } from 'electron';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { validateBackup } from '@/lib/backupSchema';
import { FileStore } from '@/lib/desktop/fileStore';
import type { ReviewBatch } from '@/lib/desktop/types';
import { simulateReviewBatchImpact } from '@/lib/reconciliation/gapAnalyzer';
import { createHorizonteHandlers } from '@/mcp/horizonte-mcp/handlers';
import { LanSyncServer } from './lanSyncServer';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

let mainWindow: BrowserWindow | null = null;
let staticServer: http.Server | null = null;
const watchers: fs.FSWatcher[] = [];

const store = new FileStore();
const handlers = createHorizonteHandlers(store);
const lanSyncServer = new LanSyncServer(store, {
  onDbSynced: () => sendToRenderer('desktop:db-changed'),
  onStatusChanged: () => sendToRenderer('desktop:sync-status-changed'),
});

function startStaticWebServer(webDistDir: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const safeRel = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(webDistDir, safeRel === '/' || safeRel === '\\' ? 'index.html' : safeRel);

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(webDistDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      staticServer = server;
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Falha ao obter porta do servidor local.'));
        return;
      }
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function sendToRenderer(channel: string) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel);
  }
}

function setupWatchers() {
  store.ensureDirs();
  let dbTimer: NodeJS.Timeout | null = null;
  let stateTimer: NodeJS.Timeout | null = null;
  let inboxTimer: NodeJS.Timeout | null = null;

  try {
    const rootWatcher = fs.watch(store.dataDir, (_eventType, filename) => {
      if (!filename) return;
      if (filename === 'horizonte-db.json') {
        if (dbTimer) clearTimeout(dbTimer);
        dbTimer = setTimeout(() => {
          if (!store.isOwnDbWrite()) {
            sendToRenderer('desktop:db-changed');
          }
        }, 160);
      } else if (filename === 'desktop-state.json') {
        if (stateTimer) clearTimeout(stateTimer);
        stateTimer = setTimeout(() => {
          if (!store.isOwnDesktopStateWrite()) {
            sendToRenderer('desktop:review-changed');
          }
        }, 160);
      }
    });
    watchers.push(rootWatcher);
  } catch (err) {
    console.warn('[desktop] fs.watch dataDir unavailable:', err);
  }

  try {
    const inboxWatcher = fs.watch(store.inboxDir, () => {
      if (inboxTimer) clearTimeout(inboxTimer);
      inboxTimer = setTimeout(() => {
        sendToRenderer('desktop:inbox-changed');
      }, 200);
    });
    watchers.push(inboxWatcher);
  } catch (err) {
    console.warn('[desktop] fs.watch inboxDir unavailable:', err);
  }
}

function registerIpcHandlers() {
  // AsyncStorage-compatible IPC bridge
  ipcMain.handle('storage:getItem', (_e, key: string) => store.getItem(key));
  ipcMain.handle('storage:setItem', (_e, key: string, value: string) => store.setItem(key, value));
  ipcMain.handle('storage:removeItem', (_e, key: string) => store.removeItem(key));
  ipcMain.handle('storage:multiGet', (_e, keys: string[]) => store.multiGet(keys));
  ipcMain.handle('storage:multiSet', (_e, entries: [string, string][]) => store.multiSet(entries));
  ipcMain.handle('storage:multiRemove', (_e, keys: string[]) => store.multiRemove(keys));

  // Desktop info & inbox
  ipcMain.handle('desktop:getInfo', () => store.getInfo());
  ipcMain.handle('desktop:getDesktopState', () => store.readDesktopState());
  ipcMain.handle('desktop:listInboxFiles', () => store.listInboxFiles());
  ipcMain.handle('desktop:readInboxFile', (_e, fileName: string) => store.readInboxFile(fileName));

  ipcMain.handle('desktop:openDataFolder', async (_e, sub?: 'root' | 'inbox') => {
    store.ensureDirs();
    const target = sub === 'inbox' ? store.inboxDir : store.dataDir;
    await shell.openPath(target);
  });

  ipcMain.handle('desktop:pickNubankFiles', async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Selecionar extratos ou faturas do Nubank (CSV / OFX)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Extratos e Faturas Nubank', extensions: ['csv', 'ofx'] },
        { name: 'Todos os arquivos', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return [];
    return result.filePaths.map((filePath) => ({
      fileName: path.basename(filePath),
      filePath,
      content: fs.readFileSync(filePath, 'utf8'),
    }));
  });

  // Review batches & snapshots
  ipcMain.handle('desktop:proposeReviewBatch', async (_e, batch: ReviewBatch) => {
    const [db, state] = await Promise.all([store.readDb(), store.readDesktopState()]);
    const withImpact: ReviewBatch = {
      ...batch,
      status: 'pending',
      impact: batch.impact ?? simulateReviewBatchImpact(db.data, state, batch),
    };
    state.reviewBatches.unshift(withImpact);
    await store.writeDesktopState(state);
    sendToRenderer('desktop:review-changed');
    return withImpact;
  });

  ipcMain.handle(
    'desktop:applyReviewBatch',
    async (_e, batchId: string, selectedActionIds?: string[]) => {
      const res = await handlers.applyReviewBatch({ batchId, selectedActionIds });
      sendToRenderer('desktop:db-changed');
      sendToRenderer('desktop:review-changed');
      return { batch: res.batch, snapshotId: res.snapshotId ?? '' };
    },
  );

  ipcMain.handle('desktop:rejectReviewBatch', async (_e, batchId: string) => {
    const batch = await handlers.rejectReviewBatch(batchId);
    sendToRenderer('desktop:review-changed');
    return batch;
  });

  ipcMain.handle('desktop:listSnapshots', () => store.listSnapshots());

  ipcMain.handle('desktop:rollbackSnapshot', async (_e, snapshotId: string) => {
    await store.rollbackSnapshot(snapshotId);
    sendToRenderer('desktop:db-changed');
    return { restoredSnapshotId: snapshotId };
  });

  // Backup JSON v2.0 (Android compatibility)
  ipcMain.handle('desktop:exportBackupV2', async () => {
    const db = await store.readDb();
    const defaultName = `Horizonte_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    const result = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: 'Exportar Backup Horizonte v2.0 (compatível com Android)',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'Backup Horizonte JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return { savedPath: null };
    fs.writeFileSync(result.filePath, JSON.stringify(db, null, 2), 'utf8');
    return { savedPath: result.filePath };
  });

  ipcMain.handle('desktop:importBackupV2', async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Importar Backup Horizonte v2.0',
      properties: ['openFile'],
      filters: [{ name: 'Backup Horizonte JSON', extensions: ['json'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return { imported: false };
    const raw = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
    const data = validateBackup(raw);
    await store.createSnapshot('before-backup-import');
    await store.writeDb({ version: '2.0', timestamp: new Date().toISOString(), data });
    sendToRenderer('desktop:db-changed');
    return { imported: true, txCount: data.transactions.length };
  });

  // On-demand Wi-Fi / LAN Sync Server
  ipcMain.handle('sync:start', () => lanSyncServer.start());
  ipcMain.handle('sync:stop', () => lanSyncServer.stop());
  ipcMain.handle('sync:getStatus', () => lanSyncServer.getStatus());
  ipcMain.handle('sync:revokePairing', () => lanSyncServer.revokePairing());
}

function resolveAppIcon(appRoot: string) {
  const unpackedRoot = appRoot.replace(/app\.asar$/i, 'app.asar.unpacked');
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(unpackedRoot, 'assets/images/icon.ico'),
          path.join(appRoot, 'assets/images/icon.ico'),
          path.join(unpackedRoot, 'assets/images/icon.png'),
          path.join(appRoot, 'assets/images/icon.png'),
        ]
      : [
          path.join(unpackedRoot, 'assets/images/icon.png'),
          path.join(appRoot, 'assets/images/icon.png'),
        ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const img = nativeImage.createFromPath(candidate);
    if (!img.isEmpty()) return img;
  }
  return undefined;
}

async function createWindow() {
  const isDev = process.argv.includes('--dev') || !!process.env.ELECTRON_START_URL;
  const appRoot = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '../..');
  const appIcon = resolveAppIcon(appRoot);

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 680,
    title: 'Horizonte — Gestão Financeira',
    icon: appIcon,
    autoHideMenuBar: true,
    backgroundColor: '#F7F4EF',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (appIcon) {
    mainWindow.setIcon(appIcon);
  }
  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    const devUrl = process.env.ELECTRON_START_URL || 'http://localhost:8081';
    await mainWindow.loadURL(devUrl);
  } else {
    const webDistDir = path.join(appRoot, 'dist-web');
    const url = await startStaticWebServer(webDistDir);
    await mainWindow.loadURL(url);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.horizonte.desktop');
}

app.whenReady().then(async () => {
  registerIpcHandlers();
  setupWatchers();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  watchers.forEach((w) => w.close());
  void lanSyncServer.stop();
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
