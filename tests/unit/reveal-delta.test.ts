import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { revealDelta } from '@/components/reveal-delta';

const visible = { top: 100, bottom: 600 };

describe('revealDelta', () => {
  it('is 0 when the field is already in view', () => {
    expect(revealDelta({ top: 100, bottom: 600 }, visible)).toBe(0);
  });

  it('scrolls down to a field below the visible part', () => {
    expect(revealDelta({ top: 900, bottom: 1080 }, visible)).toBe(480);
  });

  it('scrolls up to a field above it', () => {
    expect(revealDelta({ top: 40, bottom: 220 }, visible)).toBe(-60);
  });

  it('keeps the top in view when the target is taller than the visible part', () => {
    expect(revealDelta({ top: 300, bottom: 1000 }, visible)).toBe(200);
  });
});

describe('Settings', () => {
  const read = (path: string) => readFileSync(join(__dirname, '..', '..', 'src', 'features', 'settings', path), 'utf8');

  it('keeps its fields above the keyboard', () => {
    expect(read('settings-screen.tsx')).toContain('<KeyboardScrollView');
  });

  it('never uses autoFocus: Android focuses before layout and scrolls to the wrong place', () => {
    for (const file of ['settings-screen.tsx', 'currency-section.tsx', 'opening-balance-section.tsx']) {
      expect(read(file)).not.toMatch(/^\s*autoFocus/m);
    }
  });
});
