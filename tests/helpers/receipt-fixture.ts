import type { OcrLine, OcrPage } from '@/domain/receipt/types';

/**
 * Synthetic supershop receipts for tests. These are generated layouts, not scans of real
 * receipts: they prove the pipeline's logic, not its accuracy on real paper.
 */

export interface PrintedCell {
  readonly text: string;
  /** Character column where the cell starts. */
  readonly column: number;
}

export type PrintedRow = readonly PrintedCell[];

export interface FixtureItem {
  readonly name: string;
  readonly quantityMilli: number;
  readonly unitPriceMinor: number;
  readonly totalMinor: number;
}

export interface FixtureReceipt {
  readonly printed: readonly PrintedRow[];
  readonly items: readonly FixtureItem[];
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly discountMinor: number;
  readonly roundingMinor: number;
  readonly totalMinor: number;
  /** Index of the first item row in `printed`. */
  readonly firstItemRow: number;
  /** Index just past the last item row in `printed`. */
  readonly endItemRow: number;
}

const PRODUCTS: readonly string[] = [
  'Miniket Rice 5kg',
  'Fresh Milk 1L',
  'Soyabean Oil 2L',
  'Red Lentil 1kg',
  'Brown Sugar 1kg',
  'Iodized Salt 1kg',
  'Wheat Flour 2kg',
  'Farm Eggs 12pcs',
  'Butter Salted 200g',
  'Cheddar Cheese 250g',
  'Plain Yogurt 500g',
  'Green Tea 50 Bags',
  'Instant Coffee 100g',
  'Orange Juice 1L',
  'Mineral Water 2L',
  'Potato Chips 150g',
  'Digestive Biscuit 400g',
  'Tomato Ketchup 340g',
  'Chili Sauce 340g',
  'Instant Noodles 8 Pack',
  'Dish Wash Liquid 500ml',
  'Laundry Powder 1kg',
  'Bath Soap 100g',
  'Shampoo 340ml',
  'Toothpaste 140g',
  'Toilet Tissue 4 Roll',
  'Kitchen Towel 2 Roll',
  'Garbage Bag Large',
  'Hand Wash Refill 170ml',
  'Floor Cleaner 1L',
];

const LINE_WIDTH = 42;
const QTY_COLUMN = 22;
const RATE_COLUMN = 28;
const AMOUNT_END = 42;

