import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * AGENTS.md invariant 10: never log amounts, merchants, transcripts, OCR text, images, query
 * content, or key material. This scans the app sources so a new `console.*` call has to be
 * reviewed, and checks the llama.rn patch that removed prompt token logging (D-173).
 */
const ROOT = join(__dirname, '..', '..');
const ROOTS = ['src', 'app'].map((root) => join(ROOT, root));
const CONSOLE_CALL = /\bconsole\.(?:log|info|warn|error|debug|trace|dir|table|assert|group|time|profile)\s*\(/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(?:ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('no sensitive prompt or transcript logging', () => {
  const sources = ROOTS.flatMap(files);

  it('reads the app sources', () => {
    expect(sources.length).toBeGreaterThan(100);
  });

  it('keeps console output to the development-only database open diagnostic', () => {
    const hits = sources.flatMap((path) => {
      const text = readFileSync(path, 'utf8');
      return [...text.matchAll(CONSOLE_CALL)].map((match) => `${path.slice(ROOT.length + 1)}:${text.slice(0, match.index).split('\n').length}`);
    });
    expect(hits).toEqual(['src/db/database-provider.tsx:37']);

    const provider = readFileSync(join(ROOT, 'src/db/database-provider.tsx'), 'utf8');
    expect(provider).toContain('if (__DEV__) console.warn(`[db] open failed: ${describeInitError(error)}`);');
  });

  it('keeps the llama.rn prompt logging patch and the beta APK check', () => {
    const patch = readFileSync(join(ROOT, 'patches/llama.rn+0.13.0.patch'), 'utf8');
    expect(patch).toMatch(/^-.*prompt_tokens = /m);
    expect(patch).toContain('LOG_INFO(MSG, ...) LOG_VERBOSE');

    const plugin = readFileSync(join(ROOT, 'plugins/with-llama-rn.js'), 'utf8');
    expect(plugin).toContain("'rnllamaBuildFromSource', 'true'");

    const beta = readFileSync(join(ROOT, 'scripts/build-beta-apk.sh'), 'utf8');
    expect(beta).toContain("if strings \"$lib\" | grep -q 'prompt_tokens = '; then");
  });
});
