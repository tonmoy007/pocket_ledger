import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', '..', 'src');

describe('cards (docs/ui-rules.md §5)', () => {
  it('keep nothing but actions after their content, or Paper drops the space under the last button', () => {
    const wrong = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx'))
      .filter((file) => /<\/Card\.Content>\s*<(?!\/Card>|Card\.)/.test(readFileSync(join(SRC, file), 'utf8')));
    expect(wrong).toEqual([]);
  });
});