export function money(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const digits = String(Math.abs(minor)).padStart(3, '0');
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${whole}.${digits.slice(-2)}`;
}

function quantity(milli: number): string {
  return milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3);
}

function rightAligned(text: string, end: number): PrintedCell {
  return { text, column: end - text.length };
}

function centred(text: string): PrintedRow {
  return [{ text, column: Math.max(0, Math.floor((LINE_WIDTH - text.length) / 2)) }];
}

function labelled(label: string, value: string): PrintedRow {
  return [{ text: label, column: 0 }, rightAligned(value, AMOUNT_END)];
}

export interface FixtureOptions {
  readonly itemCount: number;
  /** `single`: name, qty, rate, amount on one row. `two-line`: name, then numbers below. */
  readonly layout?: 'single' | 'two-line';
  /** `added`: VAT on top of the subtotal. `included`: prices already contain VAT. */
  readonly tax?: 'added' | 'included' | 'none';
  readonly discountMinor?: number;
  readonly tableHeader?: boolean;
}

export function makeItems(count: number): FixtureItem[] {
  return Array.from({ length: count }, (_, index) => {
    const base = PRODUCTS[index % PRODUCTS.length] ?? 'Item';
    // Later repeats of the product list get a distinct name, as on a real receipt.
    const name = index < PRODUCTS.length ? base : `${base} Value Pack`;
    const quantityMilli = index % 7 === 3 ? 1250 : ((index % 3) + 1) * 1000;
    const unitPriceMinor = 3500 + ((index * 1375) % 42000);
    const totalMinor = Math.round((quantityMilli * unitPriceMinor) / 1000);
    return { name, quantityMilli, unitPriceMinor, totalMinor };
  });
}

export function makeReceipt(options: FixtureOptions): FixtureReceipt {
  const layout = options.layout ?? 'single';
  const taxMode = options.tax ?? 'added';
  const items = makeItems(options.itemCount);
  const rule = '-'.repeat(LINE_WIDTH);
  const printed: PrintedRow[] = [
    centred('FRESHMART SUPER SHOP'),
    centred('Freshmart Retail Limited'),
    centred('Gulshan-1 Outlet, Dhaka'),
    centred('BIN: 000123456-0101 Mushak-6.3'),
    [{ text: 'Invoice: 10045871', column: 0 }, rightAligned('Date: 05/12/2026 14:35', AMOUNT_END)],
    [{ text: 'Cashier: Rahim', column: 0 }, rightAligned('Counter: 03', AMOUNT_END)],
    [{ text: rule, column: 0 }],
  ];
  if (options.tableHeader !== false) {
    printed.push(
      [
        { text: 'Item', column: 0 },
        { text: 'Qty', column: QTY_COLUMN },
        { text: 'Rate', column: RATE_COLUMN + 2 },
        rightAligned('Amount', AMOUNT_END),
      ],
      [{ text: rule, column: 0 }],
    );
  }

  const firstItemRow = printed.length;
  for (const item of items) {
    const numbers: PrintedCell[] = [
      { text: quantity(item.quantityMilli), column: QTY_COLUMN },
      { text: money(item.unitPriceMinor), column: RATE_COLUMN },
      rightAligned(money(item.totalMinor), AMOUNT_END),
    ];
    if (layout === 'single') {
      printed.push([{ text: item.name, column: 0 }, ...numbers]);
    } else {
      printed.push([{ text: item.name, column: 0 }], numbers);
    }
  }
  const endItemRow = printed.length;

  const subtotalMinor = items.reduce((sum, item) => sum + item.totalMinor, 0);
  const discountMinor = options.discountMinor ?? 5000;
  const taxMinor = taxMode === 'none' ? 0 : Math.round((subtotalMinor * 5) / 100);
  const beforeRounding = subtotalMinor - discountMinor + (taxMode === 'added' ? taxMinor : 0);
  const totalMinor = Math.round(beforeRounding / 100) * 100;
  const roundingMinor = totalMinor - beforeRounding;
  const cashMinor = (Math.floor(totalMinor / 100000) + 1) * 100000;
  const totalQuantity = items.reduce((sum, item) => sum + item.quantityMilli, 0);

  printed.push([{ text: rule, column: 0 }], labelled('Sub Total', money(subtotalMinor)));
  if (taxMode === 'added') printed.push(labelled('VAT (5%)', money(taxMinor)));
  if (taxMode === 'included') printed.push(labelled('VAT (Incl.)', money(taxMinor)));
  if (discountMinor > 0) printed.push(labelled('Discount', money(discountMinor)));
  if (roundingMinor !== 0) printed.push(labelled('Rounding', money(roundingMinor)));
  printed.push(
    labelled('Net Payable', money(totalMinor)),
    labelled('Cash', money(cashMinor)),
    labelled('Change', money(cashMinor - totalMinor)),
    [
      { text: `Total Items: ${items.length}`, column: 0 },
      rightAligned(`Total Qty: ${quantity(totalQuantity)}`, AMOUNT_END),
    ],
    centred('Thank you for shopping with us'),
  );

  return { printed, items, subtotalMinor, taxMinor, discountMinor, roundingMinor, totalMinor, firstItemRow, endItemRow };
}

export interface PhotoOptions {
  /** First printed row visible in the photo. */
  readonly from?: number;
  /** One past the last printed row visible in the photo. */
  readonly to?: number;
  /** Tilt of the photo in degrees, clockwise positive. */
  readonly skewDeg?: number;
  /** Zoom of the photo relative to the base size. */
  readonly scale?: number;
  /** Report the baseline angle per line, as ML Kit does. */
  readonly reportAngle?: boolean;
}

const CHAR_WIDTH = 16;
const ROW_PITCH = 44;
const TEXT_HEIGHT = 30;
const MARGIN = 40;

/** Simulates OCR output for a photo of some rows of a printed receipt. */
export function photograph(printed: readonly PrintedRow[], options: PhotoOptions = {}): OcrPage {
  const from = options.from ?? 0;
  const to = options.to ?? printed.length;
  const scale = options.scale ?? 1;
  const skewDeg = options.skewDeg ?? 0;
  const angle = (skewDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const lines: OcrLine[] = [];

  printed.slice(from, to).forEach((row, rowIndex) => {
    for (const cell of row) {
      const width = cell.text.length * CHAR_WIDTH * scale;
      const height = TEXT_HEIGHT * scale;
      const centreX = MARGIN + cell.column * CHAR_WIDTH * scale + width / 2;
      const centreY = MARGIN + rowIndex * ROW_PITCH * scale + height / 2;
      const rotatedX = centreX * cos - centreY * sin;
      const rotatedY = centreX * sin + centreY * cos;
      const boxWidth = width * Math.abs(cos) + height * Math.abs(sin);
      const boxHeight = width * Math.abs(sin) + height * Math.abs(cos);
      lines.push({
        text: cell.text,
        left: rotatedX - boxWidth / 2,
        top: rotatedY - boxHeight / 2,
        width: boxWidth,
        height: boxHeight,
        ...(options.reportAngle === false ? {} : { angleDeg: skewDeg }),
      });
    }
  });

  // OCR engines do not return fragments in reading order.
  const shuffled = lines.map((line, index) => ({ line, key: (index * 7919) % 104729 })).sort((a, b) => a.key - b.key);
  return {
    width: MARGIN * 2 + LINE_WIDTH * CHAR_WIDTH * scale,
    height: MARGIN * 2 + (to - from) * ROW_PITCH * scale,
    lines: shuffled.map((entry) => entry.line),
  };
}

export function rowTexts(printed: readonly PrintedRow[]): string[] {
  return printed.map((row) => row.map((cell) => cell.text).join(' '));
}
