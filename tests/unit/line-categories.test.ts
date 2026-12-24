import lineListJson from '@/domain/lines/data/line-list.json';
import shopListJson from '@/domain/lines/data/shop-list.json';
import { builtinLineList, builtinShopList, lineListSchema, matchLineList, matchShopList, shopListSchema } from '@/domain/lines/builtin-list';
import {
  categoryShares,
  detectLine,
  detectLines,
  invoiceCategory,
  splitOffer,
  userLineCategory,
  type DetectContext,
  type DetectLine,
} from '@/domain/lines/detector';
import { ITEM_KIND_CATEGORY, ITEM_KINDS, isItemKind } from '@/domain/lines/item-kinds';
import { LEARNED_MIN_EXAMPLES, charGrams, predictLearned, trainLearnedModel } from '@/domain/lines/learned';
import { lineKey, lineTokens } from '@/domain/lines/normalize';
import { cleanHeaderLine, headerChips, nameAliasValue, readShop, readShopIds } from '@/domain/lines/shop-reader';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';

const EXPENSE = new Set(DEFAULT_CATEGORIES.filter((c) => c.type !== 'income' && c.id !== 'cat_untracked').map((c) => c.id));

function context(overrides: Partial<DetectContext> = {}): DetectContext {
  return { allowed: EXPENSE, memory: new Map(), shopType: null, learned: null, fallbackCategoryId: 'cat_other', ...overrides };
}

const line = (id: string, name: string, totalMinor: number | null = 10_000): DetectLine => ({ id, name, totalMinor });

describe('line name normaliser (D-106)', () => {
  it('drops sizes, codes and pack words and keeps the words', () => {
    expect(lineTokens('TEER SOYBEAN OIL 5LTR')).toEqual(['teer', 'soybean', 'oil']);
    expect(lineKey('Miniket Rice 5 kg PKT')).toBe('miniket rice');
    expect(lineKey('Radhuni Haldi 200gm x2')).toBe('radhuni haldi');
    expect(lineKey('Coca-Cola 250ml Can')).toBe('coca cola');
  });

  it('reads Bengali digits and keeps Bangla words', () => {
    expect(lineKey('চাল ৫ কেজি')).toBe('চাল');
  });

  it('gives no key for a line of only codes and sizes', () => {
    expect(lineKey('1234567 500GM')).toBeNull();
    expect(lineKey('  ')).toBeNull();
  });
});

describe('built-in list (D-112)', () => {
  it('validates both bundled lists', () => {
    expect(lineListSchema.safeParse(lineListJson).success).toBe(true);
    expect(shopListSchema.safeParse(shopListJson).success).toBe(true);
  });

  it('never puts one key in two places', () => {
    const list = builtinLineList();
    const seen = new Map<string, string>();
    for (const section of ['words', 'phrases', 'brands'] as const) {
      for (const [key, kind] of Object.entries(list[section])) {
        expect(key).toBe(key.toLocaleLowerCase('en').trim());
        const before = seen.get(key);
        if (before !== undefined) throw new Error(`${key} is in two places: ${before} and ${section}:${kind}`);
        seen.set(key, `${section}:${kind}`);
      }
    }
    const shopKeys = builtinShopList().shops.flatMap((shop) => shop.keys);
    expect(new Set(shopKeys).size).toBe(shopKeys.length);
  });

  it('maps every item kind to a seeded expense category', () => {
    for (const kind of ITEM_KINDS) expect(EXPENSE.has(ITEM_KIND_CATEGORY[kind])).toBe(true);
    expect(isItemKind('cleaning')).toBe(true);
    expect(isItemKind('nope')).toBe(false);
  });

  it('prefers a phrase over its words', () => {
    expect(matchLineList('PARACHUTE COCONUT OIL 200ML')).toMatchObject({ kind: 'toiletries', via: 'phrase', sure: true });
    expect(matchLineList('Fresh Soybean Oil 1L')).toMatchObject({ kind: 'oil_ghee', via: 'word' });
  });

  it('marks words that disagree as unsure', () => {
    const match = matchLineList('rice shampoo');
    expect(match?.sure).toBe(false);
  });

  it('falls back to a brand, and to nothing', () => {
    expect(matchLineList('Napa Extra 10s')).toMatchObject({ kind: 'medicine', via: 'brand' });
    expect(matchLineList('ZXQ 778')).toBeNull();
  });

  it('finds a chain by whole words only', () => {
    expect(matchShopList('SHWAPNO - Gulshan 2')?.type).toBe('supershop');
    expect(matchShopList('Lazz Pharma Ltd')?.type).toBe('pharmacy');
    expect(matchShopList('Agorabazar')).toBeNull();
  });
});

