import { START_STEADY_MS, isAimed } from '@/domain/receipt/live-capture';
import { FULL_CROP, MIN_CROP_HEIGHT, cropOnPhoto, cropSchema, defaultCameraCrop, moveCropEdge, rowsInCrop } from '@/domain/receipt/photo-crop';
import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import { groupRows } from '@/domain/receipt/rows';
import {
  addFrame,
  cropPhoto,
  keptFrameIds,
  lastLinesRead,
  photoStrip,
  placePhoto,
  removePhoto,
  startScanSession,
  toCandidate,
  type ScanSessionState,
} from '@/domain/receipt/scan-session';
import type { OcrPage } from '@/domain/receipt/types';

import { makeReceipt, photograph, rowTexts } from '../helpers/receipt-fixture';

const TODAY = '2026-12-27';
const receipt = makeReceipt({ itemCount: 45 });
const printed = receipt.printed;
const all = rowTexts(printed);
const last = printed.length;
const page = (from: number, to: number) => photograph(printed, { from, to });
const blank: OcrPage = { width: 1000, height: 1400, lines: [] };

const texts = (state: ScanSessionState) => state.rows.map((row) => row.text);
const atEnd = (state: ScanSessionState, id: string, shot: OcrPage) => placePhoto(state, id, shot, FULL_CROP, { index: state.frames.length });
const byHand = (...shots: readonly (readonly [number, number])[]) =>
  shots.reduce((state, [from, to], index) => atEnd(state, `p${index + 1}`, page(from, to)), startScanSession(TODAY));
const gaps = (state: ScanSessionState) => photoStrip(state).map((photo) => photo.gapAbove);

describe('photos taken by hand', () => {
  it('joins them like the live scan does, and keeps each one', () => {
    const state = byHand([0, 20], [16, 36], [32, last]);
    expect(texts(state)).toEqual(all);
    expect(keptFrameIds(state)).toEqual(['p1', 'p2', 'p3']);
    expect(gaps(state)).toEqual([false, false, false]);
    expect(state.progress).toMatchObject({ headerFound: true, totalFound: true, ready: true });
  });

  it('marks the missing part, and a photo of that part closes it', () => {
    const missing = byHand([0, 18], [30, last]);
    expect(gaps(missing)).toEqual([false, true]);
    expect(toCandidate(missing).joins[0]?.status).toBe('no_overlap');

    const filled = placePhoto(missing, 'middle', page(14, 34), FULL_CROP, { index: 1 });
    expect(texts(filled)).toEqual(all);
    expect(keptFrameIds(filled)).toEqual(['p1', 'middle', 'p2']);
    expect(gaps(filled)).toEqual([false, false, false]);
    expect(toCandidate(filled).joins.every((join) => join.status === 'matched')).toBe(true);
  });

  it('still shows what is missing when the new photo joins only one side', () => {
    const filled = placePhoto(byHand([0, 14], [34, last]), 'middle', page(10, 26), FULL_CROP, { index: 1 });
    expect(gaps(filled)).toEqual([false, false, true]);
    expect(texts(filled)).toEqual([...all.slice(0, 26), ...all.slice(34)]);
  });

  it('adds the top of a receipt that was started too low', () => {
    const low = byHand([15, 35], [31, last]);
    const whole = placePhoto(low, 'top', page(0, 19), FULL_CROP, { index: 0 });
    expect(texts(whole)).toEqual(all);
    expect(gaps(whole)).toEqual([false, false, false]);
  });

  it('keeps a photo that shows nothing new or nothing readable, without changing the text', () => {
    const inside = atEnd(byHand([0, 20]), 'again', page(5, 15));
    expect(texts(inside)).toEqual(all.slice(0, 20));
    expect(toCandidate(inside).joins[0]?.status).toBe('contained');

    const unread = atEnd(byHand([0, 20]), 'dark', blank);
    expect(unread.verdict).toBe('unreadable');
    expect(photoStrip(unread)[1]).toMatchObject({ id: 'dark', rowCount: 0, gapAbove: false });
    const onward = atEnd(unread, 'p3', page(16, 36));
    expect(texts(onward)).toEqual(all.slice(0, 36));
    expect(gaps(onward)).toEqual([false, false, false]);
  });

  it('takes a wider photo instead of the part it covers', () => {
    const wide = placePhoto(byHand([5, 15], [30, last]), 'wide', page(0, 34), FULL_CROP, { index: 1 });
    expect(texts(wide)).toEqual(all);
    expect(gaps(wide)).toEqual([false, false, false]);
  });

  it('refuses a photo over the limit', () => {
    const full = Array.from({ length: MAX_RECEIPT_PARTS }, (_, index) => index).reduce(
      (state, index) => atEnd(state, `p${index}`, page(index * 4, index * 4 + 8)),
      startScanSession(TODAY),
    );
    const over = atEnd(full, 'over', page(48, 56));
    expect(over.verdict).toBe('full');
    expect(keptFrameIds(over)).toHaveLength(MAX_RECEIPT_PARTS);
  });
});

