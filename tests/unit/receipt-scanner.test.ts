import type { OcrPage } from '@/domain/receipt/types';
import { createReceiptScanner, type ImagePreparer, type OcrProvider, type TemporaryFiles } from '@/services/receipt-scanner';

import { makeReceipt, photograph } from '../helpers/receipt-fixture';

const clock = () => new Date(2026, 11, 8, 12, 0, 0);
const preparer: ImagePreparer = { prepare: async (uri) => ({ uri: `${uri}.prepared`, width: 1600, height: 2000 }) };

describe('receipt scanner', () => {
  const receipt = makeReceipt({ itemCount: 30 });
  const pages = [
    photograph(receipt.printed, { from: 0, to: 24 }),
    photograph(receipt.printed, { from: 21 }),
  ];

  function ocr(overrides: Partial<OcrProvider> = {}): OcrProvider & { calls: string[] } {
    const calls: string[] = [];
    return {
      id: 'fake',
      available: true,
      calls,
      recognize: async (image) => {
        calls.push(image.uri);
        const page = pages[calls.length - 1];
        if (!page) throw new Error('no such page');
        return page;
      },
      ...overrides,
    };
  }

  it('prepares every photo, reads them in order and builds one candidate', async () => {
    const provider = ocr();
    const outcome = await createReceiptScanner({ ocr: provider, preparer, clock }).scan(['a.jpg', 'b.jpg']);

    expect(provider.calls).toEqual(['a.jpg.prepared', 'b.jpg.prepared']);
    expect(outcome.failure).toBe('none');
    expect(outcome.images.map((image) => image.uri)).toEqual(['a.jpg.prepared', 'b.jpg.prepared']);
    expect(outcome.candidate.partCount).toBe(2);
    expect(outcome.candidate.joins[0]?.status).toBe('matched');
    expect(outcome.candidate.parsed.items).toHaveLength(30);
    expect(outcome.candidate.parsed.totalMinor).toBe(receipt.totalMinor);
  });

  it('puts gallery photos in top-to-bottom order when asked to', async () => {
    const reversed = [...pages].reverse();
    let call = 0;
    const provider = ocr({ recognize: async () => reversed[call++] ?? { width: 1, height: 1, lines: [] } });
    const scanner = createReceiptScanner({ ocr: provider, preparer, clock });

    const reordered = await scanner.scan(['bottom.jpg', 'top.jpg'], { reorder: true });
    expect(reordered.images.map((image) => image.uri)).toEqual(['top.jpg.prepared', 'bottom.jpg.prepared']);
    expect(reordered.candidate.joins[0]?.status).toBe('matched');
    expect(reordered.candidate.parsed.items).toHaveLength(30);

    call = 0;
    const asGiven = await scanner.scan(['bottom.jpg', 'top.jpg']);
    expect(asGiven.images.map((image) => image.uri)).toEqual(['bottom.jpg.prepared', 'top.jpg.prepared']);
    expect(asGiven.candidate.joins[0]?.status).toBe('no_overlap');
  });

  it('reports photos with no text instead of inventing a receipt', async () => {
    const provider = ocr({ recognize: async () => ({ width: 1600, height: 2000, lines: [] }) });
    const outcome = await createReceiptScanner({ ocr: provider, preparer, clock }).scan(['a.jpg']);
    expect(outcome.failure).toBe('no_text');
    expect(outcome.candidate.parsed).toMatchObject({ merchant: null, items: [], totalMinor: null });
    expect(outcome.images).toHaveLength(1);
  });

  it('does not call an engine that is unavailable, and keeps the photos', async () => {
    const recognize = jest.fn();
    const outcome = await createReceiptScanner({ ocr: ocr({ available: false, recognize }), preparer, clock }).scan(['a.jpg']);
    expect(outcome.failure).toBe('unavailable');
    expect(recognize).not.toHaveBeenCalled();
    expect(outcome.images).toHaveLength(1);
  });

  it('turns an engine failure into an outcome, not an exception', async () => {
    const provider = ocr({ recognize: () => Promise.reject(new Error('native crash')) });
    const outcome = await createReceiptScanner({ ocr: provider, preparer, clock }).scan(['a.jpg', 'b.jpg']);
    expect(outcome.failure).toBe('error');
    expect(outcome.candidate.rows).toEqual([]);
    expect(outcome.images).toHaveLength(2);
  });

  it('turns a photo that cannot be prepared into an outcome', async () => {
    const failing: ImagePreparer = { prepare: () => Promise.reject(new Error('decode failed')) };
    const outcome = await createReceiptScanner({ ocr: ocr(), preparer: failing, clock }).scan(['a.jpg']);
    expect(outcome.failure).toBe('error');
    expect(outcome.images).toEqual([]);
  });
});

