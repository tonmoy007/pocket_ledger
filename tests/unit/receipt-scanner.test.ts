import { createReceiptScanner, type ImagePreparer, type OcrProvider } from '@/services/receipt-scanner';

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