describe('changing one photo', () => {
  const state = byHand([0, 20], [16, 36], [32, last]);

  it('puts a new photo in the place of the old one', () => {
    const next = placePhoto(state, 'new', page(15, 37), FULL_CROP, { replace: 'p2' });
    expect(keptFrameIds(next)).toEqual(['p1', 'new', 'p3']);
    expect(texts(next)).toEqual(all);
  });

  it('keeps the old photo when nothing can be read on the new one', () => {
    const next = placePhoto(state, 'dark', blank, FULL_CROP, { replace: 'p2' });
    expect(next.verdict).toBe('unreadable');
    expect(keptFrameIds(next)).toEqual(['p1', 'p2', 'p3']);
    expect(texts(next)).toEqual(all);
  });

  it('leaves a marked gap when a photo is removed, and starts over when the last one goes', () => {
    const without = removePhoto(state, 'p2');
    expect(gaps(without)).toEqual([false, true]);
    expect(texts(without)).toEqual([...all.slice(0, 20), ...all.slice(32)]);

    const empty = ['p1', 'p3'].reduce(removePhoto, without);
    expect(empty).toMatchObject({ rows: [], frames: [], gapRows: [], hint: 'start_at_top' });
  });

  it('reads only what lies between the edges, and gets it back when they move out again', () => {
    const cropped = cropPhoto(state, 'p3', { top: 0, bottom: 0.5 });
    expect(cropped.rows.length).toBeLessThan(all.length);
    expect(cropped.progress.totalFound).toBe(false);
    expect(texts(cropped)).toEqual(all.slice(0, cropped.rows.length));
    expect(texts(cropPhoto(cropped, 'p3', FULL_CROP))).toEqual(all);
  });

  it('keeps the joins the live scan made through photos it no longer has', () => {
    let live = startScanSession(TODAY);
    for (let from = 0; from + 20 <= last; from += 3) live = addFrame(live, `f${from}`, page(from, from + 20));
    live = addFrame(live, 'end', page(last - 20, last));
    expect(texts(live)).toEqual(all);
    const lastId = keptFrameIds(live).at(-1) ?? '';
    const next = cropPhoto(live, lastId, { top: 0, bottom: 0.9 });
    expect(next.gapRows).toEqual([]);
  });

  it('goes on scanning below after a change', () => {
    const top = addFrame(startScanSession(TODAY), 'a', page(0, 20));
    const changed = placePhoto(top, 'b', page(0, 22), FULL_CROP, { replace: 'a' });
    const onward = addFrame(changed, 'c', page(17, last));
    expect(texts(onward)).toEqual(all);
    expect(keptFrameIds(onward)).toEqual(['b', 'c']);
  });

  it('every row still points at a kept photo', () => {
    const next = placePhoto(state, 'new', page(15, 37), FULL_CROP, { replace: 'p2' });
    const parts = new Set(toCandidate(next).rows.map((row) => row.origin?.part));
    expect(parts).toEqual(new Set([0, 1, 2]));
  });

  it('shows the last printed line read', () => {
    expect(lastLinesRead(byHand([0, 20])).at(-1)).toBe(all[19]);
    expect(lastLinesRead(startScanSession(TODAY))).toEqual([]);
  });
});

describe('the edges', () => {
  it('stay on the photo and apart', () => {
    expect(moveCropEdge(FULL_CROP, 'top', 0.3)).toEqual({ top: 0.3, bottom: 1 });
    expect(moveCropEdge(FULL_CROP, 'top', 2).top).toBeCloseTo(1 - MIN_CROP_HEIGHT);
    expect(moveCropEdge({ top: 0.5, bottom: 0.9 }, 'bottom', 0).bottom).toBeCloseTo(0.5 + MIN_CROP_HEIGHT);
    expect(moveCropEdge({ top: 0.2, bottom: 0.6 }, 'bottom', 0.95, { top: 0.1, bottom: 0.7 }).bottom).toBe(0.7);
    expect(moveCropEdge({ top: 0.2, bottom: 0.6 }, 'top', 0, { top: 0.1, bottom: 0.7 }).top).toBe(0.1);
    expect(moveCropEdge(FULL_CROP, 'bottom', Number.NaN)).toEqual(FULL_CROP);
    for (const to of [-1, 0.33, 0.8, 5]) {
      expect(cropSchema.safeParse(moveCropEdge({ top: 0.1, bottom: 0.9 }, 'top', to)).success).toBe(true);
    }
  });

  it('land on the same place of a photo that holds more than the screen showed', () => {
    const view = { width: 400, height: 800 };
    const crop = { top: 0.25, bottom: 0.75 };
    // Same shape as the screen, then wider (cut at the sides), then taller (cut above and below).
    expect(cropOnPhoto({ crop, view }, { width: 1000, height: 2000 })).toEqual(crop);
    expect(cropOnPhoto({ crop, view }, { width: 1500, height: 2000 })).toEqual(crop);
    expect(cropOnPhoto({ crop, view }, { width: 1000, height: 4000 })).toEqual({ top: 0.375, bottom: 0.625 });
  });

  it('start clear of the buttons, also on a small screen', () => {
    expect(defaultCameraCrop(1000, { top: 160, bottom: 300 })).toEqual({ top: 0.16, bottom: 0.7 });
    const small = defaultCameraCrop(400, { top: 160, bottom: 300 });
    expect(small.bottom - small.top).toBeCloseTo(0.3);
    expect(cropSchema.safeParse(small).success).toBe(true);
  });

  it('keep or leave out a row whole', () => {
    const shot = page(0, 20);
    const rows = groupRows(shot);
    const kept = rowsInCrop(rows, { top: 0.3, bottom: 0.7 }, shot.height);
    expect(kept.length).toBeGreaterThan(2);
    expect(kept.length).toBeLessThan(rows.length);
    expect(kept.every((row) => rows.includes(row))).toBe(true);
  });
});

describe('starting by itself', () => {
  it('needs a full second of stillness after the camera opens', () => {
    const still = { steadySince: 100, movingSince: null };
    expect(isAimed(still, 500, 500 + START_STEADY_MS - 1)).toBe(false);
    expect(isAimed(still, 500, 500 + START_STEADY_MS)).toBe(true);
    expect(isAimed({ steadySince: 900, movingSince: null }, 500, 500 + START_STEADY_MS)).toBe(false);
    expect(isAimed({ steadySince: null, movingSince: 0 }, 0, 10_000)).toBe(false);
  });
});
