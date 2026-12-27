import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import {
  acceptGap,
  addFrame,
  framesInUse,
  keptFrameIds,
  startScanSession,
  toCandidate,
  type FrameVerdict,
  type ScanHint,
  type ScanSessionState,
} from '@/domain/receipt/scan-session';
import type { OcrPage } from '@/domain/receipt/types';

import { makeReceipt, photograph, rowTexts, type PrintedRow } from '../helpers/receipt-fixture';

const TODAY = '2026-12-08';

interface Shot {
  readonly id: string;
  readonly to: number;
  readonly page: OcrPage;
}

interface PanOptions {
  readonly height: number;
  readonly step: number;
  readonly from?: number;
  readonly until?: number;
}

function pan(printed: readonly PrintedRow[], options: PanOptions): Shot[] {
  const until = options.until ?? printed.length;
  const shots: Shot[] = [];
  for (let start = options.from ?? 0; ; start += options.step) {
    const to = Math.min(until, start + options.height);
    const n = shots.length;
    shots.push({
      id: `f${n + 1}`,
      to,
      page: photograph(printed, { from: start, to, skewDeg: n % 2 === 0 ? 2 : -2, scale: n % 3 === 0 ? 1.1 : 1 }),
    });
    if (to >= until) return shots;
  }
}

const shot = (id: string, printed: readonly PrintedRow[], from: number, to: number): Shot => ({
  id,
  to,
  page: photograph(printed, { from, to }),
});

interface Trace {
  readonly state: ScanSessionState;
  readonly verdicts: (FrameVerdict | null)[];
  readonly hints: ScanHint[];
}

function feed(state: ScanSessionState, shots: readonly Shot[]): Trace {
  const verdicts: (FrameVerdict | null)[] = [];
  const hints: ScanHint[] = [];
  let current = state;
  for (const next of shots) {
    current = addFrame(current, next.id, next.page);
    verdicts.push(current.verdict);
    hints.push(current.hint);
  }
  return { state: current, verdicts, hints };
}

const texts = (state: ScanSessionState) => state.rows.map((row) => row.text);
const blank: OcrPage = { width: 1000, height: 1400, lines: [] };

