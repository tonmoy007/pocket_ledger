import type { LocalDate } from '@/domain/date/local-date';

import type { ReceiptCandidate } from './build-candidate';
import { parseReceipt } from './parse-receipt';
import { FULL_CROP, rowsInCrop, type Crop } from './photo-crop';
import { MAX_RECEIPT_PARTS } from './receipt-input';
import { reconcileReceipt } from './reconcile';
import { groupRows, withPart } from './rows';
import { cleanerRow, findAlignment, joinRows, mergeSharedRows, misreadLetters, normalizeRowText, rowSimilarity } from './stitch';
import type { OcrPage, ReceiptRow, StitchJoin } from './types';

const MIN_ROW_CHARS = 4;
const MIN_READABLE_ROWS = 2;
const MISSES_BEFORE_GO_BACK = 2;

export type FrameVerdict = 'started' | 'extended' | 'nothing_new' | 'gap' | 'unreadable' | 'full';
export type ScanHint = 'start_at_top' | 'move_down' | 'go_back_up' | 'hold_steady' | 'ready' | 'full';

export interface ScanProgress {
  readonly rowCount: number;
  readonly itemCount: number;
  /** The shop's name was read, so the scan reaches the top of the receipt. */
  readonly headerFound: boolean;
  readonly totalFound: boolean;
  readonly ready: boolean;
}

export interface ScanFrame {
  readonly id: string;
  /** Number given to the frame when it was read; rows carry it as their part until the scan ends. */
  readonly seq: number;
  /** The rows of the scan this photo shows; `lastRow` is before `firstRow` when nothing was read on it. */
  readonly firstRow: number;
  readonly lastRow: number;
  readonly reading: FrameReading;
  /** The user took this photo by hand, so it stays even when the others show the same rows. */
  readonly pinned: boolean;
}

/** Everything read on one photo, so its edges can be moved without reading it again. */
export interface FrameReading {
  readonly rows: readonly ReceiptRow[];
  readonly photoHeight: number;
  readonly crop: Crop;
}

export interface PendingFrame {
  readonly id: string;
  readonly seq: number;
  /** The rows inside the crop. */
  readonly rows: readonly ReceiptRow[];
  readonly reading: FrameReading;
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

const NO_PROGRESS: ScanProgress = { rowCount: 0, itemCount: 0, headerFound: false, totalFound: false, ready: false };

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
    headerFound: parsed.merchant !== null,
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
  // Photos taken by hand stay in their place among the ones the cover needs.
  return frames.filter((frame) => frame.pinned || cover.includes(frame));
}

