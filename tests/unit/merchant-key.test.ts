import { toMerchantKey } from '@/domain/merchant/merchant-key';

describe('toMerchantKey', () => {
  it.each([
    ['Agora', 'agora'],
    ['AGORA LTD', 'agora'],
    ['  Agora   Ltd. ', 'agora'],
    ['Agora Pvt. Ltd.', 'agora'],
    ['ＡＧＯＲＡ', 'agora'],
    ['Shwapno (Gulshan-2)', 'shwapno gulshan 2'],
    ["McDonald's", 'mcdonald s'],
    ['McDonald’s', 'mcdonald s'],
    ['Meena Bazar।', 'meena bazar'],
    ['আগোরা লিমিটেড', 'আগোরা'],
    ['স্বপ্ন', 'স্বপ্ন'],
    ['৭ ইলেভেন', '৭ ইলেভেন'],
  ])('normalizes %p to %p', (input, expected) => {
    expect(toMerchantKey(input)).toBe(expected);
  });

  it('gives the same key for spelling variants of one merchant', () => {
    const keys = ['Agora', 'agora', 'AGORA LTD', 'Agora Limited', ' agora. '].map(toMerchantKey);
    expect(new Set(keys)).toEqual(new Set(['agora']));
  });

  it('removes zero-width characters instead of splitting on them', () => {
    expect(toMerchantKey('Ago\u200Bra')).toBe('agora');
    expect(toMerchantKey('\uFEFFAgora')).toBe('agora');
  });

  it('keeps a name that is only a legal suffix', () => {
    expect(toMerchantKey('Ltd')).toBe('ltd');
    expect(toMerchantKey('Limited Ltd')).toBe('limited');
  });

  it.each([null, undefined, '', '   ', '...', '।'])('returns null for %p', (input) => {
    expect(toMerchantKey(input)).toBeNull();
  });
});