describe('live receipt scan', () => {
  const receipt = makeReceipt({ itemCount: 30 });
  const printed = receipt.printed;
  const panPages: OcrPage[] = [];
  for (let from = 0; ; from += 6) {
    const to = Math.min(printed.length, from + 20);
    panPages.push(photograph(printed, { from, to }));
    if (to === printed.length) break;
  }

  interface Harness {
    readonly provider: OcrProvider & { readonly calls: string[] };
    readonly stats: { maxInFlight: number };
    readonly files: TemporaryFiles & { readonly discarded: string[] };
  }

  function harness(pages: Readonly<Record<string, OcrPage>>): Harness {
    const calls: string[] = [];
    const stats = { maxInFlight: 0 };
    let inFlight = 0;
    const provider: OcrProvider & { readonly calls: string[] } = {
      id: 'fake',
      available: true,
      calls,
      recognize: async (image) => {
        calls.push(image.uri);
        inFlight += 1;
        stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        const page = pages[image.uri.replace(/\.prepared$/, '')];
        if (!page) throw new Error('no such page');
        return page;
      },
    };
    const discarded: string[] = [];
    const files = {
      discarded,
      discard: async (uris: readonly string[]) => {
        discarded.push(...uris);
      },
    };
    return { provider, stats, files };
  }

  const byName = (pages: readonly OcrPage[]): Record<string, OcrPage> =>
    Object.fromEntries(pages.map((page, index) => [`p${index + 1}.jpg`, page]));
  const names = (count: number) => Array.from({ length: count }, (_, index) => `p${index + 1}.jpg`);

  it('reads a pan one photo at a time and keeps only the photos that cover the receipt', async () => {
    const { provider, stats, files } = harness(byName(panPages));
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);

    const steps = await Promise.all(names(panPages.length).map((name) => live.add(name)));
    const outcome = await live.finish();

    expect(stats.maxInFlight).toBe(1);
    expect(provider.calls).toEqual(names(panPages.length).map((name) => `${name}.prepared`));
    expect(steps.map((next) => next.failure)).toEqual(panPages.map(() => 'none'));
    expect(steps.map((next) => next.session.verdict)).toEqual(['started', ...panPages.slice(1).map(() => 'extended')]);
    expect(outcome.failure).toBe('none');
    expect(outcome.candidate.parsed.items).toHaveLength(30);
    expect(outcome.candidate.parsed.totalMinor).toBe(receipt.totalMinor);
    expect(outcome.candidate.partCount).toBe(outcome.images.length);
    expect(outcome.images.length).toBeLessThan(panPages.length);

    const kept = outcome.images.map((image) => image.uri);
    const everything = names(panPages.length).flatMap((name) => [name, `${name}.prepared`]);
    expect(kept.some((uri) => files.discarded.includes(uri))).toBe(false);
    expect([...files.discarded, ...kept].sort()).toEqual(everything.sort());
  });

  it('keeps a frame that did not join until the next one, and can append it on request', async () => {
    const pages = { 'top.jpg': photograph(printed, { from: 0, to: 20 }), 'low.jpg': photograph(printed, { from: 26 }) };
    const { provider, files } = harness(pages);
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);

    await live.add('top.jpg');
    const missed = await live.add('low.jpg');
    expect(missed.session).toMatchObject({ verdict: 'gap', hint: 'hold_steady' });
    expect(files.discarded).not.toContain('low.jpg.prepared');

    const joined = await live.continuePastGap();
    expect(joined.verdict).toBe('extended');
    const outcome = await live.finish();
    expect(outcome.images.map((image) => image.uri)).toEqual(['top.jpg.prepared', 'low.jpg.prepared']);
    expect(outcome.candidate.joins).toEqual([{ upperPart: 1, lowerPart: 2, status: 'no_overlap', overlapRows: 0 }]);
  });

  it('drops a frame that did not join once a later one does', async () => {
    const pages = {
      'a.jpg': photograph(printed, { from: 0, to: 20 }),
      'b.jpg': photograph(printed, { from: 30, to: 50 }),
      'c.jpg': photograph(printed, { from: 15, to: 35 }),
    };
    const { provider, files } = harness(pages);
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);

    for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) await live.add(name);
    expect(files.discarded).toContain('b.jpg.prepared');
    expect(live.session.pending).toBeNull();
  });

  it('puts photos taken by hand where they belong and deletes the ones they replace', async () => {
    const pages = {
      'top.jpg': photograph(printed, { from: 0, to: 16 }),
      'end.jpg': photograph(printed, { from: 28 }),
      'middle.jpg': photograph(printed, { from: 12, to: 32 }),
      'top2.jpg': photograph(printed, { from: 0, to: 17 }),
    };
    const { provider, files } = harness(pages);
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);

    await live.place('top.jpg', { index: 0 });
    expect((await live.place('end.jpg', { index: 1 })).session.gapRows).toHaveLength(1);
    expect((await live.place('middle.jpg', { index: 1 })).session.gapRows).toEqual([]);
    await live.place('top2.jpg', { replace: 'top.jpg.prepared' });
    expect(files.discarded).toContain('top.jpg.prepared');
    expect(live.photo('top.jpg.prepared')).toBeNull();
    expect(live.photo('middle.jpg.prepared')).toMatchObject({ uri: 'middle.jpg.prepared' });

    const cut = await live.crop('end.jpg.prepared', { top: 0, bottom: 0.5 });
    expect(cut.progress.totalFound).toBe(false);
    await live.crop('end.jpg.prepared', { top: 0, bottom: 1 });

    const outcome = await live.finish();
    expect(outcome.images.map((image) => image.uri)).toEqual(['top2.jpg.prepared', 'middle.jpg.prepared', 'end.jpg.prepared']);
    expect(outcome.candidate.parsed.items).toHaveLength(30);
    expect(outcome.candidate.parsed.totalMinor).toBe(receipt.totalMinor);
  });

  it('starts over with no photos left behind', async () => {
    const { provider, files } = harness(byName(panPages));
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);
    await live.add('p1.jpg');
    await live.remove('p1.jpg.prepared');
    expect(files.discarded).toContain('p1.jpg.prepared');

    await live.add('p2.jpg');
    const fresh = await live.restart();
    expect(fresh).toMatchObject({ rows: [], frames: [], hint: 'start_at_top' });
    expect(files.discarded).toContain('p2.jpg.prepared');
    expect((await live.add('p1.jpg')).session.verdict).toBe('started');
  });

  it('reads only the text inside the camera frame', async () => {
    const { provider, files } = harness(byName(panPages));
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);
    const all = (await live.add('p1.jpg')).session.rows.length;
    await live.restart();
    const framed = await live.add('p1.jpg', { crop: { top: 0.2, bottom: 0.6 }, view: { width: 400, height: 800 } });
    expect(framed.session.rows.length).toBeGreaterThan(0);
    expect(framed.session.rows.length).toBeLessThan(all);
  });

  it('keeps photos taken by hand where text cannot be read, for a receipt typed in', async () => {
    const { files } = harness({});
    const recognize = jest.fn();
    const live = createReceiptScanner({ ocr: { id: 'none', available: false, recognize }, preparer, clock }).startLive(files);
    expect((await live.place('a.jpg', { index: 0 })).failure).toBe('unavailable');
    const outcome = await live.finish();
    expect(outcome.failure).toBe('unavailable');
    expect(outcome.images.map((image) => image.uri)).toEqual(['a.jpg.prepared']);
    expect(recognize).not.toHaveBeenCalled();
  });

  it('skips a photo that cannot be prepared or read, and keeps going', async () => {
    const pages = { 'a.jpg': photograph(printed, { from: 0, to: 20 }), 'c.jpg': photograph(printed, { from: 15, to: 35 }) };
    const { provider, files } = harness(pages);
    const flaky: ImagePreparer = {
      prepare: async (uri) => {
        if (uri === 'bad.jpg') throw new Error('decode failed');
        return preparer.prepare(uri);
      },
    };
    const live = createReceiptScanner({ ocr: provider, preparer: flaky, clock }).startLive(files);

    await live.add('a.jpg');
    const bad = await live.add('bad.jpg');
    const unreadable = await live.add('missing.jpg');
    const good = await live.add('c.jpg');

    expect(bad.failure).toBe('error');
    expect(unreadable.failure).toBe('error');
    expect(files.discarded).toEqual(expect.arrayContaining(['bad.jpg', 'missing.jpg', 'missing.jpg.prepared']));
    expect(good).toMatchObject({ failure: 'none', session: { verdict: 'extended' } });
  });

  it('survives temporary files that cannot be deleted', async () => {
    const { provider } = harness(byName(panPages));
    const files: TemporaryFiles = { discard: () => Promise.reject(new Error('disk')) };
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);

    await expect(live.add('p1.jpg')).resolves.toMatchObject({ failure: 'none' });
    await expect(live.add('p2.jpg')).resolves.toMatchObject({ failure: 'none' });
    await expect(live.finish()).resolves.toMatchObject({ failure: 'none' });
  });

  it('does not call an engine that is unavailable, and keeps no photos', async () => {
    const recognize = jest.fn();
    const { files } = harness({});
    const live = createReceiptScanner({ ocr: { id: 'none', available: false, recognize }, preparer, clock }).startLive(files);

    const step = await live.add('a.jpg');
    const outcome = await live.finish();
    expect(step.failure).toBe('unavailable');
    expect(recognize).not.toHaveBeenCalled();
    expect(files.discarded).toEqual(['a.jpg']);
    expect(outcome).toMatchObject({ failure: 'unavailable', images: [] });
  });

  it('reports no text when finished before anything was read', async () => {
    const { provider, files } = harness({});
    const outcome = await createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files).finish();
    expect(outcome).toMatchObject({ failure: 'no_text', images: [] });
    expect(outcome.candidate.rows).toEqual([]);
  });

  it('hands the photos over once: finishing again gives the same outcome, later photos are discarded', async () => {
    const { provider, files } = harness(byName(panPages));
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);
    await live.add('p1.jpg');

    const first = await live.finish();
    const late = await live.add('p2.jpg');
    await live.abandon();

    expect(await live.finish()).toBe(first);
    expect(late.failure).toBe('closed');
    expect(files.discarded).toEqual(['p1.jpg', 'p2.jpg']);
    expect(first.images.map((image) => image.uri)).toEqual(['p1.jpg.prepared']);
  });

  it('removes every temporary photo when abandoned', async () => {
    const pages = { 'a.jpg': photograph(printed, { from: 0, to: 20 }), 'b.jpg': photograph(printed, { from: 30, to: 50 }) };
    const { provider, files } = harness(pages);
    const live = createReceiptScanner({ ocr: provider, preparer, clock }).startLive(files);

    await live.add('a.jpg');
    await live.add('b.jpg');
    await live.abandon();

    expect(files.discarded.sort()).toEqual(['a.jpg', 'a.jpg.prepared', 'b.jpg', 'b.jpg.prepared']);
    await expect(live.continuePastGap()).resolves.toMatchObject({ verdict: 'gap' });
  });
});
