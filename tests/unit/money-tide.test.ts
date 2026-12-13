import { heroMeters } from '@/domain/dashboard/dashboard';
import { motifShapes, TIDE_MOTIFS, tideLevel, WAVE_AMPLITUDE, wavePath, wavyLine } from '@/features/dashboard/tide-geometry';
import { TIDE } from '@/theme/motion';
import { darkTheme, lightTheme, tideColors } from '@/theme/theme';

/** An opaque colour, as `#RRGGBB` or Paper's `rgba(r, g, b, 1)`. */
function rgb(colour: string): [number, number, number] {
  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*1\s*)?\)$/i.exec(colour);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  const value = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];
  if (value === undefined) throw new Error(`not an opaque colour: ${colour}`);
  return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16)) as [number, number, number];
}

function over(base: [number, number, number], top: string, alpha: number): [number, number, number] {
  const t = rgb(top);
  return base.map((c, i) => Math.round(c * (1 - alpha) + (t[i] ?? 0) * alpha)) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Numbers in a path, to check that every point stays inside the drawing. */
function coords(d: string): number[] {
  return (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
}

describe('Money tide colours (D-176)', () => {
  it.each([
    ['light', tideColors(lightTheme)],
    ['dark', tideColors(darkTheme)],
  ] as const)('%s theme: text reads at 4.5:1 on the lightest spot and on the tiles', (_name, tide) => {
    // The top stop under both waves and the pattern is the lightest the card gets.
    let lightest = rgb(tide.top);
    lightest = over(lightest, tide.wave, tide.waveBackOpacity);
    lightest = over(lightest, tide.wave, tide.waveFrontOpacity);
    lightest = over(lightest, tide.motif, tide.motifOpacity);
    const tile = over(lightest, tide.tile, tide.tileOpacity);
    expect(contrast(rgb(tide.onSurface), lightest)).toBeGreaterThanOrEqual(4.5);
    for (const colour of [tide.onSurface, tide.income, tide.expense]) {
      expect(contrast(rgb(colour), tile)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(rgb(tide.onAction), rgb(tide.action))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps income and expense apart from each other and from the text', () => {
    for (const tide of [tideColors(lightTheme), tideColors(darkTheme)]) {
      expect(new Set([tide.income, tide.expense, tide.onSurface]).size).toBe(3);
    }
  });
});

describe('Money tide shapes', () => {
  it('draws a wave twice the card wide that loops without a seam', () => {
    const d = wavePath(300, 200, 2);
    expect(d.startsWith(`M0 ${WAVE_AMPLITUDE}`)).toBe(true);
    // Whole waves: the line ends at the same height it started, at twice the width.
    expect(d).toContain(`T600 ${WAVE_AMPLITUDE}`);
    expect(d.endsWith('L600 200 L0 200 Z')).toBe(true);
    for (const n of coords(d)) {
      expect(n).toBeGreaterThanOrEqual(-WAVE_AMPLITUDE);
      expect(n).toBeLessThanOrEqual(600);
    }
  });

  it('draws at least one wave for odd inputs', () => {
    expect(wavyLine(100, 10, 0, 2)).toBe('M0 10 Q25 6 50 10 T100 10');
  });

  it('puts the water line at the share spent, within limits', () => {
    expect(tideLevel(50, 200)).toBe(100 - WAVE_AMPLITUDE);
    // A low tide when nothing is spent, never quite full.
    expect(tideLevel(0, 200)).toBe(200 * 0.92 - WAVE_AMPLITUDE);
    expect(tideLevel(100, 200)).toBe(200 * 0.1 - WAVE_AMPLITUDE);
    expect(tideLevel(250, 200)).toBe(tideLevel(100, 200));
    expect(tideLevel(Number.NaN, 200)).toBe(tideLevel(0, 200));
  });

  it.each(TIDE_MOTIFS)('%s pattern stays inside the card', (kind) => {
    const shapes = motifShapes(kind, 320, 260);
    for (const c of shapes.circles) {
      expect(c.cx).toBeGreaterThanOrEqual(0);
      expect(c.cx).toBeLessThanOrEqual(320);
      expect(c.cy).toBeGreaterThanOrEqual(0);
      expect(c.cy).toBeLessThanOrEqual(260);
      expect(c.r).toBeGreaterThan(0);
    }
    for (const d of shapes.lines) for (const n of coords(d)) expect(n).toBeLessThanOrEqual(320);
    if (kind === 'none') expect(shapes.lines.length + shapes.circles.length).toBe(0);
    else expect(shapes.lines.length + shapes.circles.length).toBeGreaterThan(0);
  });

  it('draws nothing before the card has a size', () => {
    expect(motifShapes('kantha', 0, 100)).toEqual({ lines: [], circles: [], filled: false });
  });

  it('stitches the kantha rows and fills only the dots', () => {
    expect(motifShapes('kantha', 320, 260).dash).toBe('5 4');
    expect(motifShapes('dots', 320, 260).filled).toBe(true);
    expect(motifShapes('ripples', 320, 260).filled).toBe(false);
  });
});

describe('Money tide motion', () => {
  it('drifts slowly and settles quickly', () => {
    expect(TIDE.driftFront).toBeGreaterThanOrEqual(6000);
    expect(TIDE.driftBack).toBeGreaterThan(TIDE.driftFront);
    expect(TIDE.level).toBeLessThanOrEqual(800);
    expect(TIDE.sheen).toBeLessThanOrEqual(1200);
  });
});

describe('Money card meters (D-182)', () => {
  it('shares spent, received and left of what came in', () => {
    expect(heroMeters(30_000, 100_000)).toEqual({ spent: 30, received: 100, left: 70 });
  });

  it('caps spending past income at a full spent meter and nothing left', () => {
    expect(heroMeters(150_000, 100_000)).toEqual({ spent: 100, received: 100, left: 0 });
  });

  it('draws no meters when nothing came in', () => {
    expect(heroMeters(5_000, 0)).toBeNull();
    expect(heroMeters(0, 0)).toBeNull();
  });

  it('rounds to whole percents that still add up', () => {
    const meters = heroMeters(33_333, 100_000);
    expect(meters?.spent).toBe(33);
    expect((meters?.spent ?? 0) + (meters?.left ?? 0)).toBe(100);
  });
});
