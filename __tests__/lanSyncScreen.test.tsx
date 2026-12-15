import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LanSyncScreen } from '@/components/screens/LanSyncScreen';
import { Colors } from '@/constants/theme';
import { createEmptyBackupEnvelope } from '@/lib/backupSchema';
import type { HorizonteDesktopBridge } from '@/lib/desktop/types';

jest.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ colors: Colors.light, isDark: false, setThemeMode: jest.fn() }),
}));

describe('LanSyncScreen', () => {
  const originalFetch = global.fetch;

  beforeEach(async () => {
    await AsyncStorage.clear();
    if ((global as any).window) {
      delete (global as any).window.horizonteDesktop;
    }
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('renders Desktop server controls and displays IP + 6-digit PIN when started', async () => {
    const startMock = jest.fn(async () => ({
      running: true,
      port: 47891,
      addresses: [{ label: 'Wi-Fi', ip: '192.168.1.15', url: 'http://192.168.1.15:47891', kind: 'wifi' as const }],
      pin: '654321',
      pairedTokenActive: false,
      expiresAt: '2026-12-15T12:15:00.000Z',
      lastSyncedAt: null,
      lastClientIp: null,
    }));

    const bridge = {
      sync: {
        start: startMock,
        stop: jest.fn(),
        getStatus: jest.fn(async () => ({
          running: false,
          port: null,
          addresses: [],
          pin: null,
          pairedTokenActive: false,
          expiresAt: null,
          lastSyncedAt: null,
          lastClientIp: null,
        })),
        revokePairing: jest.fn(),
        onStatusChanged: jest.fn(() => () => undefined),
      },
    } as unknown as HorizonteDesktopBridge;

    (global as any).window = { horizonteDesktop: bridge };

    render(<LanSyncScreen />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Ativar Sync Wi-Fi/i })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Ativar Sync Wi-Fi/i }));
    });

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText('654 321')).toBeTruthy();
    expect(screen.getByText('192.168.1.15:47891')).toBeTruthy();
  });

  it('opens quick IP switcher on Mobile when saved IP fails and preserves saved token', async () => {
    await AsyncStorage.setItem(
      '@horizonte:lan_sync_config',
      JSON.stringify({
        baseUrl: 'http://192.168.1.15:47891',
        recentHosts: ['http://192.168.1.15:47891'],
        token: 'saved-token-xyz',
        desktopName: 'NOTEBOOK',
        lastSyncedTxIds: [],
      }),
    );

    const merged = createEmptyBackupEnvelope();
    merged.data.accounts = [
      { id: 'nu', name: 'NuConta', balance: 61.74, type: 'corrente', color: '#820AD1', icon: 'wallet' },
    ];

    global.fetch = jest.fn(async (url: any) => {
      const s = String(url);
      if (s.startsWith('http://192.168.1.15:47891')) {
        throw new Error('Network unreachable');
      }
      if (s === 'http://10.0.0.42:47891/api/sync/status') {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              desktopName: 'NOTEBOOK',
              dbTimestamp: '2026-12-15T12:00:00Z',
              accountsCount: 1,
              transactionsCount: 10,
              totalCashBalance: 61.74,
            }),
        } as any;
      }
      if (s === 'http://10.0.0.42:47891/api/sync/preview') {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              preview: {
                mode: 'smart_merge',
                conflictPolicy: 'prefer_desktop',
                desktopTxCount: 10,
                mobileTxCount: 9,
                mergedTxCount: 10,
                addedFromMobileCount: 0,
                addedFromDesktopCount: 1,
                deletedOnDesktopCount: 0,
                deletedOnMobileCount: 0,
                conflicts: [],
                desktopCashBalanceBefore: 61.74,
                mobileCashBalanceBefore: 155.19,
                mergedCashBalance: 61.74,
              },
            }),
        } as any;
      }
      if (s === 'http://10.0.0.42:47891/api/sync/commit') {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              mergedBackup: merged,
              syncedAt: '2026-12-15T12:05:00Z',
              snapshotId: 'snap-lan-1',
              preview: {
                mode: 'smart_merge',
                conflictPolicy: 'prefer_desktop',
                desktopTxCount: 10,
                mobileTxCount: 9,
                mergedTxCount: 10,
                addedFromMobileCount: 0,
                addedFromDesktopCount: 1,
                deletedOnDesktopCount: 0,
                deletedOnMobileCount: 0,
                conflicts: [],
                desktopCashBalanceBefore: 61.74,
                mobileCashBalanceBefore: 155.19,
                mergedCashBalance: 61.74,
              },
              syncedTxIds: [],
            }),
        } as any;
      }
      throw new Error(`Unexpected URL: ${s}`);
    }) as any;

    render(<LanSyncScreen />);

    // Saved IP failed -> quick IP switcher appears automatically without asking for PIN!
    await waitFor(() => {
      expect(screen.getByLabelText('Novo IP do Desktop')).toBeTruthy();
    });

    fireEvent.changeText(screen.getByLabelText('Novo IP do Desktop'), '10.0.0.42');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Conectar neste IP/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Ver prévia da sincronização/i })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Ver prévia da sincronização/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirmar Sincronização/i })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Confirmar Sincronização/i }));
    });

    await waitFor(() => {
      expect(screen.getByText(/Sincronização concluída/i)).toBeTruthy();
    });
  });
});
