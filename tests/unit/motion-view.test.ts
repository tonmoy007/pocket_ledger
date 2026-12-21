import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { layoutMotion } from '@/components/layout-motion';

describe('layoutMotion', () => {
  const motion = { entering: 'fade-in', exiting: 'fade-out', layout: 'linear' };

  it('keeps entering, exiting and layout when motion is allowed', () => {
    expect(layoutMotion(false, motion)).toBe(motion);
  });

  it('drops all three when the system asks for reduced motion', () => {
    const result = layoutMotion(true, motion);
    expect(result).toEqual({});
    expect('entering' in result).toBe(false);
    expect('exiting' in result).toBe(false);
    expect('layout' in result).toBe(false);
  });
});

/** Every `.tsx` file under `dir`. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

/** The opening tag of each `<Animated.X ...>` in `text`, braces in props included. */
function animatedTags(text: string): string[] {
  const tags: string[] = [];
  for (const match of text.matchAll(/<Animated\.[A-Za-z]+\b/g)) {
    let depth = 0;
    let end = match.index;
    for (; end < text.length; end += 1) {
      const char = text[end];
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0) break;
    }
    tags.push(text.slice(match.index, end + 1));
  }
  return tags;
}

describe('layout animations go through MotionView', () => {
  const root = join(__dirname, '..', '..');

  it('no Animated component gets entering, exiting or layout directly', () => {
    const offenders: string[] = [];
    for (const file of [...sources(join(root, 'src')), ...sources(join(root, 'app'))]) {
      if (file.endsWith('motion-view.tsx')) continue;
      const text = readFileSync(file, 'utf8');
      for (const tag of animatedTags(text)) {
        if (/\b(entering|exiting|layout)=/.test(tag)) {
          offenders.push(`${relative(root, file)}: ${tag.slice(0, 60)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('a dragged sheet settles without a spring under reduced motion', () => {
    const sheet = readFileSync(join(root, 'src/components/bottom-sheet.tsx'), 'utf8');
    expect(sheet).toContain('drag.set(reduceMotion ? 0 : withSpring(0, GESTURE_SPRING));');
  });

  it('every file with a shared-value animation checks reduced motion', () => {
    const offenders: string[] = [];
    for (const file of [...sources(join(root, 'src')), ...sources(join(root, 'app'))]) {
      const text = readFileSync(file, 'utf8');
      if (!text.includes('useAnimatedStyle')) continue;
      if (!text.includes('useReducedMotion') && !text.includes('MotionView')) {
        offenders.push(relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
