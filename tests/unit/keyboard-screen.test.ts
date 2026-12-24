import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { keyboardOverlap, keyboardPadding } from '@/components/keyboard-screen';

jest.mock('react-native', () => ({ Keyboard: { addListener: jest.fn() }, Platform: { OS: 'android' }, View: 'View' }));

describe('keyboardOverlap', () => {
  it('pads by the part of the view the keyboard covers', () => {
    expect(keyboardOverlap(914, 622)).toBe(292);
  });

  it('is 0 when the keyboard sits below the view', () => {
    expect(keyboardOverlap(600, 622)).toBe(0);
    expect(keyboardOverlap(622, 622)).toBe(0);
  });

  it('rounds to whole points', () => {
    expect(keyboardOverlap(914.4, 622.1)).toBe(292);
  });
});

function screenFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return screenFiles(path);
    return name.endsWith('-screen.tsx') ? [path] : [];
  });
}

describe('screens with a footer', () => {
  it('use KeyboardScreen so the keyboard never covers Save', () => {
    const root = join(__dirname, '..', '..', 'src', 'features');
    const missing = screenFiles(root).filter((path) => {
      const source = readFileSync(path, 'utf8');
      const hasFooter = /<Surface elevation=\{2\}[^>]*styles\.footer/.test(source);
      const hasInput = source.includes('TextInput');
      return hasFooter && hasInput && !source.includes('<KeyboardScreen');
    });
    expect(missing).toEqual([]);
  });
});

describe('keyboardPadding', () => {
  it('does not count the safe area under a footer twice', () => {
    expect(keyboardPadding(336, 34)).toBe(302);
  });

  it('is the whole overlap without a footer, and never negative', () => {
    expect(keyboardPadding(336, 0)).toBe(336);
    expect(keyboardPadding(0, 34)).toBe(0);
  });
});
