import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  fetchDesktopStatus,
  LanSyncNetworkError,
  loadMobileLanSyncConfig,
  pairWithDesktop,
  saveMobileLanSyncConfig,
} from './lanClient';

describe('lanClient (mobile pairing & multi-network IP switching)', () => {
  const originalFetch = global.fetch;

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('pairs with IP + 6-digit PIN, persists token and recentHosts, and allows switching IP without re-entering PIN', async () => {
    global.fetch = jest.fn(async (url: any) => {
      if (String(url).endsWith('/api/sync/pair')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ token: 'tok-abc-123', desktopName: 'NOTEBOOK-YAGO' }),
        } as any;
      }
      if (String(url).startsWith('http://10.0.0.42:47891/api/sync/status')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              desktopName: 'NOTEBOOK-YAGO',
              dbTimestamp: '2026-12-15T12:00:00Z',
              accountsCount: 5,
              transactionsCount: 716,
              totalCashBalance: 187.16,
            }),
        } as any;
      }
      throw new Error('Network unreachable');
    }) as any;

    const paired = await pairWithDesktop('192.168.1.15', '123456');
    expect(paired.baseUrl).toBe('http://192.168.1.15:47891');
    expect(paired.token).toBe('tok-abc-123');

    // Old network fails with typed 'network' error (keeping token intact!)
    await expect(fetchDesktopStatus(paired.baseUrl, paired.token)).rejects.toMatchObject({
      code: 'network',
    });

    // User switches to new notebook IP on another Wi-Fi using the SAME saved token
    const switched = await fetchDesktopStatus('10.0.0.42', paired.token);
    expect(switched.baseUrl).toBe('http://10.0.0.42:47891');
    expect(switched.status.transactionsCount).toBe(716);

    const updated = await saveMobileLanSyncConfig({ ...paired, baseUrl: switched.baseUrl });
    expect(updated.recentHosts).toEqual([
      'http://10.0.0.42:47891',
      'http://192.168.1.15:47891',
    ]);

    const reloaded = await loadMobileLanSyncConfig();
    expect(reloaded?.token).toBe('tok-abc-123');
    expect(reloaded?.recentHosts).toHaveLength(2);
  });

  it('throws unauthorized error when Desktop token has been revoked', async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: 'Token revogado' }),
    })) as any;

    await expect(fetchDesktopStatus('192.168.1.15', 'old-token')).rejects.toBeInstanceOf(
      LanSyncNetworkError,
    );
    await expect(fetchDesktopStatus('192.168.1.15', 'old-token')).rejects.toMatchObject({
      code: 'unauthorized',
      status: 401,
    });
  });
});
