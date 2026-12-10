const { AndroidConfig, withAndroidManifest, withDangerousMod, withStringsXml } = require('expo/config-plugins');
const fs = require('fs/promises');
const path = require('path');

/**
 * Android launcher shortcut "Scan receipt": long-press the app icon and the camera opens already
 * scanning, through the app's own deep link. A static shortcut, so nothing runs in the
 * background and no permission is added. Labels in English and Bangla.
 */

const SHORT = { en: 'Scan receipt', bn: 'রসিদ স্ক্যান' };
const LONG = { en: 'Scan a receipt', bn: 'রসিদ স্ক্যান করুন' };

function shortcutsXml(packageName, scheme) {
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
    <shortcut
        android:shortcutId="scan_receipt"
        android:enabled="true"
        android:icon="@mipmap/ic_launcher"
        android:shortcutShortLabel="@string/shortcut_scan_short"
        android:shortcutLongLabel="@string/shortcut_scan_long">
        <intent
            android:action="android.intent.action.VIEW"
            android:targetPackage="${packageName}"
            android:targetClass="${packageName}.MainActivity"
            android:data="${scheme}://receipt/capture" />
    </shortcut>
</shortcuts>
`;
}

function stringsXml(language) {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="shortcut_scan_short">${SHORT[language]}</string>
    <string name="shortcut_scan_long">${LONG[language]}</string>
</resources>
`;
}

module.exports = function withScanShortcut(config) {
  const packageName = config.android && config.android.package;
  const scheme = Array.isArray(config.scheme) ? config.scheme[0] : config.scheme;
  if (!packageName || !scheme) throw new Error('with-scan-shortcut needs android.package and scheme in app.json');

  config = withStringsXml(config, (modConfig) => {
    for (const name of ['shortcut_scan_short', 'shortcut_scan_long']) {
      modConfig.modResults = AndroidConfig.Strings.setStringItem(
        [{ $: { name, translatable: 'true' }, _: name === 'shortcut_scan_short' ? SHORT.en : LONG.en }],
        modConfig.modResults,
      );
    }
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const res = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      await fs.mkdir(path.join(res, 'xml'), { recursive: true });
      await fs.writeFile(path.join(res, 'xml', 'shortcuts.xml'), shortcutsXml(packageName, scheme));
      await fs.mkdir(path.join(res, 'values-bn'), { recursive: true });
      await fs.writeFile(path.join(res, 'values-bn', 'shortcut_strings.xml'), stringsXml('bn'));
      return modConfig;
    },
  ]);

  return withAndroidManifest(config, (modConfig) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(modConfig.modResults);
    const metaData = (activity['meta-data'] = activity['meta-data'] || []);
    if (!metaData.some((item) => item.$['android:name'] === 'android.app.shortcuts')) {
      metaData.push({ $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/shortcuts' } });
    }
    return modConfig;
  });
};
