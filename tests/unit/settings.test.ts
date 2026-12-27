import type { SettingsRepository } from '@/db/repositories/settings-repository';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { evaluateOpeningBalance, openingBalanceForm } from '@/domain/settings/opening-balance-form';
import { defaultSettings, resolveSettings } from '@/domain/settings/settings';
import { OpeningBalanceError, createSettingsService } from '@/services/settings-service';
import { useSettingsStore } from '@/stores/settings-store';

const DEFAULTS = defaultSettings('en');
const NOW = new Date(2026, 11, 9, 10, 0, 0);

describe('resolveSettings', () => {
  it('uses valid stored values', () => {
    const stored = {
      language: 'bn',
      themeMode: 'dark',
      deleteReceiptImagesAfterSave: true,
      openingBalance: { amountMinor: -25_050, date: '2026-12-01' },
      currency: { code: 'BDT', symbol: 'Tk' },
      currencyHistory: [{ at: '2026-12-10T06:00:00.000Z', from: 'BDT', to: 'USD', direction: 'per_new', rate: '122.5' }],
      currencySafetyCopy: {
        slot: 'a',
        kind: 'convert',
        from: { code: 'BDT', symbol: 'Tk' },
        at: '2026-12-10T06:00:00.000Z',
        expiresAt: '2026-12-17T06:00:00.000Z',
        erasedReceiptIds: [],
      },
      weekStart: 'saturday',
      nextIncomeDate: '2027-01-01',
      pocketCheckDay: 6,
      subscriptionsCheckedOn: '2026-11-01',
      businessMode: true,
      lastSphere: 'business',
      worthItCard: false,
      storyDay: 0,
      quickAddItems: [
        {
          id: 'quick_lunch',
          name: 'Lunch',
          type: 'expense',
          categoryId: 'cat_food',
          defaultAmountMinor: 15_000,
          description: null,
          notes: null,
        },
      ],
      widgetAmounts: true,
      ai: { helpersOn: false, helpers: { shop_reader: { on: false, mode: 'rules_only' } }, workflows: { bills_check: false }, batteryCutoff: 30, showPhoneDetails: true },
      shoppingBudgetMinor: 200_000,
      cameraCrop: { top: 0.1, bottom: 0.6 },
    };
    expect(resolveSettings(stored, DEFAULTS)).toEqual(stored);
  });

  it('falls back per key for invalid or missing values', () => {
    expect(resolveSettings({ language: 'fr', themeMode: 42, deleteReceiptImagesAfterSave: 'yes' }, DEFAULTS)).toEqual(DEFAULTS);
    for (const openingBalance of [
      { amountMinor: 1.5, date: '2026-12-01' },
      { amountMinor: 100, date: '2026-02-30' },
      { amountMinor: 100, date: '2026-12-01', extra: true },
      { amountMinor: 100_000_000_000, date: '2026-12-01' },
      '100',
    ]) {
      expect(resolveSettings({ openingBalance }, DEFAULTS).openingBalance).toBeNull();
    }
    expect(resolveSettings({ weekStart: 'friday' }, DEFAULTS).weekStart).toBe('device');
    expect(resolveSettings({ ai: { ...DEFAULTS.ai, batteryCutoff: 13 } }, DEFAULTS).ai).toEqual(DEFAULTS.ai);
    expect(resolveSettings({}, DEFAULTS)).toEqual(DEFAULTS);
    expect(resolveSettings({ businessMode: 'yes', lastSphere: 'office', worthItCard: 1, storyDay: 7 }, DEFAULTS)).toEqual(DEFAULTS);
    expect(resolveSettings({ quickAddItems: [{ id: 'quick_bad', name: 'Bad', type: 'expense', categoryId: 'cat_food', defaultAmountMinor: 0, description: null, notes: null }] }, DEFAULTS).quickAddItems).toEqual([]);
    expect(resolveSettings({ quickAddItems: 'lunch' }, DEFAULTS).quickAddItems).toEqual([]);
    expect(DEFAULTS).toMatchObject({ businessMode: false, lastSphere: 'household', worthItCard: true, storyDay: 5, quickAddItems: [], widgetAmounts: false });
    expect(resolveSettings({ cameraCrop: { top: 0.5, bottom: 0.55 } }, DEFAULTS).cameraCrop).toBeNull();
    expect(resolveSettings({ widgetAmounts: 'yes' }, DEFAULTS).widgetAmounts).toBe(false);
  });
});

describe('settings service', () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...defaultSettings('en'), hydrated: false });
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

