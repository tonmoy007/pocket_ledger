import type { SettingsRepository } from '@/db/repositories/settings-repository';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { resolveSettings } from '@/domain/settings/settings';
import { createSettingsService } from '@/services/settings-service';
import { useSettingsStore } from '@/stores/settings-store';

const DEFAULTS = { language: 'en', themeMode: 'system', deleteReceiptImagesAfterSave: false } as const;

describe('resolveSettings', () => {
  it('uses valid stored values', () => {
    expect(resolveSettings({ language: 'bn', themeMode: 'dark', deleteReceiptImagesAfterSave: true }, DEFAULTS)).toEqual({
      language: 'bn',
      themeMode: 'dark',
      deleteReceiptImagesAfterSave: true,
    });
  });

  it('falls back per key for invalid or missing values', () => {
    expect(resolveSettings({ language: 'fr', themeMode: 42, deleteReceiptImagesAfterSave: 'yes' }, DEFAULTS)).toEqual(DEFAULTS);
    expect(resolveSettings({}, DEFAULTS)).toEqual(DEFAULTS);
  });
});

describe('settings service', () => {
  beforeEach(() => {
    useSettingsStore.setState({ language: 'en', themeMode: 'system', deleteReceiptImagesAfterSave: false, hydrated: false });
  });

  function repository(overrides: Partial<SettingsRepository> = {}): SettingsRepository {
    return { readAll: async () => ({}), write: async () => undefined, ...overrides };
  }

  it('hydrates the store from persisted values', async () => {
    const service = createSettingsService(repository({ readAll: async () => ({ language: 'bn', themeMode: 'dark' }) }));
    await service.load();
    expect(useSettingsStore.getState()).toMatchObject({ language: 'bn', themeMode: 'dark', hydrated: true });
  });

  it('updates the store only after the write succeeds', async () => {
    const failing = createSettingsService(repository({ write: () => Promise.reject(new Error('disk full')) }));
    await expect(failing.setLanguage('bn')).rejects.toThrow('disk full');
    expect(useSettingsStore.getState().language).toBe('en');

    const working = createSettingsService(repository());
    await working.setLanguage('bn');
    expect(useSettingsStore.getState().language).toBe('bn');
  });
});

describe('default categories', () => {
  it('have unique stable ids and valid colors', () => {
    const ids = DEFAULT_CATEGORIES.map((category) => category.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DEFAULT_CATEGORIES.every((category) => /^#[0-9A-F]{6}$/i.test(category.color))).toBe(true);
  });

  it('include income categories and a catch-all', () => {
    expect(DEFAULT_CATEGORIES.filter((category) => category.type === 'income').map((c) => c.id)).toEqual([
      'cat_salary',
      'cat_freelance',
    ]);
    expect(DEFAULT_CATEGORIES.find((category) => category.id === 'cat_other')?.type).toBe('both');
  });
});
