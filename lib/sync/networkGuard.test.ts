import {
  addRecentHost,
  isPrivateOrTailscaleIp,
  normalizeAndValidateLanUrl,
} from './networkGuard';

describe('LAN Sync networkGuard', () => {
  it('allows private RFC1918 Wi-Fi IPs, Tailscale 100.64/10, and localhost', () => {
    expect(isPrivateOrTailscaleIp('192.168.1.25')).toBe(true);
    expect(isPrivateOrTailscaleIp('10.0.0.42')).toBe(true);
    expect(isPrivateOrTailscaleIp('172.16.5.10')).toBe(true);
    expect(isPrivateOrTailscaleIp('100.88.12.4')).toBe(true);
    expect(isPrivateOrTailscaleIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrTailscaleIp('localhost')).toBe(true);
  });

  it('rejects public internet IPs and public domains over plain HTTP', () => {
    expect(isPrivateOrTailscaleIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrTailscaleIp('172.32.0.1')).toBe(false);
    expect(isPrivateOrTailscaleIp('100.63.0.1')).toBe(false);
    expect(isPrivateOrTailscaleIp('example.com')).toBe(false);

    expect(() => normalizeAndValidateLanUrl('http://example.com:47891')).toThrow(/bloqueada/i);
    expect(() => normalizeAndValidateLanUrl('8.8.8.8:47891')).toThrow(/bloqueada/i);
  });

  it('normalizes bare IP and manages deduplicated recentHosts up to maxItems', () => {
    expect(normalizeAndValidateLanUrl('192.168.0.10')).toBe('http://192.168.0.10:47891');
    expect(normalizeAndValidateLanUrl('http://10.0.0.5:5000/')).toBe('http://10.0.0.5:5000');

    let hosts: string[] = [];
    hosts = addRecentHost(hosts, '192.168.0.10');
    hosts = addRecentHost(hosts, '10.0.0.5:47891');
    hosts = addRecentHost(hosts, '192.168.0.10');
    expect(hosts).toEqual(['http://192.168.0.10:47891', 'http://10.0.0.5:47891']);
  });
});
