import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import glyphs from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';

import { addAmounts, amountDigits, amountNumber, parseItemAmount } from '@/domain/shopping/amount';
import { ITEM_ICONS } from '@/domain/shopping/item-icons';
import { builtinByName, builtinItems, builtinLabels, itemDisplayName } from '@/domain/shopping/item-list';
import { defaultPicture, isItemPicture, ITEM_PICTURES } from '@/domain/shopping/item-pictures';
import { itemLetter, itemNameKey } from '@/domain/shopping/item-name';
import { parseItemInput, resolveAmount } from '@/domain/shopping/parse-input';
import { closeSpelling, findSamePair, pairKey, type ItemNames } from '@/domain/shopping/similar';

describe('item names', () => {
  it('gives every spelling of one name the same key', () => {
    expect(itemNameKey('  Rui-Fish ')).toBe('rui fish');
    expect(itemNameKey('RUI  fish')).toBe('rui fish');
    expect(itemNameKey('৭up')).toBe('7up');
    // Precomposed and decomposed forms of the same Bangla letter.
    expect(itemNameKey('\u0997\u09c1\u09dc')).toBe(itemNameKey('\u0997\u09c1\u09a1\u09bc'));
  });

  it('keeps words and numbers that make a different thing', () => {
    expect(itemNameKey('Vitamin C')).not.toBe(itemNameKey('Vitamin D'));
    expect(itemNameKey('!!')).toBeNull();
  });

  it('shows a first letter in either script', () => {
    expect(itemLetter('tomatoes')).toBe('T');
    expect(itemLetter('পেঁয়াজ')).toBe('প');
  });
});

describe('bundled item list (D-218)', () => {
  it('gives every name to one item only', () => {
    const owner = new Map<string, string>();
    const twice: string[] = [];
    for (const item of builtinItems()) {
      for (const label of builtinLabels(item)) {
        const key = itemNameKey(label);
        expect(key).not.toBeNull();
        if (key === null) continue;
        const other = owner.get(key);
        if (other !== undefined && other !== item.key) twice.push(`${label}: ${other}, ${item.key}`);
        owner.set(key, item.key);
      }
    }
    expect(twice).toEqual([]);
    expect(builtinItems().length).toBeGreaterThanOrEqual(150);
  });

  it('uses only icons the icon font has', () => {
    const names = new Set(Object.keys(glyphs));
    expect(ITEM_ICONS.filter((icon) => !names.has(icon))).toEqual([]);
    expect(new Set(ITEM_ICONS).size).toBe(ITEM_ICONS.length);
  });

  it('finds one item from English, Bangla and Banglish', () => {
    expect(['eggs', 'Egg', 'dim', 'ডিম'].map((name) => builtinByName(itemNameKey(name) ?? '')?.key)).toEqual(['egg', 'egg', 'egg', 'egg']);
    expect(builtinByName('hasher dim')?.key).toBe('duck-egg');
  });

  it('names an item in the app language unless the user named it', () => {
    expect(itemDisplayName({ name: null, builtinKey: 'egg' }, 'bn')).toBe('ডিম');
    expect(itemDisplayName({ name: 'Farm eggs', builtinKey: 'egg' }, 'bn')).toBe('Farm eggs');
  });
});

describe('item pictures (D-296)', () => {
  const ofName = (name: string, itemKind: string | null = null) => defaultPicture({ name, builtinKey: null, itemKind });

  it('has a file for every picture, a picture for every bundled item, and nothing twice', () => {
    const files = new Set(readdirSync(join(__dirname, '../../assets/item-pictures')));
    expect(ITEM_PICTURES.filter((name) => !files.has(`${name}.png`))).toEqual([]);
    expect([...files].filter((file) => file.endsWith('.png')).length).toBe(ITEM_PICTURES.length);
    expect(new Set(ITEM_PICTURES).size).toBe(ITEM_PICTURES.length);
    expect(builtinItems().filter((item) => !isItemPicture(item.picture)).map((item) => item.key)).toEqual([]);
  });

  it('gives the items of the report that started this their own picture', () => {
    expect(['broccoli', 'cauliflower', 'spinach', 'radish', 'beans'].map((builtinKey) => defaultPicture({ name: null, builtinKey }))).toEqual([
      'broccoli', 'cauliflower', 'leafy-green', 'radish', 'hyacinth-beans',
    ]);
  });

  it('reads the picture from the end of a name, in both languages, past the size', () => {
    expect(ofName('Boal fish')).toBe('fish');
    expect(ofName('Miniket rice 5 kg')).toBe('cooked-rice');
    expect(ofName('দেশি ডিম')).toBe('egg');
    expect(ofName('Rice cooker')).toBeNull();
  });

  it('knows common things that are not on the bundled list', () => {
    expect([ofName('Jacket'), ofName('Doctor Visit'), ofName('Medicine'), ofName('ওষুধ')]).toEqual(['coat', 'stethoscope', 'pill', 'pill']);
  });

  it('falls back to the kind, and then to nothing', () => {
    expect(ofName('Zarin clip set', 'cosmetics')).toBe('lipstick');
    expect(ofName('Zarin clip set', 'toString')).toBeNull();
    expect(ofName('Zarin clip set')).toBeNull();
    // The name says more than the kind.
    expect(ofName('Katla fish', 'fish_meat')).toBe('fish');
  });
});