describe('scan session: panning down a long receipt', () => {
  const receipt = makeReceipt({ itemCount: 45 });
  const printed = receipt.printed;
  const all = rowTexts(printed);

  it('joins a slow pan into the whole receipt without any taps', () => {
    const shots = pan(printed, { height: 20, step: 5 });
    const { state, verdicts } = feed(startScanSession(TODAY), shots);

    expect(texts(state)).toEqual(all);
    expect(verdicts[0]).toBe('started');
    expect(verdicts.slice(1).every((verdict) => verdict === 'extended')).toBe(true);
    expect(state.progress).toEqual({ rowCount: all.length, itemCount: 45, headerFound: true, totalFound: true, ready: true });

    const candidate = toCandidate(state);
    expect(candidate.parsed.items).toHaveLength(45);
    expect(candidate.parsed.totalMinor).toBe(receipt.totalMinor);
    expect(candidate.joins.every((join) => join.status === 'matched')).toBe(true);
    expect(candidate.partCount).toBe(keptFrameIds(state).length);
    expect(candidate.partOrder).toEqual(keptFrameIds(state).map((_, index) => index));
    expect(candidate.rawText).toBe(all.join('\n'));
    expect(keptFrameIds(state).length).toBeLessThanOrEqual(MAX_RECEIPT_PARTS);
    expect(keptFrameIds(state).length).toBeLessThan(shots.length);
  });

  it('says ready only once the total is in view and the numbers add up', () => {
    const shots = pan(printed, { height: 20, step: 5 });
    const { hints } = feed(startScanSession(TODAY), shots);
    const totalRow = all.findIndex((text) => text.startsWith('Net Payable'));
    const firstReady = hints.indexOf('ready');

    expect(firstReady).toBe(shots.findIndex((next) => next.to > totalRow));
    expect(hints.slice(0, firstReady).every((hint) => hint === 'move_down')).toBe(true);
  });

  it('is not ready while the bottom of the receipt is missing', () => {
    const { state, hints } = feed(startScanSession(TODAY), pan(printed, { height: 20, step: 5, until: 40 }));
    expect(state.progress).toMatchObject({ totalFound: false, ready: false });
    expect(hints).not.toContain('ready');
  });

  it('adds nothing while the phone is held still', () => {
    const first = addFrame(startScanSession(TODAY), 'a', photograph(printed, { from: 0, to: 20 }));
    const second = addFrame(first, 'b', photograph(printed, { from: 0, to: 20, skewDeg: 1 }));

    expect(second.verdict).toBe('nothing_new');
    expect(second.hint).toBe('move_down');
    expect(second.rows).toBe(first.rows);
    expect(framesInUse(second)).toEqual(['a']);
  });

  it('does not append a frame that skipped ahead: first hold steady, then go back up', () => {
    const { state, verdicts, hints } = feed(startScanSession(TODAY), [
      shot('a', printed, 0, 20),
      shot('b', printed, 30, 50),
      shot('c', printed, 30, 50),
    ]);

    expect(verdicts).toEqual(['started', 'gap', 'gap']);
    expect(hints).toEqual(['move_down', 'hold_steady', 'go_back_up']);
    expect(texts(state)).toEqual(all.slice(0, 20));
    expect(framesInUse(state)).toEqual(['a', 'c']);
    expect(keptFrameIds(state)).toEqual(['a']);

    const back = addFrame(state, 'd', photograph(printed, { from: 15, to: 35 }));
    expect(back).toMatchObject({ verdict: 'extended', hint: 'move_down', misses: 0, pending: null });
    expect(texts(back)).toEqual(all.slice(0, 35));
    expect(framesInUse(back)).toEqual(['a', 'd']);
  });

  it('knows a frame from far above the end is already scanned', () => {
    const scanned = feed(startScanSession(TODAY), pan(printed, { height: 20, step: 5, until: 40 })).state;
    const skipped = addFrame(scanned, 'gap', photograph(printed, { from: 45, to: 60 }));
    const above = addFrame(skipped, 'above', photograph(printed, { from: 2, to: 20 }));

    expect(skipped.verdict).toBe('gap');
    expect(above).toMatchObject({ verdict: 'nothing_new', hint: 'move_down', misses: 0, pending: null });
    expect(above.rows).toBe(scanned.rows);
  });

  it('adds the top of the receipt when the scan was started below it', () => {
    const started = addFrame(startScanSession(TODAY), 'a', photograph(printed, { from: 10, to: 30 }));
    const above = addFrame(started, 'b', photograph(printed, { from: 0, to: 18 }));

    expect(above).toMatchObject({ verdict: 'extended', hint: 'move_down' });
    expect(texts(above)).toEqual(all.slice(0, 30));
    expect(above.frames.map(({ id, firstRow, lastRow }) => ({ id, firstRow, lastRow }))).toEqual([
      { id: 'b', firstRow: 0, lastRow: 17 },
      { id: 'a', firstRow: 10, lastRow: 29 },
    ]);
  });

  it('ignores frames with too little text and keeps what it has', () => {
    const empty = addFrame(startScanSession(TODAY), 'blank', blank);
    expect(empty).toMatchObject({ verdict: 'unreadable', hint: 'start_at_top', rows: [] });

    const started = addFrame(empty, 'a', photograph(printed, { from: 0, to: 20 }));
    const missed = addFrame(started, 'b', photograph(printed, { from: 30, to: 50 }));
    const rule = addFrame(missed, 'rule', photograph(printed, { from: 6, to: 7 }));
    const oneRow = addFrame(rule, 'one', photograph(printed, { from: 20, to: 21 }));

    expect(rule).toMatchObject({ verdict: 'unreadable', hint: 'hold_steady', misses: 1 });
    expect(oneRow).toMatchObject({ verdict: 'unreadable', hint: 'hold_steady', misses: 1 });
    expect(oneRow.rows).toBe(started.rows);
    expect(framesInUse(oneRow)).toEqual(['a', 'b']);
  });

  it('reads a short receipt from one frame and is ready at once', () => {
    const short = makeReceipt({ itemCount: 3 });
    const state = addFrame(startScanSession(TODAY), 'a', photograph(short.printed));

    expect(state).toMatchObject({ verdict: 'started', hint: 'ready' });
    expect(toCandidate(state).parsed.totalMinor).toBe(short.totalMinor);
  });

  it('keeps the fewest photos that still show every row', () => {
    const shots = pan(printed, { height: 20, step: 3 });
    const { state } = feed(startScanSession(TODAY), shots);
    const frames = state.frames;

    expect(texts(state)).toEqual(all);
    expect(frames[0]?.firstRow).toBe(0);
    expect(frames[frames.length - 1]?.lastRow).toBe(state.rows.length - 1);
    frames.forEach((frame, index) => {
      const upper = frames[index - 1];
      const lower = frames[index + 1];
      if (upper) expect(frame.firstRow).toBeLessThanOrEqual(upper.lastRow + 1);
      if (upper && lower) expect(lower.firstRow).toBeGreaterThan(upper.lastRow + 1);
    });
    const ids = new Set(shots.map((next) => next.id));
    expect(keptFrameIds(state).every((id) => ids.has(id))).toBe(true);
    expect(framesInUse(state)).toEqual(keptFrameIds(state));
  });

  it('keeps every copy of an item bought several times in a row', () => {
    const repeated = printed[20];
    if (!repeated) throw new Error('fixture too short');
    const withRepeats = [...printed.slice(0, 20), repeated, repeated, repeated, ...printed.slice(20)];
    const { state } = feed(startScanSession(TODAY), pan(withRepeats, { height: 14, step: 4 }));

    expect(texts(state)).toEqual(rowTexts(withRepeats));
    expect(toCandidate(state).parsed.items).toHaveLength(48);
  });

  it('gives the same result for the same frames', () => {
    const shots = [...pan(printed, { height: 20, step: 6, until: 40 }), shot('x', printed, 50, printed.length)];
    expect(feed(startScanSession(TODAY), shots).state).toEqual(feed(startScanSession(TODAY), shots).state);
  });
});

