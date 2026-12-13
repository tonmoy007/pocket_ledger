import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every .tsx file under a folder. */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('skeleton loaders, not spinners (docs/ui-rules.md §7)', () => {
  it('no screen or component draws an ActivityIndicator', () => {
    const offenders = [...tsxFiles(join(__dirname, '../../src')), ...tsxFiles(join(__dirname, '../../app'))].filter((path) =>
      /\bActivityIndicator\b/.test(readFileSync(path, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