describe('item amounts', () => {
  it('stores whole grams, millilitres and pieces', () => {
    expect(parseItemAmount('1.5', 'kg')).toEqual({ base: 1500, unit: 'kg' });
    expect(parseItemAmount('২', 'dozen')).toEqual({ base: 24, unit: 'dozen' });
    expect(parseItemAmount('1.5', 'piece')).toBeNull();
    expect(parseItemAmount('0', 'kg')).toBeNull();
    expect(parseItemAmount('-2', 'kg')).toBeNull();
  });

  it('writes them back the way they were typed', () => {
    expect(amountNumber({ base: 1500, unit: 'kg' })).toBe('1.5');
    expect(amountNumber({ base: 2000, unit: 'kg' })).toBe('2');
    expect(amountNumber({ base: 50, unit: 'kg' })).toBe('0.05');
    expect(amountNumber({ base: 100, unit: 'g' })).toBe('100');
    expect(amountDigits({ base: 1500, unit: 'kg' }, 'bn')).toBe('১.৫');
  });

  it('adds only what can be added', () => {
    expect(addAmounts({ base: 2000, unit: 'kg' }, { base: 500, unit: 'g' })).toEqual({ base: 2500, unit: 'kg' });
    expect(addAmounts({ base: 12, unit: 'dozen' }, { base: 5, unit: 'piece' })).toEqual({ base: 17, unit: 'piece' });
    expect(addAmounts({ base: 1, unit: 'pack' }, { base: 500, unit: 'g' })).toBeNull();
  });
});

describe('typed input', () => {
  it.each([
    ['dim 12', 'dim', { number: '12', unit: null }],
    ['eggs x12', 'eggs', { number: '12', unit: null }],
    ['Rice 5kg', 'Rice', { number: '5', unit: 'kg' }],
    ['5 kg rice', 'rice', { number: '5', unit: 'kg' }],
    ['তেল ৫ লিটার', 'তেল', { number: '5', unit: 'l' }],
    ['ডিম ২ হালি', 'ডিম', { number: '2', unit: 'hali' }],
    ['milk 1.5 l', 'milk', { number: '1.5', unit: 'l' }],
  ])('reads the amount in "%s"', (text, name, amount) => {
    expect(parseItemInput(text)).toEqual({ name, amount });
  });

  it.each(['7up', '3 in 1 coffee', 'soybean oil', 'Room 5 spray', '12'])('leaves "%s" as a name', (text) => {
    expect(parseItemInput(text)).toEqual({ name: text, amount: null });
  });

  it('gives a bare number the item’s usual unit', () => {
    expect(resolveAmount({ number: '5', unit: null }, 'kg')).toEqual({ base: 5000, unit: 'kg' });
    expect(resolveAmount({ number: '5', unit: null }, null)).toEqual({ base: 5, unit: 'piece' });
  });
});

describe('two items that may be one', () => {
  const item = (id: string, name: string, builtinKey: string | null = null, timesBought = 0, names: string[] = []): ItemNames => ({ id, builtinKey, mainNames: [name], names: [name, ...names], timesBought });

  it('asks about a name inside another, a plural and a misspelling', () => {
    expect(findSamePair([item('b', 'brown egg'), item('a', 'eggs', 'egg')], new Set())).toEqual({ keep: 'a', other: 'b' });
    expect(findSamePair([item('a', 'candle stand'), item('b', 'stand candles', null, 3)], new Set())).toEqual({ keep: 'b', other: 'a' });
    expect(closeSpelling('detergant', 'detergent')).toBe(true);
    expect(closeSpelling('rui', 'koi')).toBe(false);
  });

  it('does not ask about bundled items, other names of an item, or pairs kept apart', () => {
    expect(findSamePair([item('a', 'fish', 'fish'), item('b', 'rui fish', 'rui')], new Set())).toBeNull();
    expect(findSamePair([item('a', 'soybean oil', 'soybean-oil', 0, ['oil']), item('b', 'olive oil')], new Set())).toBeNull();
    expect(findSamePair([item('a', 'eggs', 'egg'), item('b', 'brown egg')], new Set([pairKey('b', 'a')]))).toBeNull();
  });
});
