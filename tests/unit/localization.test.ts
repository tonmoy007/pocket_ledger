import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { bn } from '@/localization/bn';
import { en, type TranslationKey } from '@/localization/en';
import { translate } from '@/localization/i18n';

describe('localization dictionaries', () => {
  it('Bangla covers exactly the English keys with non-empty strings', () => {
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
    for (const value of Object.values(bn)) {
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  it('has a translation for every default category', () => {
    for (const category of DEFAULT_CATEGORIES) {
      const key = `categories.${category.id}` as TranslationKey;
      expect(en[key]).toBe(category.name);
      expect(bn[key]).toBeTruthy();
    }
  });

  it('keeps placeholders consistent across languages', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as TranslationKey[]) {
      expect(placeholders(bn[key])).toEqual(placeholders(en[key]));
    }
  });
});

describe('translate', () => {
  it('interpolates known params and leaves unknown placeholders intact', () => {
    expect(translate('en', 'settings.schemaVersion', { version: 1 })).toBe('Database schema version 1');
    expect(translate('bn', 'settings.schemaVersion', { version: 1 })).toBe('ডাটাবেস স্কিমা সংস্করণ 1');
    expect(translate('en', 'settings.schemaVersion')).toBe('Database schema version {version}');
  });

  it('uses a singular category count for one entry', () => {
    expect(translate('en', 'manage.count.one', { n: '1' })).toBe('1 entry');
    expect(translate('en', 'manage.count', { n: '2' })).toBe('2 entries');
    expect(translate('bn', 'manage.count.one', { n: '১' })).toBe('১টি লেনদেন');
  });
});
