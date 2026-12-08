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
