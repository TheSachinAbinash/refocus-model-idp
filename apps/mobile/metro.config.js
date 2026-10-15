const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
const buildRoot = process.env.REFOCUS_ANDROID_BUILD_ROOT;

// pnpm's workspace junction retains its physical drive target when Gradle runs
// through a temporary Windows drive mapping. Resolve this package through the
// build root so Metro sees it inside its watched workspace. Normal builds keep
// Expo's automatic monorepo configuration.
if (buildRoot) {
  config.watchFolders = [...new Set([...config.watchFolders, buildRoot])];
  config.resolver.extraNodeModules = {
    ...config.resolver.extraNodeModules,
    '@refocus/shared': path.join(buildRoot, 'packages/shared'),
  };
}

module.exports = config;
