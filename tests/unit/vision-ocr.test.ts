import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { toOcrPage } from '@/ai/receipt/vision-page';
import { buildReceiptCandidate } from '@/domain/receipt/build-candidate';
import { pageAngle } from '@/domain/receipt/page-angle';
import { reconcileReceipt } from '@/domain/receipt/reconcile';
import { groupRows } from '@/domain/receipt/rows';
import type { OcrLine } from '@/domain/receipt/types';
import type { OcrProvider } from '@/services/receipt-scanner';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn(() => null) }));
jest.mock('@react-native-ml-kit/text-recognition', () => ({ __esModule: true, default: {}, TextRecognitionScript: {} }));

const root = join(__dirname, '../..');
const line = (text: string, left: number, top: number, width: number, height = 30, angleDeg = 0) => ({ text, left, top, width, height, angleDeg });
const page = (...lines: readonly unknown[]) => ({ width: 1200, height: 1600, lines });

/** Turns an upright layout clockwise around the corner, the way a tilted photo shows it. */
function tilted(lines: readonly OcrLine[], degrees: number, reported: (width: number) => number): OcrLine[] {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return lines.map((item) => {
    const x = item.left + item.width / 2;
    const y = item.top + item.height / 2;
    const width = item.width * cos + item.height * Math.abs(sin);
    const height = item.width * Math.abs(sin) + item.height * cos;
    return { text: item.text, left: x * cos - y * sin - width / 2, top: x * sin + y * cos - height / 2, width, height, angleDeg: reported(item.width) };
  });
}

const receipt: OcrLine[] = Array.from({ length: 20 }, (_, index) => [
  line(`Item number ${index}`, 60, 100 + index * 46, 330),
  line('1', 520, 100 + index * 46, 14),
  line('212.50', 700, 100 + index * 46, 110),
  line('212.50', 980, 100 + index * 46, 110),
]).flat();

describe('pageAngle', () => {
  it.each([-12, -4, -1.3, 0, 0.6, 2.2, 5, 12])('finds a tilt of %p° although prices are reported as 0°', (degrees) => {
    // Wide texts are up to a degree off, as Vision reports them.
    const lines = tilted(receipt, degrees, (width) => (width > 200 ? degrees + 1 : 0));
    expect(Math.abs(pageAngle(lines) - degrees)).toBeLessThan(0.3);
    const rows = groupRows({ width: 1200, height: 1600, lines: lines.map((item) => ({ ...item, angleDeg: pageAngle(lines) })) });
    expect(rows.map((row) => row.cells.length)).toEqual(Array.from({ length: 20 }, () => 4));
  });

  it('ignores angles that cannot be the tilt of a receipt', () => {
    expect(pageAngle([line('TOTAL AMOUNT DUE', 0, 0, 400, 30, 90)])).toBe(0);
  });

  it('is 0 for a photo without text', () => {
    expect(pageAngle([])).toBe(0);
  });
});

describe('toOcrPage', () => {
  const texts = (...input: readonly string[]) => toOcrPage(page(...input.map((text, index) => line(text, 0, index * 50, 100)))).lines.map((item) => item.text);

  it('reads the Cyrillic letter Ze as the 3 it stands for, in numbers only', () => {
    expect(texts('З', 'Coriander Bunch З', '1З5.00', 'З0.З0')).toEqual(['3', 'Coriander Bunch 3', '135.00', '30.30']);
    expect(texts('Зима', 'Vitamin B3')).toEqual(['Зима', 'Vitamin B3']);
  });

  it.each([null, {}, page({ text: 'Soap' }), page(line('Soap', Number.NaN, 0, 10))])('refuses a result of another shape: %p', (result) => {
    expect(() => toOcrPage(result)).toThrow();
  });
});

/**
 * What Apple Vision (revision 3, macOS 27) returned for the three photos of the synthetic receipt,
 * made with `scripts/vision-ocr.sh`.
 */
