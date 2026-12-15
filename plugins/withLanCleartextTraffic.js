const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Enables Android cleartext HTTP traffic for local Wi-Fi / Tailscale LAN sync.
 * Client-side networkGuard (lib/sync/networkGuard.ts) strictly blocks non-private HTTP URLs.
 */
module.exports = function withLanCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults?.manifest?.application?.[0];
    if (app && app.$) {
      app.$['android:usesCleartextTraffic'] = 'true';
    }
    return cfg;
  });
};
