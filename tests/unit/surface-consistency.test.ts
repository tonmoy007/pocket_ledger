import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** docs/ui-rules.md §2: flat outlined surfaces over shadows, with theme tokens. */
describe('settings surfaces are flat and outlined', () => {
  const files = [
    ['backup', 'src/features/backup/backup-screen.tsx'],
    ['ai', 'src/features/settings/ai-screen.tsx'],
    ['model', 'src/features/settings/model-card.tsx'],
  ] as const;

  it.each(files)('%s screen uses no shadows or hardcoded colours', (_name, relative) => {
    const source = readFileSync(join(__dirname, '..', '..', relative), 'utf8');
    expect(source).not.toMatch(/elevation=\{[1-9]|shadow(Color|Opacity|Radius|Offset)|#[0-9a-fA-F]{3,8}\b/);
    expect(source).toContain('elevation={0}');
    expect(source).toContain('theme.colors.outlineVariant');
  });

  it('the backup card outlines instead of shadowing', () => {
    const source = readFileSync(join(__dirname, '..', '..', 'src/features/backup/backup-screen.tsx'), 'utf8');
    expect(source).toContain('mode="flat"');
    expect(source).toMatch(/borderWidth: highlight \? 2 : 1/);
  });

  it('the AI cards and lists have a 1px outline', () => {
    const source = readFileSync(join(__dirname, '..', '..', 'src/features/settings/ai-screen.tsx'), 'utf8');
    expect(source.match(/mode="flat" elevation=\{0\}/g)).toHaveLength(4);
    expect(source).toContain('borderWidth: 1');
  });
});
