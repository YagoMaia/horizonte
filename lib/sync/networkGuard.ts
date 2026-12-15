export const DEFAULT_LAN_SYNC_PORT = 47891;

function parseIpv4Octets(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

export function isPrivateOrTailscaleIp(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === 'localhost' || normalized === '::1') return true;
  const octets = parseIpv4Octets(normalized);
  if (!octets) return false;
  const [a, b] = octets;
  // 127.0.0.0/8 loopback
  if (a === 127) return true;
  // 10.0.0.0/8 RFC1918
  if (a === 10) return true;
  // 172.16.0.0/12 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 RFC1918
  if (a === 192 && b === 168) return true;
  // 100.64.0.0/10 Tailscale / CGNAT
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Normalizes user-entered host/IP (e.g. "192.168.1.15", "192.168.1.15:47891", "http://10.0.0.5:47891/")
 * and strictly rejects any non-private HTTP URL so financial data is never sent unencrypted over the public internet.
 */
export function normalizeAndValidateLanUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Informe o endereço IP do computador na rede Wi-Fi (ex.: 192.168.1.15:47891).');
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Endereço IP inválido. Use o formato 192.168.x.x:47891.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Protocolo não suportado para sincronização local.');
  }

  if (parsed.protocol === 'http:' && !isPrivateOrTailscaleIp(parsed.hostname)) {
    throw new Error(
      `Conexão HTTP bloqueada para "${parsed.hostname}". Apenas endereços de rede privada (Wi-Fi/LAN) ou Tailscale são permitidos.`,
    );
  }

  const port = parsed.port || String(DEFAULT_LAN_SYNC_PORT);
  return `${parsed.protocol}//${parsed.hostname}:${port}`;
}

export function addRecentHost(existing: string[], newHostUrl: string, maxItems = 5): string[] {
  const normalized = normalizeAndValidateLanUrl(newHostUrl);
  const filtered = existing.filter((item) => item !== normalized);
  return [normalized, ...filtered].slice(0, maxItems);
}
