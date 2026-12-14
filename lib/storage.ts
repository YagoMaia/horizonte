import AsyncStorage from '@react-native-async-storage/async-storage';
import type { HorizonteDesktopBridge } from '@/lib/desktop/types';

export function getDesktopBridge(): HorizonteDesktopBridge | null {
  if (typeof window !== 'undefined' && (window as any).horizonteDesktop) {
    return (window as any).horizonteDesktop as HorizonteDesktopBridge;
  }
  return null;
}

export function isDesktopApp(): boolean {
  return getDesktopBridge() !== null;
}

/**
 * Unified storage facade:
 * - Inside Electron Desktop: routes over contextBridge IPC to FileStore (%APPDATA%/Horizonte/horizonte-db.json).
 * - On Android / iOS / Web / Jest: delegates directly to @react-native-async-storage/async-storage
 *   without adding extra Promise microtask ticks.
 */
const storage = {
  getItem(key: string): Promise<string | null> {
    const bridge = getDesktopBridge();
    if (bridge) return bridge.storage.getItem(key);
    return AsyncStorage.getItem(key);
  },

  setItem(key: string, value: string): Promise<void> {
    const bridge = getDesktopBridge();
    if (bridge) return bridge.storage.setItem(key, value);
    return AsyncStorage.setItem(key, value);
  },

  removeItem(key: string): Promise<void> {
    const bridge = getDesktopBridge();
    if (bridge) return bridge.storage.removeItem(key);
    return AsyncStorage.removeItem(key);
  },

  multiGet(keys: readonly string[]): Promise<readonly [string, string | null][]> {
    const bridge = getDesktopBridge();
    if (bridge) return bridge.storage.multiGet([...keys]);
    return AsyncStorage.multiGet([...keys]);
  },

  multiSet(entries: readonly [string, string][]): Promise<void> {
    const mutableEntries: [string, string][] = entries.map(([k, v]) => [k, v]);
    const bridge = getDesktopBridge();
    if (bridge) return bridge.storage.multiSet(mutableEntries);
    return AsyncStorage.multiSet(mutableEntries);
  },

  multiRemove(keys: readonly string[]): Promise<void> {
    const bridge = getDesktopBridge();
    if (bridge) return bridge.storage.multiRemove([...keys]);
    return AsyncStorage.multiRemove([...keys]);
  },
};

export default storage;