describe('opening balance setting', () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...defaultSettings('en'), hydrated: true });
  });

  function recordingRepository(writes: unknown[][]): SettingsRepository {
    return {
      readAll: async () => ({}),
      write: async (key, value) => {
        writes.push([key, value]);
      },
    };
  }

  it('saves, then shows, a valid opening balance; zero and negative amounts are allowed', async () => {
    const writes: unknown[][] = [];
    const service = createSettingsService(recordingRepository(writes), useSettingsStore, () => NOW);
    for (const amountMinor of [500_000, 0, -1_250]) {
      await service.setOpeningBalance({ amountMinor, date: '2026-12-09' });
      expect(useSettingsStore.getState().openingBalance).toEqual({ amountMinor, date: '2026-12-09' });
    }
    await service.setOpeningBalance(null);
    expect(useSettingsStore.getState().openingBalance).toBeNull();
    expect(writes[writes.length - 1]).toEqual(['openingBalance', null]);
  });

  it('refuses a date after today or an invalid value, and writes nothing', async () => {
    const writes: unknown[][] = [];
    const service = createSettingsService(recordingRepository(writes), useSettingsStore, () => NOW);
    await expect(service.setOpeningBalance({ amountMinor: 100, date: '2026-12-10' })).rejects.toEqual(
      new OpeningBalanceError('future_date'),
    );
    await expect(service.setOpeningBalance({ amountMinor: 10.5, date: '2026-12-01' })).rejects.toBeInstanceOf(
      OpeningBalanceError,
    );
    await expect(service.setOpeningBalance({ amountMinor: 100, date: '9 Dec' })).rejects.toBeInstanceOf(OpeningBalanceError);
    expect(writes).toEqual([]);
    expect(useSettingsStore.getState().openingBalance).toBeNull();
  });

  it('keeps the old value when the write fails', async () => {
    const service = createSettingsService(
      { readAll: async () => ({}), write: () => Promise.reject(new Error('disk full')) },
      useSettingsStore,
      () => NOW,
    );
    await expect(service.setOpeningBalance({ amountMinor: 100, date: '2026-12-01' })).rejects.toThrow('disk full');
    await expect(service.setWeekStart('monday')).rejects.toThrow('disk full');
    expect(useSettingsStore.getState()).toMatchObject({ openingBalance: null, weekStart: 'device' });
  });

  it('evaluates the form: amounts as typed, dates up to today', () => {
    const today = '2026-12-09';
    expect(openingBalanceForm(null, today)).toEqual({ amount: '', date: today });
    expect(openingBalanceForm({ amountMinor: -500_050, date: '2026-11-30' }, today)).toEqual({
      amount: '-5000.50',
      date: '2026-11-30',
    });
    expect(evaluateOpeningBalance({ amount: '৳ ১,২০,০০০.৫০', date: today }, today)).toEqual({
      ok: true,
      value: { amountMinor: 12_000_050, date: today },
    });
    expect(evaluateOpeningBalance({ amount: '0', date: ' 2026-01-01 ' }, today)).toEqual({
      ok: true,
      value: { amountMinor: 0, date: '2026-01-01' },
    });
    const problems = (amount: string, date: string) => {
      const result = evaluateOpeningBalance({ amount, date }, today);
      return result.ok ? [] : [...result.problems].sort();
    };
    expect(problems('', today)).toEqual(['amount_invalid']);
    expect(problems('12.345', today)).toEqual(['amount_invalid']);
    expect(problems('100', '2026-12-10')).toEqual(['date_future']);
    expect(problems('abc', '2026-13-01')).toEqual(['amount_invalid', 'date_invalid']);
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

describe('habit loop settings (session 8)', () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...defaultSettings('en'), hydrated: false });
  });

  it('saves business mode, the last sphere, the Worth it card and the story day, then updates the store', async () => {
    const writes: [string, unknown][] = [];
    const service = createSettingsService({
      readAll: async () => ({}),
      write: async (key, value) => {
        writes.push([key, value]);
      },
    });
    await service.setBusinessMode(true);
    await service.setLastSphere('business');
    await service.setWorthItCard(false);
    await service.setStoryDay(0);
    expect(writes).toEqual([
      ['businessMode', true],
      ['lastSphere', 'business'],
      ['worthItCard', false],
      ['storyDay', 0],
    ]);
    expect(useSettingsStore.getState()).toMatchObject({ businessMode: true, lastSphere: 'business', worthItCard: false, storyDay: 0 });
  });

  it('refuses a story day outside the week', async () => {
    const service = createSettingsService({ readAll: async () => ({}), write: async () => undefined });
    await expect(service.setStoryDay(7)).rejects.toThrow(RangeError);
    expect(useSettingsStore.getState().storyDay).toBe(5);
  });
});
