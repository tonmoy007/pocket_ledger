import { canMergeInto, categoryNameKey, fitsType, newCategoryInputSchema, usesDefaultLabel } from '@/domain/category/category';
import { CATEGORY_COLORS, CATEGORY_ICONS } from '@/domain/category/category-style';
import { categoryLabel } from '@/features/receipt/category-label';
import { translate, type TranslationKey } from '@/localization/i18n';

import glyphs from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';

describe('category domain', () => {
  it('offers only icons that exist in the icon font, and no duplicates', () => {
    for (const icon of CATEGORY_ICONS) expect(Object.prototype.hasOwnProperty.call(glyphs, icon)).toBe(true);
    expect(new Set(CATEGORY_ICONS).size).toBe(CATEGORY_ICONS.length);
    expect(new Set(CATEGORY_COLORS).size).toBe(CATEGORY_COLORS.length);
  });

  it('compares names without case, width or extra spaces', () => {
    expect(categoryNameKey('  Gym  Fees ')).toBe(categoryNameKey('gym fees'));
    expect(categoryNameKey('ＧＹＭ')).toBe('gym');
    expect(categoryNameKey('বাজার')).toBe('বাজার');
  });

  it('accepts a Bangla name and refuses a blank one', () => {
    const base = { id: 'c', icon: 'cart', color: CATEGORY_COLORS[0], type: 'expense' as const };
    expect(newCategoryInputSchema.parse({ ...base, name: ' বাজার  খরচ ' }).name).toBe('বাজার খরচ');
    expect(newCategoryInputSchema.safeParse({ ...base, name: '　 ' }).success).toBe(false);
  });

  it('translates a default until it is renamed', () => {
    const t = (key: TranslationKey) => translate('bn', key);
    expect(usesDefaultLabel({ id: 'cat_food', name: 'Food', isDefault: true })).toBe(true);
    expect(categoryLabel({ id: 'cat_food', name: 'Food', isDefault: true }, t, '-')).toBe('খাবার');
    expect(categoryLabel({ id: 'cat_food', name: 'Eating out', isDefault: true }, t, '-')).toBe('Eating out');
    expect(categoryLabel({ id: 'x', name: 'Food', isDefault: false }, t, '-')).toBe('Food');
    expect(categoryLabel({ id: null, name: null, isDefault: false }, t, '-')).toBe('-');
  });

  it('knows which types a category can hold and merge into', () => {
    expect(fitsType('both', 'income')).toBe(true);
    expect(fitsType('expense', 'income')).toBe(false);
    expect(canMergeInto('expense', 'both')).toBe(true);
    expect(canMergeInto('both', 'expense')).toBe(false);
    expect(canMergeInto('income', 'income')).toBe(true);
  });
});