function grow(
  state: ScanSessionState,
  /** The photo that adds rows at the end, or null when the photos of `state` already hold it. */
  frame: ScanFrame | null,
  rows: readonly ReceiptRow[],
  gapRows: readonly number[],
  verdict: 'started' | 'extended',
): ScanSessionState {
  const frames = coverOf(frame === null ? state.frames : [...state.frames, frame], rows.length);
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

/** A photo that adds no rows can still show a garbled one clearly. Only such rows are replaced. */
function readAgain(state: ScanSessionState, segmentStart: number, frameRows: readonly ReceiptRow[]): ScanSessionState {
  const segment = state.rows.slice(segmentStart);
  const alignment = segment.some((row) => misreadLetters(row.text) > 0) ? findAlignment(segment, frameRows) : null;
  if (!alignment) return state;
  const again = new Map(alignment.steps.map((step) => [step.upper, step.lower]));
  const rows = state.rows.map((row, index) => {
    const twin = again.get(index - segmentStart);
    return twin == null ? row : cleanerRow(row, frameRows[twin]);
  });
  if (rows.every((row, index) => row === state.rows[index])) return state;
  return { ...state, rows, progress: progressOf(rows, state.today) };
}

/** A photo that shows the top of what was read and more above it: the scan was started too low. */
function growUpwards(state: ScanSessionState, placed: Omit<ScanFrame, 'firstRow' | 'lastRow'>, frameRows: readonly ReceiptRow[]): ScanSessionState | null {
  const end = state.gapRows[0] ?? state.rows.length;
  const first = state.rows.slice(0, end);
  const alignment = findAlignment(frameRows, first);
  if (!alignment) return null;
  if (alignment.start === 0) return stay(state);
  const joined = joinRows(frameRows, first, alignment);
  const added = joined.length - first.length;
  if (added <= 0) return stay(state);
  const frame = { ...placed, firstRow: 0, lastRow: Math.max(alignment.start, Math.min(joined.length, frameRows.length) - 1) };
  const lower = state.frames.map((other) => ({ ...other, firstRow: other.firstRow + added, lastRow: other.lastRow + added }));
  const moved = { ...state, frames: [frame, ...lower] };
  const next = grow(moved, null, [...joined, ...state.rows.slice(end)], state.gapRows.map((row) => row + added), 'extended');
  return next.verdict === 'full' ? { ...next, frames: state.frames } : next;
}

function read(page: OcrPage, seq: number, crop: Crop): FrameReading {
  return { rows: groupRows(page, seq), photoHeight: page.height, crop };
}

const rowsOf = (reading: FrameReading) => rowsInCrop(reading.rows, reading.crop, reading.photoHeight);

function isReadable(rows: readonly ReceiptRow[]): boolean {
  return rows.filter((row) => normalizeRowText(row.text).length >= MIN_ROW_CHARS).length >= MIN_READABLE_ROWS;
}

export function addFrame(current: ScanSessionState, frameId: string, page: OcrPage, crop: Crop = FULL_CROP): ScanSessionState {
  if (current.verdict === 'full') return current;

  const seq = current.framesRead;
  const state = { ...current, framesRead: seq + 1 };
  const reading = read(page, seq, crop);
  const frameRows = rowsOf(reading);
  const placed = { id: frameId, seq, reading, pinned: false };
  if (!isReadable(frameRows)) {
    return { ...state, verdict: 'unreadable', hint: state.rows.length === 0 ? 'start_at_top' : 'hold_steady' };
  }

  if (state.rows.length === 0) {
    return grow(state, { ...placed, firstRow: 0, lastRow: frameRows.length - 1 }, frameRows, state.gapRows, 'started');
  }

  const segmentStart = state.gapRows[state.gapRows.length - 1] ?? 0;
  const segment = state.rows.slice(segmentStart);
  const alignment = findAlignment(segment, frameRows);
  if (alignment) {
    const isNew = alignment.lowerOverlap < frameRows.length;
    const rows = isNew ? [...state.rows.slice(0, segmentStart), ...joinRows(segment, frameRows, alignment)] : state.rows;
    if (rows.length <= state.rows.length) return stay(readAgain(state, segmentStart, frameRows));
    const frame = { ...placed, firstRow: segmentStart + alignment.start, lastRow: rows.length - 1 };
    return grow(state, frame, rows, state.gapRows, 'extended');
  }
  const above = growUpwards(state, placed, frameRows);
  if (above) return above;
  if (segmentStart > 0 && findAlignment(state.rows, frameRows)) return stay(state);

  const misses = state.misses + 1;
  return {
    ...state,
    pending: { id: frameId, seq, rows: frameRows, reading },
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
  return grow(state, { id: pending.id, seq: pending.seq, reading: pending.reading, pinned: false, firstRow, lastRow: rows.length - 1 }, rows, [...state.gapRows, firstRow], 'extended');
}

/* ---------- Changing one photo ---------- */

/** A photo on its way back into the scan. `old` is its place before the change, null when it is new or changed. */
interface FrameToPlace extends Pick<ScanFrame, 'id' | 'seq' | 'reading' | 'pinned'> {
  readonly old: { readonly firstRow: number; readonly lastRow: number } | null;
}

const unchanged = (frame: ScanFrame): FrameToPlace => ({ ...frame, old: frame });

/**
 * Joins the photos again, top to bottom, after one was added, replaced, removed or cropped.
 * Photos that were joined before and still follow each other keep that join, because it may have
 * come from a photo that is no longer kept. Every other pair is joined by the rows it shares, and
 * is a gap when it shares none.
 */
function placeAgain(state: ScanSessionState, frames: readonly FrameToPlace[]): ScanSessionState {
  let rows: readonly ReceiptRow[] = [];
  let placed: ScanFrame[] = [];
  const gapRows: number[] = [];
  let segmentStart = 0;
  /** The old place of the photo that now ends the scan. */
  let endOld: FrameToPlace['old'] = null;

  for (const { old, ...frame } of frames) {
    const own = rowsOf(frame.reading);
    const place = (firstRow: number) => {
      placed.push({ ...frame, firstRow, lastRow: firstRow + own.length - 1 });
    };
    if (own.length === 0) {
      place(rows.length);
      continue;
    }
    if (rows.length === 0) {
      rows = own;
      place(0);
      endOld = old;
      continue;
    }

    const segment = rows.slice(segmentStart);
    const alignment = findAlignment(segment, own);
    let overlap: number | null = null;
    if (alignment === null && endOld !== null && old !== null && !state.gapRows.includes(old.firstRow)) {
      const shared = endOld.lastRow - old.firstRow + 1;
      if (shared >= 0 && shared <= segment.length) overlap = shared;
    }

    if (alignment !== null) {
      const isNew = alignment.lowerOverlap < own.length;
      const firstRow = segmentStart + alignment.start;
      if (isNew) {
        rows = [...rows.slice(0, segmentStart), ...joinRows(segment, own, alignment)];
        placed.push({ ...frame, firstRow, lastRow: rows.length - 1 });
        endOld = old;
      } else {
        placed.push({ ...frame, firstRow, lastRow: firstRow + alignment.overlap - 1 });
      }
      continue;
    }

    if (overlap === null) {
      const inside = findAlignment(own, segment);
      if (inside && inside.lowerOverlap === segment.length) {
        // The photo shows all of this part and more, above it as well.
        const from = segmentStart;
        placed = placed.map((other) =>
          other.firstRow < from ? other : { ...other, firstRow: other.firstRow + inside.start, lastRow: other.lastRow + inside.start },
        );
        rows = [...rows.slice(0, from), ...own];
        place(from);
      } else {
        segmentStart = rows.length;
        gapRows.push(segmentStart);
        rows = [...rows, ...own];
        place(segmentStart);
      }
      endOld = old;
      continue;
    }

    const firstRow = rows.length - overlap;
    place(firstRow);
    if (own.length <= overlap) continue;
    rows = [...rows.slice(0, firstRow), ...mergeSharedRows(rows.slice(firstRow), own.slice(0, overlap)), ...own.slice(overlap)];
    endOld = old;
  }

  const progress = progressOf(rows, state.today);
  return {
    ...state,
    rows,
    frames: placed,
    gapRows,
    pending: null,
    misses: 0,
    verdict: null,
    hint: rows.length === 0 ? 'start_at_top' : progress.ready ? 'ready' : 'move_down',
    progress,
  };
}

/** Where a photo taken by hand goes: before the photo at `index`, or in place of photo `replace`. */
export type PhotoPlace = { readonly index: number } | { readonly replace: string };

/**
 * Adds a photo the user took by hand. A photo for the end of the scan is always kept, so a receipt
 * that cannot be read can still be saved with its photo. A photo meant to fill or replace a part
 * must be readable, or the scan stays as it was.
 */
export function placePhoto(current: ScanSessionState, frameId: string, page: OcrPage, crop: Crop, place: PhotoPlace): ScanSessionState {
  const seq = current.framesRead;
  const state = { ...current, framesRead: seq + 1 };
  const reading = read(page, seq, crop);
  const isReadablePhoto = isReadable(rowsOf(reading));
  const replaced = 'replace' in place ? state.frames.findIndex((frame) => frame.id === place.replace) : -1;
  const index = replaced >= 0 ? replaced : 'index' in place ? Math.min(Math.max(0, place.index), state.frames.length) : state.frames.length;

  if (!isReadablePhoto && (replaced >= 0 || index < state.frames.length)) return { ...state, verdict: 'unreadable' };
  if (replaced < 0 && state.frames.length >= state.maxParts) return { ...state, pending: null, misses: 0, verdict: 'full', hint: 'full' };

  const frames = state.frames.map(unchanged);
  frames.splice(index, replaced >= 0 ? 1 : 0, { id: frameId, seq, reading, pinned: true, old: null });
  const next = placeAgain(state, frames);
  return { ...next, verdict: !isReadablePhoto ? 'unreadable' : state.rows.length === 0 ? 'started' : 'extended' };
}

export function removePhoto(state: ScanSessionState, frameId: string): ScanSessionState {
  if (!state.frames.some((frame) => frame.id === frameId)) return state;
  return placeAgain(state, state.frames.filter((frame) => frame.id !== frameId).map(unchanged));
}

/** Moves the top and bottom edges of one photo. Rows outside them leave the scan; they come back when the edges do. */
export function cropPhoto(state: ScanSessionState, frameId: string, crop: Crop): ScanSessionState {
  if (!state.frames.some((frame) => frame.id === frameId)) return state;
  return placeAgain(
    state,
    state.frames.map((frame) => (frame.id === frameId ? { ...frame, reading: { ...frame.reading, crop }, old: null } : unchanged(frame))),
  );
}

/* ---------- What the camera screen shows ---------- */

export interface StripPhoto {
  readonly id: string;
  readonly crop: Crop;
  /** Rows are missing between this photo and the one above it. */
  readonly gapAbove: boolean;
  /** How many printed rows were read inside its edges. */
  readonly rowCount: number;
}

/** The kept photos, top to bottom, with the places where a part of the receipt is missing. */
export function photoStrip(state: ScanSessionState): StripPhoto[] {
  return state.frames.map((frame) => {
    const rowCount = frame.lastRow - frame.firstRow + 1;
    return { id: frame.id, crop: frame.reading.crop, gapAbove: rowCount > 0 && state.gapRows.includes(frame.firstRow), rowCount };
  });
}

const LAST_ROWS_SHOWN = 2;

/** The last printed lines read, so the user sees where to go on. */
export function lastLinesRead(state: ScanSessionState): string[] {
  return state.rows
    .map((row) => row.text)
    .filter((text) => normalizeRowText(text).length >= MIN_ROW_CHARS)
    .slice(-LAST_ROWS_SHOWN);
}

export function keptFrameIds(state: ScanSessionState): string[] {
  return state.frames.map((frame) => frame.id);
}

export function framesInUse(state: ScanSessionState): string[] {
  const kept = keptFrameIds(state);
  return state.pending === null ? kept : [...kept, state.pending.id];
}

/** Rows searched on each side of the expected one: a printed row read as two moves the rest along. */
const ROW_SLIP = 2;
/** Below this likeness two readings are not taken for the same printed row, unless both end in the same amount. */
const MIN_ROW_LIKENESS = 0.5;

function endsInSameAmount(a: string, b: string): boolean {
  const amount = /\d\.\d{2}$/;
  return amount.test(a) && amount.test(b) && a.split(' ').at(-1) === b.split(' ').at(-1);
}

/**
 * The same printed row as read on a kept photo that shows it, for a row that came from a photo that
 * was not kept. Without it the review could not show the user the print behind that row. A row
 * that resembles nothing there gets no place: no picture is better than that of another line.
 */
function onKeptPhoto(state: ScanSessionState, row: ReceiptRow, index: number): ReceiptRow {
  let best: { readonly row: ReceiptRow; readonly part: number; readonly likeness: number } | null = null;
  state.frames.forEach((frame, part) => {
    if (index < frame.firstRow || index > frame.lastRow) return;
    const own = rowsOf(frame.reading);
    const at = index - frame.firstRow;
    for (let from = Math.max(0, at - ROW_SLIP); from <= Math.min(own.length - 1, at + ROW_SLIP); from++) {
      const candidate = own[from];
      if (!candidate?.origin) continue;
      const similarity = rowSimilarity(row.text, candidate.text);
      if (similarity < MIN_ROW_LIKENESS && !endsInSameAmount(row.text, candidate.text)) continue;
      // The row in the expected place wins unless a neighbour is clearly the better match.
      const likeness = similarity + (from === at ? 0.2 : 0);
      if (best === null || likeness > best.likeness) best = { row: candidate, part, likeness };
    }
  });
  const found = best as { readonly row: ReceiptRow; readonly part: number } | null;
  if (found === null) return { cells: row.cells, text: row.text };
  const text = cleanerRow(row, found.row);
  const origin = found.row.origin;
  return { cells: text.cells, text: text.text, ...(origin ? { origin: { ...origin, part: found.part } } : {}) };
}

export function toCandidate(state: ScanSessionState): ReceiptCandidate {
  const joins: StitchJoin[] = [];
  state.frames.forEach((frame, index) => {
    const upper = state.frames[index - 1];
    if (!upper) return;
    const apart = state.gapRows.includes(frame.firstRow) || frame.lastRow < frame.firstRow;
    joins.push({
      upperPart: index,
      lowerPart: index + 1,
      status: apart ? 'no_overlap' : frame.lastRow <= upper.lastRow ? 'contained' : 'matched',
      overlapRows: apart ? 0 : Math.max(0, upper.lastRow - frame.firstRow + 1),
    });
  });
  // Rows carry the number of the frame they were read from; turn it into the kept photo's
  // position. A row read from a frame that was not kept is looked up on one that was.
  const position = new Map(state.frames.map((frame, index) => [frame.seq, index]));
  const rows = state.rows.map((row, index) => {
    if (!row.origin) return row;
    const part = position.get(row.origin.part);
    if (part === undefined) return onKeptPhoto(state, row, index);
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
