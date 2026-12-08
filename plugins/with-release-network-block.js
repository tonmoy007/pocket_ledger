const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs/promises');
const path = require('path');

const RELEASE_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <uses-permission android:name="android.permission.INTERNET" tools:node="remove"/>
</manifest>
`;

module.exports = function withReleaseNetworkBlock(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const releaseDir = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'release');
      await fs.mkdir(releaseDir, { recursive: true });
      await fs.writeFile(path.join(releaseDir, 'AndroidManifest.xml'), RELEASE_MANIFEST);
      return modConfig;
    },
  ]);
};
