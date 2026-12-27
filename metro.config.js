const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

/**
 * `@expo/ui` is only in the iPhone app, for its widgets (D-267). Expo Router loads it on Android when
 * it finds it installed, and its Android side is left out of the build (`expo.autolinking` in
 * package.json), so there it resolves to an empty module.
 */
config.resolver.resolveRequest = (context, moduleName, platform) =>
  platform === 'android' && moduleName.startsWith('@expo/ui') ? { type: 'empty' } : context.resolveRequest(context, moduleName, platform);

module.exports = config;
