const { withXcodeProject } = require('expo/config-plugins');

/**
 * Lets Xcode register the app group the iPhone widgets share with the app (D-268). Without it a
 * command line build with a free Apple account gets a profile with an empty group list and stops.
 * Listed before `expo-widgets` in app.json: Expo runs these changes last to first, so the widget
 * target is there by the time this runs.
 */
module.exports = function withWidgetSigning(config) {
  return withXcodeProject(config, (modConfig) => {
    for (const { buildSettings } of Object.values(modConfig.modResults.pbxXCBuildConfigurationSection())) {
      if (buildSettings && buildSettings.PRODUCT_BUNDLE_IDENTIFIER) {
        buildSettings.CODE_SIGN_STYLE = 'Automatic';
        buildSettings.REGISTER_APP_GROUPS = 'YES';
      }
    }
    return modConfig;
  });
};
