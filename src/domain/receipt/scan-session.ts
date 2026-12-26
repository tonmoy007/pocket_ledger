import type { LocalDate } from '@/domain/date/local-date';

import type { ReceiptCandidate } from './build-candidate';
import { parseReceipt } from './parse-receipt';
import { MAX_RECEIPT_PARTS } from './receipt-input';
import { reconcileReceipt } from './reconcile';
import { groupRows, withPart } from './rows';
import { MAX_OVERLAP_ROWS, normalizeRowText, stitchRows } from './stitch';
import type { OcrPage, ReceiptRow, StitchJoin, StitchJoinStatus } from './types';

const MIN_ROW_CHARS = 4;
const MIN_READABLE_ROWS = 2;
const MISSES_BEFORE_GO_BACK = 2;
const SEARCH_STEP = Math.max(1, Math.floor(MAX_OVERLAP_ROWS / 2));

export type FrameVerdict = 'started' | 'extended' | 'nothing_new' | 'gap' | 'unreadable' | 'full';
export type ScanHint = 'start_at_top' | 'move_down' | 'go_back_up' | 'hold_steady' | 'ready' | 'full';

export interface ScanProgress {
  readonly rowCount: number;
  readonly itemCount: number;
  readonly totalFound: boolean;
  readonly ready: boolean;
}

export interface ScanFrame {
  readonly id: string;
  /** Number given to the frame when it was read; rows carry it as their part until the scan ends. */
  readonly seq: number;
  readonly firstRow: number;
  readonly lastRow: number;
}

export interface PendingFrame {
  readonly id: string;
  readonly seq: number;
  readonly rows: readonly ReceiptRow[];
}

export interface ScanSessionState {
  readonly today: LocalDate;
  readonly maxParts: number;
  readonly rows: readonly ReceiptRow[];
  readonly frames: readonly ScanFrame[];
  readonly gapRows: readonly number[];
  readonly pending: PendingFrame | null;
  /** Frames read so far, readable or not. */
  readonly framesRead: number;
  readonly misses: number;
  readonly verdict: FrameVerdict | null;
  readonly hint: ScanHint;
  readonly progress: ScanProgress;
}

const NO_PROGRESS: ScanProgress = { rowCount: 0, itemCount: 0, totalFound: false, ready: false };

export function startScanSession(today: LocalDate, maxParts: number = MAX_RECEIPT_PARTS): ScanSessionState {
  return {
    today,
    maxParts: Number.isFinite(maxParts) ? Math.max(1, Math.floor(maxParts)) : MAX_RECEIPT_PARTS,
    rows: [],
    frames: [],
    gapRows: [],
    pending: null,
    framesRead: 0,
    misses: 0,
    verdict: null,
    hint: 'start_at_top',
    progress: NO_PROGRESS,
  };
}

function isJoined(status: StitchJoinStatus | undefined): boolean {
  return status === 'matched' || status === 'contained';
}

function overlapsScannedRows(rows: readonly ReceiptRow[], frame: readonly ReceiptRow[]): boolean {
  if (isJoined(stitchRows([frame, rows]).joins[0]?.status)) return true;
  const ends: number[] = [];
  for (let end = SEARCH_STEP; end < rows.length; end += SEARCH_STEP) ends.push(end);
  ends.push(rows.length);
  return ends.some((end) => isJoined(stitchRows([rows.slice(0, end), frame]).joins[0]?.status));
}

function progressOf(rows: readonly ReceiptRow[], today: LocalDate): ScanProgress {
  const parsed = parseReceipt(rows, { today });
  const check = reconcileReceipt({
    itemTotalsMinor: parsed.items.map((item) => item.totalMinor),
    subtotalMinor: parsed.subtotalMinor,
    taxMinor: parsed.taxMinor,
    discountMinor: parsed.discountMinor,
    roundingMinor: parsed.roundingMinor,
    totalMinor: parsed.totalMinor,
  });
  return {
    rowCount: rows.length,
    itemCount: parsed.items.length,
    totalFound: parsed.totalMinor !== null,
    // A card slip has no items to add up: its shop and amount are all there is to read.
    ready:
      parsed.kind === 'card_slip'
        ? parsed.totalMinor !== null && parsed.merchant !== null
        : parsed.items.length > 0 && check.status === 'matched',
  };
}

function coverOf(frames: readonly ScanFrame[], rowCount: number): ScanFrame[] {
  const cover: ScanFrame[] = [];
  let covered = -1;
  while (covered < rowCount - 1) {
    let best: ScanFrame | null = null;
    for (const frame of frames) {
      if (frame.firstRow > covered + 1 || frame.lastRow <= covered) continue;
      if (best === null || frame.lastRow > best.lastRow) best = frame;
    }
    if (best === null) break;
    cover.push(best);
    covered = best.lastRow;
  }
  return cover;
}