describe('scan session: continuing past a gap', () => {
  const printed = makeReceipt({ itemCount: 45 }).printed;
  const all = rowTexts(printed);

  it('appends the last skipped frame on request and reports the join to the review', () => {
    const { state: missed } = feed(startScanSession(TODAY), [shot('a', printed, 0, 20), shot('b', printed, 26, 46)]);
    const forced = acceptGap(missed);
    const continued = addFrame(forced, 'c', photograph(printed, { from: 40, to: 60 }));

    expect(forced).toMatchObject({ verdict: 'extended', gapRows: [20], pending: null, misses: 0 });
    expect(texts(continued)).toEqual([...all.slice(0, 20), ...all.slice(26, 60)]);
    expect(keptFrameIds(continued)).toEqual(['a', 'b', 'c']);
    expect(toCandidate(continued).joins).toEqual([
      { upperPart: 1, lowerPart: 2, status: 'no_overlap', overlapRows: 0 },
      { upperPart: 2, lowerPart: 3, status: 'matched', overlapRows: 6 },
    ]);
  });

  it('never joins a later frame across the accepted gap', () => {
    const forced = acceptGap(feed(startScanSession(TODAY), [shot('a', printed, 0, 20), shot('b', printed, 26, 46)]).state);
    const across = addFrame(forced, 'c', photograph(printed, { from: 10, to: 30 }));

    expect(across.verdict).toBe('nothing_new');
    expect(across.rows).toBe(forced.rows);
  });

  it('does nothing when there is no skipped frame', () => {
    const started = addFrame(startScanSession(TODAY), 'a', photograph(printed, { from: 0, to: 20 }));
    expect(acceptGap(started)).toBe(started);
  });
});

describe('scan session: photo limit', () => {
  const printed = makeReceipt({ itemCount: 45 }).printed;

  it('stops at the limit instead of dropping photos, and stays stopped', () => {
    const { state, verdicts } = feed(startScanSession(TODAY, 2), [
      shot('a', printed, 0, 20),
      shot('b', printed, 10, 30),
      shot('c', printed, 25, 45),
    ]);

    expect(verdicts).toEqual(['started', 'extended', 'full']);
    expect(state.hint).toBe('full');
    expect(state.rows).toHaveLength(30);
    expect(keptFrameIds(state)).toEqual(['a', 'b']);
    expect(addFrame(state, 'd', photograph(printed, { from: 25, to: 45 }))).toBe(state);
    expect(acceptGap(state)).toBe(state);
  });

  it('accepts only a sensible limit', () => {
    expect(startScanSession(TODAY, 0).maxParts).toBe(1);
    expect(startScanSession(TODAY, 3.7).maxParts).toBe(3);
    expect(startScanSession(TODAY, Number.NaN).maxParts).toBe(MAX_RECEIPT_PARTS);
  });
});
