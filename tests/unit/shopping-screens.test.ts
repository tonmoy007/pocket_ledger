import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const dir = join(root, 'src/features/shopping');
const read = (name: string) => readFileSync(join(dir, name), 'utf8');

describe('shopping screens', () => {
  it.each(['shopping-list-screen.tsx', 'items-screen.tsx', 'item-screen.tsx', 'item-report-screen.tsx', 'match-screen.tsx'])('%s reloads after a change made in a toast', (name) => {
    // A store value named only inside `load` is dropped by the React Compiler, and Undo then shows nothing.
    expect(read(name)).toContain('useReloadOnShoppingChange(reload)');
  });

  it('writes an entry only from the finish sheet (D-216, D-221)', () => {
    const writers = readdirSync(dir).filter((name) => read(name).includes('addManual('));
    expect(writers).toEqual(['finish-sheet.tsx']);
    expect(readFileSync(join(root, 'src/services/shopping-service.ts'), 'utf8')).not.toMatch(/transaction-service|transaction-repository/);
  });

  it('gives every PressableScale a parent with its own size', () => {
    expect(read('icon-sheet.tsx').match(/styles\.cell\}/g)).toHaveLength(2);
    expect(read('item-screen.tsx')).toContain('style={styles.picture}');
  });
});
