import { readFileSync } from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addReleaseSigning } = require('../../plugins/with-release-signing') as { addReleaseSigning: (gradle: string) => string };

/** The signing block of the app/build.gradle that `expo prebuild` writes for SDK 58. */
const TEMPLATE = readFileSync(path.join(__dirname, '../fixtures/expo-app-build.gradle.txt'), 'utf8');

describe('with-release-signing plugin', () => {
  it('uses the owner key only when the build machine provides one, and the debug key otherwise', () => {
    const out = addReleaseSigning(TEMPLATE);
    expect(out).toContain("if (project.hasProperty('POCKETLEDGER_UPLOAD_STORE_FILE')) {");
    expect(out).toContain("signingConfig project.hasProperty('POCKETLEDGER_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug");
    // The debug build type keeps the debug key.
    expect(out).toMatch(/debug \{\s*signingConfig signingConfigs\.debug\s*\}/);
    // Only property names are written; the one literal password is the template's debug key.
    expect(out.match(/storePassword '/g)).toHaveLength(1);
  });

  it('runs once, and fails loudly when the template changes', () => {
    const once = addReleaseSigning(TEMPLATE);
    expect(addReleaseSigning(once)).toBe(once);
    expect(() => addReleaseSigning('android {}')).toThrow(/no longer matches/);
  });
});