function grow(
  state: ScanSessionState,
  frame: ScanFrame,
  rows: readonly ReceiptRow[],
  gapRows: readonly number[],
  verdict: 'started' | 'extended',
): ScanSessionState {
  const frames = coverOf([...state.frames, frame], rows.length);
  if (frames.length > state.maxParts) {
    return { ...state, pending: null, misses: 0, verdict: 'full', hint: 'full' };
  }
  const progress = progressOf(rows, state.today);
  return {
    ...state,
    rows,
    frames,
    gapRows,
    pending: null,
    misses: 0,
    verdict,
    hint: progress.ready ? 'ready' : 'move_down',
    progress,
  };
}

function stay(state: ScanSessionState): ScanSessionState {
  return { ...state, pending: null, misses: 0, verdict: 'nothing_new', hint: state.progress.ready ? 'ready' : 'move_down' };
}

export function addFrame(current: ScanSessionState, frameId: string, page: OcrPage): ScanSessionState {
  if (current.verdict === 'full') return current;

  const seq = current.framesRead;
  const state = { ...current, framesRead: seq + 1 };
  const frameRows = groupRows(page, seq);
  const readable = frameRows.filter((row) => normalizeRowText(row.text).length >= MIN_ROW_CHARS).length;
  if (readable < MIN_READABLE_ROWS) {
    return { ...state, verdict: 'unreadable', hint: state.rows.length === 0 ? 'start_at_top' : 'hold_steady' };
  }

  if (state.rows.length === 0) {
    return grow(state, { id: frameId, seq, firstRow: 0, lastRow: frameRows.length - 1 }, frameRows, state.gapRows, 'started');
  }

  const segmentStart = state.gapRows[state.gapRows.length - 1] ?? 0;
  const stitched = stitchRows([state.rows.slice(segmentStart), frameRows]);
  const status = stitched.joins[0]?.status;
  if (status === 'matched') {
    const rows = [...state.rows.slice(0, segmentStart), ...stitched.rows];
    if (rows.length <= state.rows.length) return stay(state);
    const frame = { id: frameId, seq, firstRow: rows.length - frameRows.length, lastRow: rows.length - 1 };
    return grow(state, frame, rows, state.gapRows, 'extended');
  }
  if (status === 'contained' || overlapsScannedRows(state.rows, frameRows)) return stay(state);

  const misses = state.misses + 1;
  return {
    ...state,
    pending: { id: frameId, seq, rows: frameRows },
    misses,
    verdict: 'gap',
    hint: misses >= MISSES_BEFORE_GO_BACK ? 'go_back_up' : 'hold_steady',
  };
}

export function acceptGap(state: ScanSessionState): ScanSessionState {
  const pending = state.pending;
  if (pending === null || state.verdict === 'full') return state;
  const firstRow = state.rows.length;
  const rows = [...state.rows, ...pending.rows];
  return grow(state, { id: pending.id, seq: pending.seq, firstRow, lastRow: rows.length - 1 }, rows, [...state.gapRows, firstRow], 'extended');
}

export function keptFrameIds(state: ScanSessionState): string[] {
  return state.frames.map((frame) => frame.id);
}

export function framesInUse(state: ScanSessionState): string[] {
  const kept = keptFrameIds(state);
  return state.pending === null ? kept : [...kept, state.pending.id];
}

export function toCandidate(state: ScanSessionState): ReceiptCandidate {
  const joins: StitchJoin[] = [];
  state.frames.forEach((frame, index) => {
    const upper = state.frames[index - 1];
    if (!upper) return;
    const forced = state.gapRows.includes(frame.firstRow);
    joins.push({
      upperPart: index,
      lowerPart: index + 1,
      status: forced ? 'no_overlap' : 'matched',
      overlapRows: forced ? 0 : Math.max(0, upper.lastRow - frame.firstRow + 1),
    });
  });
  // Rows carry the number of the frame they were read from; turn it into the kept photo's
  // position. A row read from a frame that was not kept loses its place on a photo.
  const position = new Map(state.frames.map((frame, index) => [frame.seq, index]));
  const rows = state.rows.map((row) => {
    if (!row.origin) return row;
    const part = position.get(row.origin.part);
    if (part === undefined) return { cells: row.cells, text: row.text };
    return withPart([row], part)[0] ?? row;
  });
  return {
    partCount: state.frames.length,
    partOrder: state.frames.map((_, index) => index),
    rows,
    joins,
    parsed: parseReceipt(rows, { today: state.today }),
    rawText: rows.map((row) => row.text).join('\n'),
  };
}