describe('learned model (layer 4)', () => {
  it('says nothing below its minimum ("not enough data yet")', () => {
    const model = trainLearnedModel([{ key: 'soybean oil', categoryId: 'cat_groceries', weight: 1 }]);
    expect(predictLearned(model, 'soyabin oil')).toBeNull();
    expect(LEARNED_MIN_EXAMPLES).toBeGreaterThan(1);
  });

  it('catches a near spelling of a fixed line', () => {
    const model = trainLearnedModel([
      { key: 'soybean oil', categoryId: 'cat_groceries', weight: 3 },
      { key: 'mustard oil', categoryId: 'cat_groceries', weight: 2 },
      { key: 'dettol soap', categoryId: 'cat_personal_care', weight: 3 },
      { key: 'body lotion', categoryId: 'cat_personal_care', weight: 2 },
      { key: 'floor cleaner', categoryId: 'cat_household', weight: 2 },
    ]);
    expect(predictLearned(model, 'soyabin oil')?.categoryId).toBe('cat_groceries');
    expect(predictLearned(model, 'soyabin oil', new Set(['cat_household', 'cat_personal_care']))?.categoryId).not.toBe('cat_groceries');
    expect(charGrams('ab')).toEqual([' ab', 'ab ']);
  });
});

describe('line detector (D-105, D-106)', () => {
  it('takes memory first, then the list, then the shop, then the fallback', () => {
    const memory = new Map([['miniket rice', { categoryId: 'cat_family', itemKind: null }]]);
    expect(detectLine(line('1', 'Miniket Rice 5kg'), context({ memory }))).toMatchObject({ categoryId: 'cat_family', source: 'memory', band: 'sure' });
    expect(detectLine(line('1', 'Miniket Rice 5kg'), context())).toMatchObject({ categoryId: 'cat_groceries', source: 'list', itemKind: 'rice_grains' });
    expect(detectLine(line('1', 'XYZ 22'), context({ shopType: 'pharmacy' }))).toMatchObject({ categoryId: 'cat_healthcare', source: 'shop' });
    expect(detectLine(line('1', 'XYZ 22'), context({ shopType: 'supershop' }))).toMatchObject({ categoryId: 'cat_other', source: 'fallback', band: 'unsure' });
  });

  it('falls through a hidden category', () => {
    const allowed = new Set([...EXPENSE].filter((id) => id !== 'cat_groceries'));
    expect(detectLine(line('1', 'Miniket Rice'), context({ allowed, fallbackCategoryId: 'cat_food' }))).toMatchObject({ source: 'fallback', categoryId: 'cat_food' });
  });

  it('lets a model pick only among offered categories, as unsure', () => {
    const picks = detectLine(line('1', 'QQQ'), context({ model: (_name, options) => options.indexOf('cat_shopping') }));
    expect(picks).toMatchObject({ categoryId: 'cat_shopping', source: 'model', band: 'unsure' });
    const outOfRange = detectLine(line('1', 'QQQ'), context({ model: () => 999 }));
    expect(outOfRange.source).toBe('fallback');
  });

  it('runs 40 lines well inside 50 ms', () => {
    const lines = Array.from({ length: 40 }, (_, index) => line(String(index), `Item ${index} Soybean Oil Shampoo Rice Tissue`));
    const started = Date.now();
    for (let run = 0; run < 5; run += 1) detectLines(lines, context());
    expect((Date.now() - started) / 5).toBeLessThan(50);
  });
});

