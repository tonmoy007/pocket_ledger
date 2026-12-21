import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** 48 dp: the minimum touch target (docs/ux-audit-implementation-spec.md §11, WCAG 2.5.5). */
const MIN_TARGET = 48;
/** Paper's IconButton adds 8 dp of padding on each side of the icon (buttonSize = size + 2 * 8). */
const ICON_BUTTON_PADDING = 16;

/** Every `.tsx` under `src`, as [path, source] pairs. */
function sources(dir: string): [string, string][] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    if (!path.endsWith('.tsx')) return [];
    return [[path, readFileSync(path, 'utf8')] as [string, string]];
  });
}

/** The full opening tag that starts at `start`, counting braces so `{...}` and arrow bodies stay inside. */
function tagAt(source: string, start: number): string {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    else if (ch === '>' && depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

describe('Touch targets and screen-reader labels (PR 5 focus pass)', () => {
  const root = join(__dirname, '..', '..');
  const files = sources(join(root, 'src'));

  it('every Paper icon button reaches 48 dp, either by its size or by hitSlop', () => {
    const short: string[] = [];
    for (const [path, source] of files) {
      for (const match of source.matchAll(/<IconButton\b/g)) {
        const tag = tagAt(source, match.index);
        const size = /size=\{?(\d+)/.exec(tag);
        const iconSize = size === null ? 24 : Number(size[1]);
        if (tag.includes('importantForAccessibility="no"')) continue;
        if (tag.includes('hitSlop')) continue;
        if (iconSize + ICON_BUTTON_PADDING >= MIN_TARGET) continue;
        short.push(`${path}:${source.slice(0, match.index).split('\n').length} (size ${iconSize})`);
      }
    }
    expect(short).toEqual([]);
  });

  it('every icon-only button has a spoken label', () => {
    const unlabeled: string[] = [];
    for (const [path, source] of files) {
      for (const match of source.matchAll(/<IconButton\b/g)) {
        const tag = tagAt(source, match.index);
        const decorative = tag.includes('accessibilityElementsHidden') || tag.includes('importantForAccessibility="no"');
        if (!decorative && !tag.includes('accessibilityLabel')) {
          unlabeled.push(`${path}:${source.slice(0, match.index).split('\n').length}`);
        }
      }
    }
    expect(unlabeled).toEqual([]);
  });

  it('keeps the react-native-paper touch-target patch: Paper buttons, chips and segmented buttons reach 48 dp', () => {
    const patch = readFileSync(join(root, 'patches/react-native-paper+5.15.5.patch'), 'utf8');
    expect(patch).toContain('hitSlop={hitSlop ?? { top: 6, bottom: 6 }}');
    expect(patch).toContain('hitSlop={hitSlop ?? { top: 8, bottom: 8, left: 2, right: 2 }}');
    expect(patch).toContain('hitSlop={15}');

    const paper = join(root, 'node_modules/react-native-paper/src/components');
    expect(readFileSync(join(paper, 'Button/Button.tsx'), 'utf8')).toContain('hitSlop={hitSlop ?? { top: 6, bottom: 6 }}');
    expect(readFileSync(join(paper, 'Chip/Chip.tsx'), 'utf8')).toContain('hitSlop={hitSlop ?? { top: 8, bottom: 8, left: 2, right: 2 }}');
    expect(readFileSync(join(paper, 'Chip/Chip.tsx'), 'utf8')).toContain('hitSlop={15}');
    expect(readFileSync(join(paper, 'SegmentedButtons/SegmentedButtonItem.tsx'), 'utf8')).toContain(
      'hitSlop={hitSlop ?? { top: 6, bottom: 6 }}',
    );
  });
});
