import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import appConfig from '../../app.json';

type PluginEntry = string | [string, Record<string, unknown>?];

const plugins = appConfig.expo.plugins as PluginEntry[];

function options(name: string): Record<string, unknown> {
  const entry = plugins.find((plugin) => (typeof plugin === 'string' ? plugin : plugin[0]) === name);
  if (entry === undefined) throw new Error(`Plugin ${name} is not configured`);
  return typeof entry === 'string' ? {} : (entry[1] ?? {});
}

describe('app.json native configuration', () => {
  it('encrypts the database and disables Android backups', () => {
    expect(options('expo-sqlite').useSQLCipher).toBe(true);
    expect(appConfig.expo.android.allowBackup).toBe(false);
  });

  it('removes the network permission from Android release builds', () => {
    expect(plugins).toContain('./plugins/with-release-network-block');
  });

  it('keeps the ML Kit Document Scanner (a Play services download) out of Android builds', () => {
    expect(plugins).toContain('./plugins/with-no-document-scanner');
    const plugin = readFileSync(join(__dirname, '../../plugins/with-no-document-scanner.js'), 'utf8');
    expect(plugin).toContain("'expo.camera.document-scanner-enabled'");
    expect(plugin).toContain("value: 'false'");
  });

  it('leaves ML Kit out of the iOS app, where nothing can block its analytics', () => {
    const config = readFileSync(join(__dirname, '../../react-native.config.js'), 'utf8');
    expect(config).toContain("'@react-native-ml-kit/text-recognition': { platforms: { ios: null } }");
  });

  it('builds llama.rn from source on iOS, so its log patch applies there too', () => {
    const plugin = readFileSync(join(__dirname, '../../plugins/with-llama-rn.js'), 'utf8');
    expect(plugin).toContain("ENV['RNLLAMA_BUILD_FROM_SOURCE'] = '1'");
  });

  it('asks the iPhone camera for a photo on its own queue (patched in patches/, built from source)', () => {
    const swift = readFileSync(join(__dirname, '../../node_modules/expo-camera/ios/Current/CameraPhotoCapture.swift'), 'utf8');
    expect(swift).toContain('sessionQueue.async');
    expect(swift).toContain('didFinishCaptureFor');
    const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { expo: { autolinking: { ios: { buildFromSource: string[] } } } };
    expect(pkg.expo.autolinking.ios.buildFromSource).toContain('^expo-camera$');
  });

  it('bundles only the ML Kit scripts the app uses (patched in patches/)', () => {
    const root = join(__dirname, '../../node_modules/@react-native-ml-kit/text-recognition');
    const gradle = readFileSync(join(root, 'android/build.gradle'), 'utf8');
    const podspec = readFileSync(join(root, 'RNMLKitTextRecognition.podspec'), 'utf8');
    expect(gradle).toContain("com.google.mlkit:text-recognition:16.0.1");
    // The play-services variant would download its model at first use.
    expect(gradle).not.toContain('play-services-mlkit-text-recognition');
    for (const script of ['chinese', 'japanese', 'korean']) {
      expect(gradle).not.toContain(`text-recognition-${script}`);
      expect(podspec.toLowerCase()).not.toContain(`textrecognition${script}`);
    }
  });

  it('blocks the activity-recognition permission that expo-sensors would add', () => {
    expect(appConfig.expo.android.blockedPermissions).toContain('android.permission.ACTIVITY_RECOGNITION');
    expect(options('expo-sensors').motionPermission).toBe(false);
  });

  // M4b hardening: the release APK listed these without using them (docs/milestones/m0.md). The
  // gallery uses the system photo picker, which needs no storage permission.
  it.each(['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'])('blocks the unused %s', (permission) => {
    expect(appConfig.expo.android.blockedPermissions).toContain(permission);
  });

  it('never blocks CAMERA or RECORD_AUDIO', () => {
    expect(appConfig.expo.android.blockedPermissions).not.toContain('android.permission.CAMERA');
    expect(appConfig.expo.android.blockedPermissions).not.toContain('android.permission.RECORD_AUDIO');
  });

  it('adds the "Scan receipt" launcher shortcut through the app deep link', () => {
    expect(plugins).toContain('./plugins/with-scan-shortcut');
    expect(appConfig.expo.scheme).toBe('pocketledger');
  });

  // Passing `false` to these plugins does not just skip a permission: it strips CAMERA or
  // RECORD_AUDIO from the whole app, which silently breaks receipt scanning or voice entry.
  it.each([
    ['expo-image-picker', 'cameraPermission'],
    ['expo-image-picker', 'microphonePermission'],
    ['expo-image-picker', 'photosPermission'],
    ['expo-camera', 'cameraPermission'],
    ['expo-camera', 'microphonePermission'],
    ['expo-audio', 'microphonePermission'],
  ])('%s explains %s instead of blocking it', (plugin, key) => {
    const value = options(plugin)[key];
    expect(typeof value).toBe('string');
    expect(String(value)).toMatch(/never uploaded/);
  });

  it('keeps the microphone permission for voice entry', () => {
    expect(options('expo-audio').recordAudioAndroid).toBe(true);
  });

  it('uses one explanation per permission across plugins', () => {
    expect(options('expo-image-picker').cameraPermission).toBe(options('expo-camera').cameraPermission);
    expect(options('expo-image-picker').microphonePermission).toBe(options('expo-audio').microphonePermission);
    expect(options('expo-camera').microphonePermission).toBe(options('expo-audio').microphonePermission);
  });
});