describe('shares, split offer and invoice category (D-107, D-109, D-120)', () => {
  const lines = [line('a', 'rice', 60_000), line('b', 'shampoo', 30_000), line('c', 'tissue', 5_000)];
  const placed = new Map([
    ['a', { categoryId: 'cat_groceries', band: 'sure' as const }],
    ['b', { categoryId: 'cat_personal_care', band: 'sure' as const }],
    ['c', { categoryId: 'cat_household', band: 'unsure' as const }],
  ]);

  it('adds up each category, largest first, in whole percent', () => {
    const shares = categoryShares(lines, placed);
    expect(shares.map((share) => [share.categoryId, share.totalMinor, share.percent])).toEqual([
      ['cat_groceries', 60_000, 63],
      ['cat_personal_care', 30_000, 31],
      ['cat_household', 5_000, 5],
    ]);
  });

  it('offers a split only when two parts each pass ৳100 and 15%', () => {
    expect(splitOffer(categoryShares(lines, placed), 'BDT').map((share) => share.categoryId)).toEqual(['cat_groceries', 'cat_personal_care']);
    const small = [line('a', 'rice', 60_000), line('b', 'shampoo', 9_000)];
    expect(splitOffer(categoryShares(small, placed), 'BDT')).toEqual([]);
    const oneCategory = new Map([['a', { categoryId: 'cat_groceries', band: 'sure' as const }]]);
    expect(splitOffer(categoryShares([lines[0] as DetectLine], oneCategory), 'BDT')).toEqual([]);
  });

  it('chooses the invoice category: items, then usual, then shop type, then nothing', () => {
    const shares = categoryShares(lines, placed);
    expect(invoiceCategory({ shares, usualAtShop: 'cat_food', shopType: null, allowed: EXPENSE })).toEqual({ categoryId: 'cat_groceries', source: 'items' });
    const unsure = categoryShares([line('x', 'thing', 100)], new Map([['x', { categoryId: 'cat_other', band: 'unsure' as const }]]));
    expect(invoiceCategory({ shares: unsure, usualAtShop: 'cat_food', shopType: null, allowed: EXPENSE })).toEqual({ categoryId: 'cat_food', source: 'usual' });
    expect(invoiceCategory({ shares: [], usualAtShop: null, shopType: 'restaurant', allowed: EXPENSE })).toEqual({ categoryId: 'cat_eating_out', source: 'shop' });
    expect(invoiceCategory({ shares: [], usualAtShop: null, shopType: 'supershop', allowed: EXPENSE })).toEqual({ categoryId: null, source: 'none' });
    expect(userLineCategory('cat_food').source).toBe('user');
  });
});

describe('shop reader (D-119)', () => {
  const none = () => null;

  it('reads a BIN and a phone number', () => {
    expect(readShopIds(['BIN: 000123456-0101', 'Hotline: 01711-123456'])).toEqual({ bin: '0001234560101', phone: '01711123456' });
    expect(readShopIds(['Tel 02-9881234'])).toEqual({ bin: null, phone: '029881234' });
    expect(readShopIds(['Welcome'])).toEqual({ bin: null, phone: null });
  });

  it('removes greetings and prefixes, and skips address and meta lines', () => {
    expect(cleanHeaderLine('*** WELCOME TO RAHIM STORE ***')).toBe('RAHIM STORE');
    expect(cleanHeaderLine('M/S Karim Traders')).toBe('Karim Traders');
    expect(cleanHeaderLine('Bismillah Hotel & Restaurant')).toBe('Hotel & Restaurant');
    expect(cleanHeaderLine('House 12, Road 5, Dhanmondi')).toBeNull();
    expect(headerChips(['THANK YOU', 'Rahim Store', 'rahim store', 'Mirpur 10, Dhaka', 'Fresh Mart'])).toEqual(['Rahim Store', 'Fresh Mart']);
  });

  it('takes memory first, then the shop list, then the header', () => {
    const remembered = (kind: string, value: string) => (kind === 'bin' && value === '123456789' ? { merchant: 'Shwapno', kind: 'bin' as const } : null);
    expect(readShop({ lines: ['XYZ', 'BIN 123456789'], parsedMerchant: null, remembered })).toMatchObject({ merchant: 'Shwapno', source: 'memory', shopType: 'supershop' });
    expect(readShop({ lines: ['Welcome to', 'LAZZ PHARMA', 'Kalabagan'], parsedMerchant: null, remembered: none })).toMatchObject({ merchant: 'Lazz Pharma', source: 'list', shopType: 'pharmacy' });
    expect(readShop({ lines: ['M/S Karim Traders', 'Mirpur'], parsedMerchant: null, remembered: none })).toMatchObject({ merchant: 'Karim Traders', source: 'header', chips: ['Karim Traders', 'Mirpur'] });
    expect(readShop({ lines: ['12345', '--'], parsedMerchant: null, remembered: none })).toMatchObject({ merchant: null, source: 'none' });
  });

  it('matches a remembered printed name', () => {
    const remembered = (kind: string, value: string) => (kind === 'name' && value === nameAliasValue('Karim Traders') ? { merchant: 'Karim Bhai', kind: 'name' as const } : null);
    expect(readShop({ lines: ['M/S KARIM TRADERS'], parsedMerchant: null, remembered }).merchant).toBe('Karim Bhai');
  });
});
