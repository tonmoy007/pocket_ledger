import { cleanHeaderLine } from '@/domain/lines/shop-reader';
import { pageAngle, withoutSidewaysText } from '@/domain/receipt/page-angle';
import { parseReceipt } from '@/domain/receipt/parse-receipt';
import { groupRows } from '@/domain/receipt/rows';
import { addFrame, startScanSession } from '@/domain/receipt/scan-session';
import type { OcrLine, OcrPage, ReceiptRow } from '@/domain/receipt/types';

const TODAY = '2026-03-10';
const toRows = (texts: readonly string[]): ReceiptRow[] => texts.map((text) => ({ text, cells: [text] }));
const parse = (texts: readonly string[]) => parseReceipt(toRows(texts), { today: TODAY });

/** A made-up slip in the layout of a real one. */
const HEADER = ['Example Trust Bank PLC', 'KITE HOUSE', 'SHOP# 1A-001B, 1ST FLOOR, DCC', 'CORNER, SAMPLE FUTURE PARK', 'DHAKA'];
const CODES = ['TID:00000001 MID:000000000000001', 'DATE:08/03/2026 TIME:18:20:11', 'BATCH NO:000001 STAN:000002', 'SALE', '************1111', 'NFC', 'VISA', 'EXP DATE:XX/XX RRN:000000000003', 'APPR.CODE: 000004', 'INVOICE NO: 000005', 'APP VISA CREDIT', 'AID:A0000000000000', 'TVR:0000000000 TSI:0000'];
const SMALL_PRINT = ['I AGREE TO PAY THE ABOVE AMOUNT', 'ACCORDING TO CARD ISSUER AGREEMENT'];
const slip = (...amount: string[]) => [...HEADER, ...CODES, ...amount, ...SMALL_PRINT];

describe('card machine slips', () => {
  it('reads the shop under the bank, the date and the amount, with no items', () => {
    expect(parse(slip('AMOUNT TK 1,234.00'))).toMatchObject({
      kind: 'card_slip',
      merchant: 'KITE HOUSE',
      receiptDate: '2026-03-08',
      items: [],
      unreadRows: [],
      totalMinor: 123_400,
      totalNeedsReview: false,
    });
  });

  it.each([
    ['a sale amount', ['SALE AMOUNT BDT 1,234.00']],
    ['a purchase', ['PURCHASE BDT 1,234.00']],
    ['a total', ['TOTAL BDT 1,234.00']],
    ['the total after a tip', ['AMOUNT BDT 1,200.00', 'TIP BDT 34.00', 'TOTAL BDT 1,234.00']],
    ['the number under its label', ['AMOUNT', 'TK 1,234.00']],
    ['the number above its label', ['TK 1,234.00', 'AMOUNT']],
    ['no decimals', ['AMOUNT TK 1,234']],
  ])('reads %s', (_, amount) => {
    expect(parse(slip(...amount))).toMatchObject({ kind: 'card_slip', totalMinor: 123_400, totalNeedsReview: false });
  });

  it('reads a comma printed as a full stop, and asks for a look', () => {
    expect(parse(slip('TTIK1.234.00', 'BAMOUNT'))).toMatchObject({ totalMinor: 123_400, totalNeedsReview: true });
  });

  it('takes the only amount when the label was not read, and asks for a look', () => {
    expect(parse(slip('TK 1,234.00'))).toMatchObject({ totalMinor: 123_400, totalNeedsReview: true });
  });

  it('leaves the total empty rather than pick between two unlabelled amounts', () => {
    expect(parse(slip('TK 1,234.00', 'TK 1,300.00')).totalMinor).toBeNull();
  });

  it('skips the bank when one letter of its name was misread', () => {
    expect(parse(['Example Trust Bunk PLC', ...slip('AMOUNT TK 10.00').slice(1)]).merchant).toBe('KITE HOUSE');
  });

  it('does not take a shop receipt that was paid by card for a slip', () => {
    const parsed = parse(['CITY MART', 'Soap 1 40.00 40.00', 'Rice 2 60.00 120.00', 'Total 160.00', 'CARD PAYMENT', ...CODES, 'AMOUNT TK 160.00']);
    expect(parsed.kind).toBe('receipt');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.totalMinor).toBe(16_000);
  });
});

const line = (text: string, top: number, extra: Partial<OcrLine> = {}): OcrLine => ({ text, left: 200, top, width: text.length * 14, height: 24, angleDeg: 0, ...extra });
const page = (lines: readonly OcrLine[]): OcrPage => ({ width: 900, height: 1900, lines });

describe('text printed sideways along the edge', () => {
  const edge: OcrLine[] = [100, 500, 900].map((top) => ({ text: 'Example Trust Bank PLC', left: 40, top, width: 26, height: 330, angleDeg: -90 }));
  const body = slip('AMOUNT TK 1,234.00').map((text, index) => line(text, 60 + index * 50));

  it('stays out of the rows', () => {
    expect(groupRows(page([...body, ...edge])).map((row) => row.text)).toEqual(body.map((item) => item.text));
  });

  it('is kept when the whole photo is turned', () => {
    const turned = body.map((item) => ({ ...item, angleDeg: 90 }));
    expect(withoutSidewaysText(turned)).toHaveLength(turned.length);
    expect(pageAngle([])).toBe(0);
  });

  it('lets the live scan finish on a slip', () => {
    const session = addFrame(startScanSession(TODAY), 'a', page([...body, ...edge]));
    expect(session.progress).toMatchObject({ itemCount: 0, totalFound: true, ready: true });
    expect(session.hint).toBe('ready');
  });
});

describe('shops with "House" in the name', () => {
  it('are shops, while a house number is an address', () => {
    const items = ['Item Qty Rate Amount', 'Kite 1 40.00 40.00', 'Total 40.00'];
    expect(parse(['House 12, Road 3', 'KITE HOUSE', ...items]).merchant).toBe('KITE HOUSE');
    expect(cleanHeaderLine('KITE HOUSE')).toBe('KITE HOUSE');
    expect(cleanHeaderLine('House # 12, Uttara')).toBeNull();
  });
});
