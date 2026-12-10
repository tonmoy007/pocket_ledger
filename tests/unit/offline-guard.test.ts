import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Local-only (AGENTS.md invariant 1, SRS M4b "local-only behaviour is verified"): no app source
 * may make a network request or name a web address. The release APK also has no INTERNET
 * permission (`plugins/with-release-network-block`); this catches a request in code before a build.
 */
const ROOTS = ['src', 'app'].map((root) => join(__dirname, '../..', root));
const FORBIDDEN: readonly [string, RegExp][] = [
  ['fetch(', /\bfetch\s*\(/],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/],
  ['WebSocket', /\bWebSocket\b/],
  ['EventSource', /\bEventSource\b/],
  ['a web address', /\b(?:https?|wss?):\/\//i],
  ['a network module', /from\s+['"](?:axios|ky|socket\.io-client|expo-network|@react-native-community\/netinfo|expo-file-system\/next)['"]/],
  ['a download', /\bdownload(?:Async|File)\s*\(/],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(?:ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('offline guard', () => {
  const sources = ROOTS.flatMap(files);

  it('reads the app sources', () => {
    expect(sources.length).toBeGreaterThan(100);
  });

  it.each(FORBIDDEN)('no app source uses %s', (_name, pattern) => {
    const hits = sources.filter((path) => pattern.test(readFileSync(path, 'utf8')));
    expect(hits).toEqual([]);
  });
});
