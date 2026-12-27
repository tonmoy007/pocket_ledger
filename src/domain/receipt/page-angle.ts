import type { OcrLine } from './types';

/** Text turned further than this from upright is printed sideways, not tilted by the hand. */
const SIDEWAYS_DEG = 45;

/** Tilt beyond this is noise (the same limit as `groupRows`). */
const MAX_ANGLE_DEG = 20;
/** Text at least this many times wider than high has a baseline worth measuring. */
const WIDE_TEXT = 5;
/** How far from the measured angle the best row alignment is looked for. Beyond about 2.5° the
 *  price of one row starts to line up with the name of the next. */
const SEARCH_DEG = 2.5;
const COARSE_STEP_DEG = 0.25;
const FINE_STEP_DEG = 0.05;
/** Centres of one printed row lie within about this share of the text height once upright. */
const ALIGNED_SHARE = 0.2;

/**
 * Leaves out text printed sideways, such as a bank's name along both edges of a card slip: it
 * belongs to no row, and pieces of it would join the rows beside it. When most of the page is
 * sideways the photo itself is turned, and everything is kept.
 */
export function withoutSidewaysText<Line extends Pick<OcrLine, 'angleDeg'>>(lines: readonly Line[]): readonly Line[] {
  const upright = lines.filter((line) => line.angleDeg === undefined || !Number.isFinite(line.angleDeg) || Math.abs(line.angleDeg) <= SIDEWAYS_DEG);
  return upright.length * 2 > lines.length ? upright : lines;
}

function weightedMedian(values: readonly { readonly value: number; readonly weight: number }[]): number {
  const sorted = [...values].sort((a, b) => a.value - b.value);
  const half = sorted.reduce((sum, item) => sum + item.weight, 0) / 2;
  let seen = 0;
  for (const item of sorted) {
    seen += item.weight;
    if (seen >= half) return item.value;
  }
  return 0;
}

function measuredAngle(lines: readonly OcrLine[]): number {
  const measured = lines.flatMap((line) =>
    line.angleDeg !== undefined && Number.isFinite(line.angleDeg) && Math.abs(line.angleDeg) <= MAX_ANGLE_DEG
      ? [{ value: line.angleDeg, weight: line.width, wide: line.width >= WIDE_TEXT * line.height }]
      : [],
  );
  const wide = measured.filter((line) => line.wide);
  return weightedMedian(wide.length > 0 ? wide : measured);
}

/** Higher when more fragments share a height on the page after turning it back by `angleDeg`. */
function alignment(lines: readonly OcrLine[], angleDeg: number, reach: number): number {
  const angle = (angleDeg * Math.PI) / 180;
  const heights = lines
    .map((line) => (line.top + line.height / 2) * Math.cos(angle) - (line.left + line.width / 2) * Math.sin(angle))
    .sort((a, b) => a - b);
  let score = 0;
  heights.forEach((height, index) => {
    for (let next = index + 1; next < heights.length; next++) {
      const apart = ((heights[next] ?? Infinity) - height) / reach;
      if (apart > 3) break;
      score += Math.exp(-apart * apart);
    }
  });
  return score;
}

/**
 * The tilt of the whole photo, for an engine whose angles are rough line by line.
 *
 * Apple Vision reports 0° for short texts such as prices, and is off by a degree or more on longer
 * ones. Over the width of a receipt that is enough to move a price to the next row. The wide texts
 * give a first angle, and the angle nearby that lines the fragments up best in rows is used.
 */
export function pageAngle(lines: readonly OcrLine[]): number {
  if (lines.length === 0) return 0;
  const byHeight = lines.map((line) => line.height).sort((a, b) => a - b);
  const reach = Math.max(1, (byHeight[Math.floor(byHeight.length / 2)] ?? 1) * ALIGNED_SHARE);

  const search = (from: number, range: number, step: number): number => {
    let best = from;
    let bestScore = alignment(lines, from, reach);
    const steps = Math.round(range / step);
    for (let index = 1; index <= steps; index++) {
      for (const angle of [from - index * step, from + index * step]) {
        const score = alignment(lines, angle, reach);
        if (score > bestScore) {
          best = angle;
          bestScore = score;
        }
      }
    }
    return best;
  };
  return search(search(measuredAngle(lines), SEARCH_DEG, COARSE_STEP_DEG), COARSE_STEP_DEG, FINE_STEP_DEG);
}