describe('Apple Vision output for a generated 42-item receipt in three photos', () => {
  const pages: readonly unknown[] = JSON.parse(readFileSync(join(root, 'tests/fixtures/ocr/vision-green-basket-3-photos.json'), 'utf8'));
  const expected: { item_totals: string[] } = JSON.parse(readFileSync(join(root, 'tests/fixtures/receipts/expected.json'), 'utf8'));
  const candidate = buildReceiptCandidate(pages.map(toOcrPage), '2026-12-08');
  const { parsed } = candidate;

  it('joins the photos', () => {
    expect(candidate.joins.map((join) => join.status)).toEqual(['matched', 'matched']);
  });

  it('reads the header and the amount of every item', () => {
    expect(parsed.merchant).toBe('GREEN BASKET SUPER SHOP');
    expect(parsed.receiptDate).toBe('2026-12-06');
    expect(parsed.items.map((item) => item.totalMinor)).toEqual(expected.item_totals.map((total) => Number(total.replace(/[,.]/g, ''))));
    expect(parsed.unreadRows).toEqual([]);
    expect(parsed.items.filter((item) => item.needsReview)).toEqual([]);
  });

  it('leaves a quantity it did not see empty instead of guessing it', () => {
    expect(parsed.items.find((item) => item.name === 'Sea Salt 500g')).toMatchObject({ quantity: null, unitPriceMinor: 29250, totalMinor: 87750 });
    expect(parsed.items.find((item) => item.name === 'Coriander Bunch')).toMatchObject({ quantity: 3 });
  });

  it('reads the totals block and reconciles it', () => {
    const { subtotalMinor, discountMinor, taxMinor, roundingMinor, totalMinor } = parsed;
    expect({ subtotalMinor, discountMinor, taxMinor, roundingMinor, totalMinor }).toEqual({ subtotalMinor: 2934688, discountMinor: 12500, taxMinor: 139747, roundingMinor: 12, totalMinor: 2922200 });
    const result = reconcileReceipt({ itemTotalsMinor: parsed.items.map((item) => item.totalMinor), subtotalMinor, taxMinor, discountMinor, roundingMinor, totalMinor });
    expect(result.items).toEqual({ status: 'matched', differenceMinor: 0 });
    expect(result.total).toMatchObject({ status: 'matched', differenceMinor: 0 });
  });
});

describe('the engine on each platform', () => {
  const original = Platform.OS;
  afterEach(() => {
    Platform.OS = original;
    jest.resetModules();
  });

  function load(os: 'ios' | 'android', nativeModule: unknown): OcrProvider {
    let provider: OcrProvider | undefined;
    jest.isolateModules(() => {
      jest.mocked(jest.requireMock<{ requireOptionalNativeModule: typeof requireOptionalNativeModule }>('expo').requireOptionalNativeModule).mockReturnValue(nativeModule as never);
      jest.requireActual<typeof import('react-native')>('react-native').Platform.OS = os;
      provider = jest.requireActual<typeof import('@/ai/receipt/ocr-provider')>('@/ai/receipt/ocr-provider').getOcrProvider();
    });
    if (!provider) throw new Error('No provider');
    return provider;
  }

  it('reads with Apple Vision on iOS', async () => {
    const recognize = jest.fn().mockResolvedValue(page(line('Soap', 10, 20, 100)));
    const provider = load('ios', { recognize });
    expect(provider).toMatchObject({ id: 'apple-vision-latin', available: true });
    await expect(provider.recognize({ uri: 'file:///a.jpg', width: 1200, height: 1600 })).resolves.toMatchObject({ width: 1200, lines: [{ text: 'Soap' }] });
    expect(recognize).toHaveBeenCalledWith('file:///a.jpg');
  });

  it('offers no engine on iOS when the module is missing', () => {
    expect(load('ios', null)).toMatchObject({ id: 'none', available: false });
  });

  it('keeps ML Kit on Android', () => {
    expect(load('android', null)).toMatchObject({ id: 'mlkit-latin', available: true });
  });
});

describe('the native recognizer', () => {
  const swift = readFileSync(join(root, 'modules/receipt-text/ios/ReceiptTextRecognizer.swift'), 'utf8');

  it('reads the receipt as printed, small text included', () => {
    expect(swift).toContain('request.usesLanguageCorrection = false');
    expect(swift).toContain('request.minimumTextHeight = 0');
  });
});

describe('letters and lines that are not part of the receipt text', () => {
  const at = (text: string, top: number, angleDeg = 0) => line(text, 100, top, 400, 30, angleDeg);

  it('reads Cyrillic capitals of the same shape as Latin ones, and leaves real Cyrillic words alone', () => {
    // The first word is Cyrillic; the A in the second is too.
    const read = toOcrPage(page(at('\u0422\u041E\u0420', 100), at('M\u0410P', 200), at('\u0416\u0423\u041A', 300)));
    expect(read.lines.map((line) => line.text)).toEqual(['TOP', 'MAP', '\u0416\u0423\u041A']);
  });

  it('turns an empty discount that was read upside down, and leaves out other turned numbers', () => {
    const row = (top: number, zero: string, amount: string) => [line('Tulip Soap', 60, top, 330), line('35.00', 500, top, 80), line(zero, 700, top, 70, 30, 179), line(amount, 900, top, 80, 30, -178)];
    const read = toOcrPage(page(...row(100, "00'0", 'OO SE'), ...row(150, '00°0', '06 OZT'), at('GREEN BASKET', 20), at('Sub Total: 70.00', 200), at('Net Amount: 70.00', 250)));
    expect(groupRows(read).map((item) => item.text)).toEqual(['GREEN BASKET', 'Tulip Soap 35.00 0.00', 'Tulip Soap 35.00 0.00', 'Sub Total: 70.00', 'Net Amount: 70.00']);
  });

  it('drops text printed sideways along the edge', () => {
    const read = toOcrPage(page(at('AMOUNT TK 340.00', 100), at('TULIP SWEETS', 200), at('SAMPLE BANK PLC', 100, -90)));
    expect(read.lines.map((line) => line.text)).toEqual(['AMOUNT TK 340.00', 'TULIP SWEETS']);
  });
});
