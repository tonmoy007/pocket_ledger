import type { OcrLine } from './types';

/** Text turned further than this from upright is printed sideways, not tilted by the hand. */
const SIDEWAYS_DEG = 45;

/**
 * The angle without its direction of reading: 178° is -2°. An engine sometimes reports a short
 * piece such as "0.00" upside down, though it stands in its row like the others.
 */
function uprightAngle(angleDeg: number): number {
  return angleDeg > 90 ? angleDeg - 180 : angleDeg < -90 ? angleDeg + 180 : angleDeg;
}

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
  const upright = lines.filter((line) => line.angleDeg === undefined || !Number.isFinite(line.angleDeg) || Math.abs(uprightAngle(line.angleDeg)) <= SIDEWAYS_DEG);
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

/** Higher when more of these heights, sorted, lie together. */
function closeness(heights: readonly number[], reach: number): number {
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

/** Higher when more fragments share a height on the page after turning it back by `angleDeg`. */
function alignment(lines: readonly OcrLine[], angleDeg: number, reach: number): number {
  const angle = (angleDeg * Math.PI) / 180;
  const heights = lines
    .map((line) => (line.top + line.height / 2) * Math.cos(angle) - (line.left + line.width / 2) * Math.sin(angle))
    .sort((a, b) => a - b);
  return closeness(heights, reach);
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

/* ---------- Paper that is not flat ---------- */

/** Fewer fragments than this say nothing about how the tilt changes along the paper. */
const MIN_LINES_TO_BEND = 16;
/** Distance between the places where the tilt is measured, and how far around each, in text heights. */
const PLACE_STEP = 2;
const PLACE_REACH = 4;
/** The tilt is looked for this far on both sides of the page's own. */
const BEND_DEG = 10;
const BEND_STEP_DEG = 0.25;
/** The price of a tilt that differs by 1° from the texts around it. Vision is a degree off at most, and one row off is 3° or more. */
const MEASURED_COST = 0.05;
/** The price of a tilt that changes by 1° from one place to the next: paper bends gradually. */
const CHANGE_COST = 0.6;

/** A more bent shape is used only when it lines the fragments up this much better than a simpler one. */
const MIN_BEND_GAIN = 1.05;
/** Shapes tried, by the number of heights at which their tilt is set: an even change, then a curve. */
const BEND_SHAPES = [2, 4] as const;
const FIRST_NUDGE_DEG = 0.8;
const LAST_NUDGE_DEG = 0.05;

interface Place {
  readonly y: number;
  /** For each tilt tried, how well the fragments here stand in rows, from 0 to 1. */
  readonly scores: readonly number[];
}

/**
 * The tilt at each height of a photo of paper that is not flat.
 *
 * A long receipt held in the hand curves, so its rows lean one way at the top and another way at
 * the bottom. At several heights the tilt that lines up the fragments best is looked for. A tilt
 * that is one row off lines them up as well, so the choice is made for the whole photo at once:
 * near the angles of the wide texts, and changing gradually. That gives the start; a smooth shape
 * is then fitted to all fragments together, which also settles the ends, where few rows are near.
 */
export function tiltAlong(lines: readonly OcrLine[], width: number): (y: number) => number {
  const page = pageAngle(lines);
  if (lines.length < MIN_LINES_TO_BEND) return () => page;
  const byHeight = lines.map((line) => line.height).sort((a, b) => a - b);
  const textHeight = Math.max(1, byHeight[Math.floor(byHeight.length / 2)] ?? 1);
  const reach = Math.max(1, textHeight * ALIGNED_SHARE);
  const middle = width / 2;
  const points = lines.map((line) => ({ x: line.left + line.width / 2 - middle, y: line.top + line.height / 2, line }));
  const top = Math.min(...points.map((point) => point.y));
  const bottom = Math.max(...points.map((point) => point.y));
  const tilts = Array.from({ length: Math.round((2 * BEND_DEG) / BEND_STEP_DEG) + 1 }, (_, index) => page - BEND_DEG + index * BEND_STEP_DEG);
  const slopes = tilts.map((tilt) => Math.tan((tilt * Math.PI) / 180));

  const places: Place[] = [];
  const count = Math.max(2, Math.round((bottom - top) / (textHeight * PLACE_STEP)) + 1);
  for (let index = 0; index < count; index++) {
    const y = top + ((bottom - top) * index) / (count - 1);
    // Wide enough for the lowest and highest end of the rows here, whatever their tilt.
    const near = points.filter((point) => Math.abs(point.y - y) <= textHeight * PLACE_REACH + Math.abs(point.x) * 0.2);
    const wide = near.filter(({ line }) => line.angleDeg !== undefined && Math.abs(line.angleDeg) <= MAX_ANGLE_DEG && line.width >= WIDE_TEXT * line.height);
    const measured = wide.length > 0 ? weightedMedian(wide.map(({ line }) => ({ value: line.angleDeg ?? 0, weight: line.width }))) : null;
    const raw = slopes.map((slope) => {
      const heights = near.map((point) => point.y - point.x * slope).filter((height) => Math.abs(height - y) <= textHeight * PLACE_REACH).sort((a, b) => a - b);
      return heights.length > 0 ? closeness(heights, reach) / heights.length : 0;
    });
    const best = Math.max(...raw, 1e-9);
    places.push({ y, scores: raw.map((score, at) => score / best - (measured === null ? 0 : MEASURED_COST * Math.abs((tilts[at] ?? 0) - measured))) });
  }

  // The best chain of tilts from top to bottom.
  const change = CHANGE_COST * BEND_STEP_DEG;
  const from: number[][] = [];
  let totals = places[0]?.scores ?? [];
  for (const place of places.slice(1)) {
    const back: number[] = [];
    const reached = totals.map((_, at) => at);
    const values = [...totals];
    // A cost that grows evenly with the distance needs one pass in each direction.
    for (let at = 1; at < values.length; at++) {
      if ((values[at - 1] ?? 0) - change > (values[at] ?? 0)) {
        values[at] = (values[at - 1] ?? 0) - change;
        reached[at] = reached[at - 1] ?? at;
      }
    }
    for (let at = values.length - 2; at >= 0; at--) {
      if ((values[at + 1] ?? 0) - change > (values[at] ?? 0)) {
        values[at] = (values[at + 1] ?? 0) - change;
        reached[at] = reached[at + 1] ?? at;
      }
    }
    totals = values.map((value, at) => {
      back.push(reached[at] ?? at);
      return value + (place.scores[at] ?? 0);
    });
    from.push(back);
  }
  let at = totals.indexOf(Math.max(...totals));
  const chain = [at];
  for (const back of from.reverse()) {
    at = back[at] ?? at;
    chain.unshift(at);
  }
  const found = (share: number) => tilts[chain[Math.round(share * (count - 1))] ?? 0] ?? page;

  const score = (tiltAt: (share: number) => number): number => {
    const heights = points
      .map((point) => {
        const tilt = tiltAtMiddle((y) => tiltAt(bottom > top ? (y - top) / (bottom - top) : 0), point.x, point.y);
        return point.y - point.x * Math.tan((tilt * Math.PI) / 180);
      })
      .sort((a, b) => a - b);
    return closeness(heights, reach);
  };
  let best = (_: number) => page;
  let bestScore = score(best);
  for (const nodes of BEND_SHAPES) {
    // The ends of the chain are its weakest part, so the start is read a little inside them.
    const values = Array.from({ length: nodes }, (_, node) => found(0.1 + (0.8 * node) / (nodes - 1)));
    let shapeScore = score(through(values));
    for (let nudge = FIRST_NUDGE_DEG; nudge >= LAST_NUDGE_DEG; nudge /= 2) {
      for (let node = 0; node < nodes; node++) {
        for (const step of [-nudge, nudge]) {
          const tried = values.map((value, index) => (index === node ? value + step : value));
          const triedScore = score(through(tried));
          if (triedScore <= shapeScore) continue;
          values[node] = tried[node] ?? 0;
          shapeScore = triedScore;
        }
      }
    }
    if (shapeScore <= bestScore * MIN_BEND_GAIN) continue;
    best = through(values);
    bestScore = shapeScore;
  }
  return (y) => best(bottom > top ? (y - top) / (bottom - top) : 0);
}

/** The smooth curve through values set at even distances from 0 to 1, kept level outside them. */
function through(values: readonly number[]): (share: number) => number {
  const last = values.length - 1;
  return (share) => {
    const at = Math.min(1, Math.max(0, share)) * last;
    return values.reduce((sum, value, node) => {
      let weight = 1;
      for (let other = 0; other <= last; other++) if (other !== node) weight *= (at - other) / (node - other);
      return sum + value * weight;
    }, 0);
  };
}

/** The tilt of the row that passes through a point `x` right of the middle of the photo, at height `y`. */
function tiltAtMiddle(tiltAt: (y: number) => number, x: number, y: number): number {
  let tilt = tiltAt(y);
  // The end of a row stands higher or lower than its middle; a few rounds settle on the middle.
  for (let round = 0; round < 3; round++) tilt = tiltAt(y - x * Math.tan((tilt * Math.PI) / 180));
  return tilt;
}

/**
 * The same fragments, each with the tilt of the paper where its row crosses the middle of the photo.
 */
export function withTilt<Line extends OcrLine>(lines: readonly Line[], width: number): (Line & { readonly angleDeg: number })[] {
  const tiltAt = tiltAlong(lines, width);
  return lines.map((line) => ({ ...line, angleDeg: tiltAtMiddle(tiltAt, line.left + line.width / 2 - width / 2, line.top + line.height / 2) }));
}
