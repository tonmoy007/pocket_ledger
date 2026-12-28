import type { ItemUnit } from '@/domain/shopping/amount';
import { guessItem, isClearGuess, isKnownVariant, lineAmount, lineNames, shopCode } from '@/domain/shopping/receipt-line';

describe('receipt lines as items', () => {
  it('finds a shop code, but never takes a thing for one', () => {
    expect(shopCode(['ABC Onion Big', 'ABC- Apple Gala', 'ABC Carrot', 'Teer Atta 2kg'])).toBe('abc');
    expect(shopCode(['Egg Brown', 'Egg White', 'Egg Duck'])).toBeNull();
    expect(shopCode(['ABC Onion', 'ABC Carrot', 'Salt'])).toBeNull();
    expect(lineNames('ABC Potato New 1kg', 'abc')).toMatchObject({ key: 'abc potato', words: ['potato'] });
    expect(lineNames('12345 1kg', null).key).toBeNull();
  });

  it.each<[string, number | null, ItemUnit | null, { base: number; unit: ItemUnit } | null]>([
    ['Eggs 12pcs Box', 2, 'piece', { base: 24, unit: 'piece' }],
    ['Brown Egg Pc', 12, 'piece', { base: 12, unit: 'piece' }],
    ['Soyabean Oil 3 Ltr', 1, 'l', { base: 3000, unit: 'l' }],
    ['Atta 2 Kg', null, 'kg', { base: 2000, unit: 'kg' }],
    ['Onion Big', 1.25, 'kg', { base: 1250, unit: 'kg' }],
    ['Green Chilli', 0.3813, 'g', { base: 381, unit: 'g' }],
    ['Banana', 8, 'dozen', { base: 8, unit: 'piece' }],
    // The size of each fish, not the amount bought.
    ['Rui Fish (2kg-2.99kg)', 2.96, 'kg', { base: 2960, unit: 'kg' }],
    ['Rui Fish (2kg-2.99kg)', 3, 'kg', null],
    ['Rui Fish (2kg-2.99kg) kg', 3, 'kg', { base: 3000, unit: 'kg' }],
    ['Kitkat 11.9gm', 1, 'piece', null],
    ['Noodles 4x70g', 1, 'pack', null],
    ['Shampoo 340ml 50ml free', 1, 'piece', null],
    ['Salt', 2, 'kg', null],
    ['চাল ৫ kg', 1, 'kg', { base: 5000, unit: 'kg' }],
  ])('%s × %s', (name, quantity, unit, amount) => {
    expect(lineAmount(name, quantity, unit)).toEqual(amount);
  });

  it.each([
    ['onion', ['onion', 'local'], true],
    ['onion', ['afm', 'big', 'onions'], true],
    ['onion', ['afm', 'onlon', 'big'], true],
    ['onion', ['shw', 'onion'], false],
    ['onion', ['onion', 'powder'], false],
    ['oil', ['olive', 'oil'], false],
    ['oil', ['oll'], false],
  ])('knows another wording of "%s" in %s: %s (D-306)', (name, words, known) => {
    expect(isKnownVariant(words, [name], new Set(['afm', 'onion', 'big']))).toBe(known);
  });

  it('prefers more words, then the kind, then the last word', () => {
    const candidates = [
      { value: 'oil', kind: 'oil_ghee', names: ['oil'] },
      { value: 'mustard oil', kind: 'oil_ghee', names: ['mustard oil'] },
      { value: 'rice', kind: 'rice_grains', names: ['rice'] },
      { value: 'ginger', kind: 'vegetables_fruit', names: ['ginger'] },
    ];
    expect(guessItem(['radhuni', 'mustard', 'oil'], null, candidates)).toBe('mustard oil');
    expect(guessItem(['rice', 'bran', 'oil'], null, candidates)).toBe('oil');
    expect(guessItem(['oil', 'rice'], 'oil_ghee', candidates)).toBe('oil');
    expect(guessItem(['kitkat', 'finger'], null, candidates)).toBeNull();
  });

  it.each([
    ['egg', ['quality', 'brown', 'jumbo', 'eggs'], true],
    ['egg', ['egg', 'noodles'], false],
    ['egg', ['egg', 'tray'], false],
    ['onion', ['onion', 'big'], true],
    ['onion', ['onion', 'crackers'], false],
    ['orange', ['orange', 'juice'], false],
    // Another kind of thing in front counts as well.
    ['egg', ['noodles', 'egg'], false],
    ['mustard oil', ['pusti', 'mustard', 'oil'], true],
    ['mustard oil', ['mustard'], false],
  ])('"Yes to all" takes %s for "%s": %s (D-239)', (name, words, clear) => {
    const kinds: Readonly<Record<string, string>> = { noodles: 'snacks', juice: 'drinks', egg: 'eggs_dairy', eggs: 'eggs_dairy' };
    const own = name === 'egg' ? 'eggs_dairy' : 'other';
    expect(isClearGuess(words, { kind: own, names: [name] }, (word) => kinds[word] ?? null)).toBe(clear);
  });

  it.each([["Enriched Eggs 12's", 1, 12], ['Enriched Eggs 12’s', 2, 24], ["Eggs 6 's Box", 1, 6]])('reads the count of %s', (name, quantity, pieces) => {
    expect(lineAmount(name, quantity, 'piece')).toEqual({ base: pieces, unit: 'piece' });
  });

  it("does not take a shop's or a brand's name for a count", () => {
    expect(lineAmount("Farmer's Eggs", 3, 'piece')).toEqual({ base: 3, unit: 'piece' });
  });
});
