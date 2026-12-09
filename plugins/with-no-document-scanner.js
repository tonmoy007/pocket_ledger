const { withGradleProperties } = require('expo/config-plugins');

const PROPERTY = 'expo.camera.document-scanner-enabled';

/**
 * expo-camera links Google's ML Kit Document Scanner on Android unless this Gradle property
 * is "false". That scanner is a Google Play services module whose screens and models are
 * downloaded at first use, which the app's no-download rule forbids. The app never calls
 * scanDocumentAsync on Android; with the property off the library is compile-only.
 */
module.exports = function withNoDocumentScanner(config) {
  return withGradleProperties(config, (modConfig) => {
    const properties = modConfig.modResults.filter((item) => !(item.type === 'property' && item.key === PROPERTY));
    properties.push({ type: 'property', key: PROPERTY, value: 'false' });
    modConfig.modResults = properties;
    return modConfig;
  });
};
