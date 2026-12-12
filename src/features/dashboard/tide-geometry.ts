/**
 * Shapes for Home's "Money tide" card (D-176): the wave outlines, where the water stands, and the
 * faint background patterns. Pure functions of the card's size, so they are drawn once per layout
 * and only moved (never redrawn) by the animation.
 */

/** Wave height in points, crest to trough. */
export const WAVE_AMPLITUDE = 7;

/** The water never sits flat on the floor or covers the top line of text. */
const LEVEL_MIN = 0.08;
const LEVEL_MAX = 0.9;

/** Background patterns that can sit under the waves. `kantha` is the default (D-177). */
export const TIDE_MOTIFS = ['kantha', 'ripples', 'dots', 'none'] as const;
export type TideMotif = (typeof TIDE_MOTIFS)[number];

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * A wavy line from x = 0 to x = `length`, with `count` whole waves, swinging `amplitude` points
 * either side of `y`. Built from quadratic curves whose control points alternate up and down
 * (`T` mirrors the last one), which is close enough to a sine at this size.
 */
export function wavyLine(length: number, y: number, count: number, amplitude: number): string {
  const waves = Math.max(1, Math.round(count));
  const half = length / (waves * 2);
  let d = `M0 ${round(y)} Q${round(half / 2)} ${round(y - 2 * amplitude)} ${round(half)} ${round(y)}`;
  for (let i = 2; i <= waves * 2; i += 1) d += ` T${round(half * i)} ${round(y)}`;
  return d;
}

/**
 * A filled wave, twice the card's width so that sliding it left by one card width loops without a
 * seam: `wavesPerWidth` whole waves fit in each width. The crest line sits at y = amplitude and the
 * fill runs down to `height`.
 */
export function wavePath(width: number, height: number, wavesPerWidth: number, amplitude = WAVE_AMPLITUDE): string {
  const waves = Math.max(1, Math.round(wavesPerWidth));
  return `${wavyLine(width * 2, amplitude, waves * 2, amplitude / 2)} L${round(width * 2)} ${round(height)} L0 ${round(height)} Z`;
}

/**
 * How far down the card the wave layer starts, so that its crest stands at the share of income
 * spent: 0 % leaves a low tide at the bottom, 100 % fills the card to just under the top line.
 */
export function tideLevel(sharePercent: number, height: number, amplitude = WAVE_AMPLITUDE): number {
  const share = Number.isFinite(sharePercent) ? sharePercent / 100 : 0;
  const filled = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, share));
  return round(height * (1 - filled) - amplitude);
}

export type MotifShapes = {
  /** Open strokes. `dash` is a stroke-dasharray when the lines are stitched. */
  readonly lines: readonly string[];
  readonly dash?: string;
  readonly circles: readonly { readonly cx: number; readonly cy: number; readonly r: number }[];
  /** Rings are stroked, dots are filled. */
  readonly filled: boolean;
};

const EMPTY: MotifShapes = { lines: [], circles: [], filled: false };

/**
 * The faint pattern behind the waves:
 * - `kantha`: rows of running stitch along gentle waves, after nakshi kantha quilts.
 * - `ripples`: rings spreading from the top-right corner, like a coin dropped in water.
 * - `dots`: a halftone of dots that thins out towards the bottom-left.
 * - `none`: the gradient and waves only.
 */
export function motifShapes(kind: TideMotif, width: number, height: number): MotifShapes {
  if (width <= 0 || height <= 0) return EMPTY;
  switch (kind) {
    case 'kantha': {
      const lines: string[] = [];
      const count = Math.max(2, Math.round(width / 90));
      for (let y = 14; y < height; y += 18) lines.push(wavyLine(width, y, count, 2.5));
      return { lines, dash: '5 4', circles: [], filled: false };
    }
    case 'ripples': {
      const circles = [];
      const reach = Math.hypot(width, height) * 0.7;
      for (let r = 22; r < reach; r += 26) circles.push({ cx: round(width * 0.92), cy: round(height * 0.08), r });
      return { lines: [], circles, filled: false };
    }
    case 'dots': {
      const circles = [];
      const step = 14;
      for (let y = step / 2; y < height; y += step) {
        for (let x = step / 2; x < width; x += step) {
          // Bigger towards the top-right corner, gone towards the bottom-left.
          const weight = (x / width + (1 - y / height)) / 2;
          const r = round(weight * 2.2);
          if (r >= 0.6) circles.push({ cx: round(x), cy: round(y), r });
        }
      }
      return { lines: [], circles, filled: true };
    }
    case 'none':
      return EMPTY;
  }
}
