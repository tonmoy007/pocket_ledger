const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Signs release builds with the owner's own key when the build machine provides one,
 * and otherwise keeps the template's debug signing. No key, path or password is ever
 * written into the repository: the values are Gradle properties, usually set in
 * ~/.gradle/gradle.properties on the machine that builds the beta (docs/beta/README.md).
 */
const STORE_FILE = 'POCKETLEDGER_UPLOAD_STORE_FILE';
const MARKER = '// pocketledger: release signing';

const RELEASE_SIGNING = `        ${MARKER}
        if (project.hasProperty('${STORE_FILE}')) {
            release {
                storeFile file(project.property('${STORE_FILE}'))
                storePassword project.property('POCKETLEDGER_UPLOAD_STORE_PASSWORD')
                keyAlias project.property('POCKETLEDGER_UPLOAD_KEY_ALIAS')
                keyPassword project.property('POCKETLEDGER_UPLOAD_KEY_PASSWORD')
            }
        }
`;

const RELEASE_BUILD_TYPE = /(release \{\s*(?:\/\/[^\n]*\n\s*)*)signingConfig signingConfigs\.debug/;

function addReleaseSigning(gradle) {
  if (gradle.includes(MARKER)) return gradle;
  if (!gradle.includes('signingConfigs {') || !RELEASE_BUILD_TYPE.test(gradle)) {
    throw new Error('with-release-signing: android/app/build.gradle no longer matches the Expo template. Update the plugin.');
  }
  return gradle
    .replace('signingConfigs {\n', `signingConfigs {\n${RELEASE_SIGNING}`)
    .replace(
      RELEASE_BUILD_TYPE,
      `$1signingConfig project.hasProperty('${STORE_FILE}') ? signingConfigs.release : signingConfigs.debug`,
    );
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (modConfig) => {
    modConfig.modResults.contents = addReleaseSigning(modConfig.modResults.contents);
    return modConfig;
  });
};
module.exports.addReleaseSigning = addReleaseSigning;
