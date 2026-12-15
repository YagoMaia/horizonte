import storage from '@/lib/storage';
import { addRecentHost, normalizeAndValidateLanUrl } from './networkGuard';
import type {
  DesktopSyncStatusResponse,
  MobileLanSyncConfig,
  SyncCommitResponse,
  SyncPreview,
  SyncPreviewRequest,
} from './types';

export const LAN_SYNC_CONFIG_KEY = '@horizonte:lan_sync_config';
const REQUEST_TIMEOUT_MS = 12_000;

export class LanSyncNetworkError extends Error {
  readonly code: 'network' | 'unauthorized' | 'server';
  readonly status?: number;

  constructor(message: string, code: 'network' | 'unauthorized' | 'server', status?: number) {
    super(message);
    this.name = 'LanSyncNetworkError';
    this.code = code;
    this.status = status;
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller?.signal,
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const msg = json?.error || `Erro HTTP ${res.status}`;
      if (res.status === 401) {
        throw new LanSyncNetworkError(msg, 'unauthorized', res.status);
      }
      throw new LanSyncNetworkError(msg, 'server', res.status);
    }
    return json as T;
  } catch (err: any) {
    if (err instanceof LanSyncNetworkError) throw err;
    if (err?.name === 'AbortError') {
      throw new LanSyncNetworkError(
        'Tempo limite esgotado ao conectar no Desktop. Verifique se o Sync Wi-Fi está ativo e se o IP da rede atual não mudou.',
        'network',
      );
    }
    throw new LanSyncNetworkError(
      'Não foi possível alcançar o Desktop nesse IP. Se você mudou de rede Wi-Fi, informe o novo IP exibido no notebook.',
      'network',
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function loadMobileLanSyncConfig(): Promise<MobileLanSyncConfig | null> {
  try {
    const raw = await storage.getItem(LAN_SYNC_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.baseUrl !== 'string' || typeof parsed.token !== 'string') {
      return null;
    }
    return {
      baseUrl: parsed.baseUrl,
      recentHosts: Array.isArray(parsed.recentHosts) ? parsed.recentHosts : [parsed.baseUrl],
      token: parsed.token,
      desktopName: parsed.desktopName,
      lastSyncedAt: parsed.lastSyncedAt,
      lastSyncedTxIds: Array.isArray(parsed.lastSyncedTxIds) ? parsed.lastSyncedTxIds : [],
    };
  } catch {
    return null;
  }
}

export async function saveMobileLanSyncConfig(config: MobileLanSyncConfig): Promise<MobileLanSyncConfig> {
  const normalizedUrl = normalizeAndValidateLanUrl(config.baseUrl);
  const next: MobileLanSyncConfig = {
    ...config,
    baseUrl: normalizedUrl,
    recentHosts: addRecentHost(config.recentHosts ?? [], normalizedUrl),
  };
  await storage.setItem(LAN_SYNC_CONFIG_KEY, JSON.stringify(next));
  return next;
}

export async function clearMobileLanSyncConfig(): Promise<void> {
  await storage.removeItem(LAN_SYNC_CONFIG_KEY);
}

export async function pairWithDesktop(
  rawHost: string,
  pin: string,
  existingRecentHosts: string[] = [],
): Promise<MobileLanSyncConfig> {
  const baseUrl = normalizeAndValidateLanUrl(rawHost);
  const cleanPin = pin.trim();
  if (!/^\d{6}$/.test(cleanPin)) {
    throw new Error('Informe o PIN de 6 dígitos exibido no Horizonte Desktop.');
  }

  const res = await fetchJsonWithTimeout<{ token: string; desktopName?: string }>(
    `${baseUrl}/api/sync/pair`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: cleanPin }),
    },
  );

  return saveMobileLanSyncConfig({
    baseUrl,
    recentHosts: addRecentHost(existingRecentHosts, baseUrl),
    token: res.token,
    desktopName: res.desktopName,
    lastSyncedTxIds: [],
  });
}

export async function fetchDesktopStatus(
  rawHost: string,
  token: string,
): Promise<{ baseUrl: string; status: DesktopSyncStatusResponse }> {
  const baseUrl = normalizeAndValidateLanUrl(rawHost);
  const status = await fetchJsonWithTimeout<DesktopSyncStatusResponse>(`${baseUrl}/api/sync/status`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  return { baseUrl, status };
}

export async function requestSyncPreview(
  rawHost: string,
  token: string,
  request: SyncPreviewRequest,
): Promise<SyncPreview> {
  const baseUrl = normalizeAndValidateLanUrl(rawHost);
  const res = await fetchJsonWithTimeout<{ preview: SyncPreview }>(`${baseUrl}/api/sync/preview`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(request),
  });
  return res.preview;
}

export async function commitSync(
  rawHost: string,
  token: string,
  request: SyncPreviewRequest,
): Promise<SyncCommitResponse> {
  const baseUrl = normalizeAndValidateLanUrl(rawHost);
  return fetchJsonWithTimeout<SyncCommitResponse>(`${baseUrl}/api/sync/commit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(request),
  });
}
