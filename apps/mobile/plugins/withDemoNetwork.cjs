const { withAndroidManifest } = require('expo/config-plugins');

// Opt in only for the local-server demonstration; HTTPS builds need no cleartext permission.
module.exports = (config, { allowCleartext = false } = {}) =>
  withAndroidManifest(config, (config) => {
    config.modResults.manifest.application[0].$['android:usesCleartextTraffic'] =
      String(allowCleartext);
    return config;
  });
