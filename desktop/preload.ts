import { contextBridge, ipcRenderer } from 'electron';
import type { HorizonteDesktopBridge, ReviewBatch } from '@/lib/desktop/types';

function makeListener(channel: string, cb: () => void): () => void {
  const handler = () => cb();
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const bridge: HorizonteDesktopBridge = {
  storage: {
    getItem: (key: string) => ipcRenderer.invoke('storage:getItem', key),
    setItem: (key: string, value: string) => ipcRenderer.invoke('storage:setItem', key, value),
    removeItem: (key: string) => ipcRenderer.invoke('storage:removeItem', key),
    multiGet: (keys: string[]) => ipcRenderer.invoke('storage:multiGet', keys),
    multiSet: (entries: [string, string][]) => ipcRenderer.invoke('storage:multiSet', entries),
    multiRemove: (keys: string[]) => ipcRenderer.invoke('storage:multiRemove', keys),
  },
  getInfo: () => ipcRenderer.invoke('desktop:getInfo'),
  getDesktopState: () => ipcRenderer.invoke('desktop:getDesktopState'),
  listInboxFiles: () => ipcRenderer.invoke('desktop:listInboxFiles'),
  readInboxFile: (fileName: string) => ipcRenderer.invoke('desktop:readInboxFile', fileName),
  pickNubankFiles: () => ipcRenderer.invoke('desktop:pickNubankFiles'),
  openDataFolder: (sub?: 'root' | 'inbox') => ipcRenderer.invoke('desktop:openDataFolder', sub),
  proposeReviewBatch: (batch: ReviewBatch) => ipcRenderer.invoke('desktop:proposeReviewBatch', batch),
  applyReviewBatch: (batchId: string, selectedActionIds?: string[]) =>
    ipcRenderer.invoke('desktop:applyReviewBatch', batchId, selectedActionIds),
  rejectReviewBatch: (batchId: string) => ipcRenderer.invoke('desktop:rejectReviewBatch', batchId),
  listSnapshots: () => ipcRenderer.invoke('desktop:listSnapshots'),
  rollbackSnapshot: (snapshotId: string) => ipcRenderer.invoke('desktop:rollbackSnapshot', snapshotId),
  exportBackupV2: () => ipcRenderer.invoke('desktop:exportBackupV2'),
  importBackupV2: () => ipcRenderer.invoke('desktop:importBackupV2'),
  sync: {
    start: () => ipcRenderer.invoke('sync:start'),
    stop: () => ipcRenderer.invoke('sync:stop'),
    getStatus: () => ipcRenderer.invoke('sync:getStatus'),
    revokePairing: () => ipcRenderer.invoke('sync:revokePairing'),
    onStatusChanged: (cb: () => void) => makeListener('desktop:sync-status-changed', cb),
  },
  onDbChanged: (cb: () => void) => makeListener('desktop:db-changed', cb),
  onReviewChanged: (cb: () => void) => makeListener('desktop:review-changed', cb),
  onInboxChanged: (cb: () => void) => makeListener('desktop:inbox-changed', cb),
};

contextBridge.exposeInMainWorld('horizonteDesktop', bridge);
