import type { SettingsRepository } from '@/db/repositories/settings-repository';
import { isValidLocalDate, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { AiSettings } from '@/domain/ai/ai-settings';
import type { Crop } from '@/domain/receipt/photo-crop';
import type { QuickAddItem } from '@/domain/quick-add/quick-add';
import {
  defaultSettings,
  openingBalanceSchema,
  resolveSettings,
  SETTING_SCHEMAS,
  type AppSettings,
  type Language,
  type OpeningBalance,
  type ThemeMode,
  type WeekStart,
} from '@/domain/settings/settings';
import { getDeviceLanguage } from '@/localization/device-language';
import { useSettingsStore } from '@/stores/settings-store';
import { systemClock, type Clock } from '@/utils/clock';

export interface SettingsService {
  load(): Promise<AppSettings>;
  setLanguage(language: Language): Promise<void>;
  setThemeMode(themeMode: ThemeMode): Promise<void>;
  setDeleteReceiptImagesAfterSave(enabled: boolean): Promise<void>;
  /**
   * Sets or clears (null) the opening balance. Throws `OpeningBalanceError` for an invalid
   * amount or date, or a date after today: a balance cannot be known for a day still to come.
   */
  setOpeningBalance(value: OpeningBalance | null): Promise<void>;
  setWeekStart(weekStart: WeekStart): Promise<void>;
  /** Sets or clears the hand-set next income date. Refuses an invalid date or one before today. */
  setNextIncomeDate(date: LocalDate | null): Promise<void>;
  setPocketCheckDay(day: number): Promise<void>;
  /** Records that the quarterly subscriptions check was answered today. */
  markSubscriptionsChecked(): Promise<void>;
  /** Replaces the helper and workflow switches (D-126); refuses values the schema does not allow. */
  setAiSettings(ai: AiSettings): Promise<void>;
  /** Dokan / Ghor on or off (SRS §23.5.13). Turning it off changes no entry. */
  setBusinessMode(enabled: boolean): Promise<void>;
  setLastSphere(sphere: 'household' | 'business'): Promise<void>;
  setWorthItCard(enabled: boolean): Promise<void>;
  setStoryDay(day: number): Promise<void>;
  /** Replaces the Quick Add presets (D-194); refuses values the schema does not allow. */
  setQuickAddItems(items: readonly QuickAddItem[]): Promise<void>;
  /** Shows or hides amounts on the home screen widget (D-199). */
  setWidgetAmounts(enabled: boolean): Promise<void>;
  /** Changes only how amounts look (D-204). Refuses text the schema does not allow. */
  setCurrencySymbol(symbol: string): Promise<void>;
  /** Sets or clears the budget of one shopping trip (D-238). */
  setShoppingBudget(amountMinor: number | null): Promise<void>;
  /** Remembers where the user put the receipt camera's frame (D-252). */
  setCameraCrop(crop: Crop): Promise<void>;
}

export class OpeningBalanceError extends Error {
  constructor(readonly code: 'invalid' | 'future_date') {
    super(code === 'invalid' ? 'Opening balance is not valid' : 'Opening balance date is after today');
    this.name = 'OpeningBalanceError';
  }
}

type SettingsStoreApi = Pick<typeof useSettingsStore, 'getState'>;

export function createSettingsService(
  repository: SettingsRepository,
  store: SettingsStoreApi = useSettingsStore,
  clock: Clock = systemClock,
): SettingsService {
  return {
    async load() {
      const stored = await repository.readAll();
      const settings = resolveSettings(stored, defaultSettings(getDeviceLanguage()));
      store.getState().hydrate(settings);
      return settings;
    },
    // Persist first; the UI only reflects the change after the write succeeds.
    async setLanguage(language) {
      await repository.write('language', language);
      store.getState().apply({ language });
    },
    async setThemeMode(themeMode) {
      await repository.write('themeMode', themeMode);
      store.getState().apply({ themeMode });
    },
    async setDeleteReceiptImagesAfterSave(enabled) {
      await repository.write('deleteReceiptImagesAfterSave', enabled);
      store.getState().apply({ deleteReceiptImagesAfterSave: enabled });
    },
    async setOpeningBalance(value) {
      let openingBalance: OpeningBalance | null = null;
      if (value !== null) {
        const parsed = openingBalanceSchema.safeParse(value);
        if (!parsed.success) throw new OpeningBalanceError('invalid');
        if (parsed.data.date > toLocalDate(clock())) throw new OpeningBalanceError('future_date');
        openingBalance = parsed.data;
      }
      await repository.write('openingBalance', openingBalance);
      store.getState().apply({ openingBalance });
    },
    async setWeekStart(weekStart) {
      await repository.write('weekStart', weekStart);
      store.getState().apply({ weekStart });
    },
    async setNextIncomeDate(date) {
      if (date !== null && (!isValidLocalDate(date) || date < toLocalDate(clock()))) {
        throw new RangeError('The next income date must be today or later');
      }
      await repository.write('nextIncomeDate', date);
      store.getState().apply({ nextIncomeDate: date });
    },
    async setPocketCheckDay(day) {
      const parsed = SETTING_SCHEMAS.pocketCheckDay.safeParse(day);
      if (!parsed.success) throw new RangeError('A weekday is 0 to 6');
      await repository.write('pocketCheckDay', parsed.data);
      store.getState().apply({ pocketCheckDay: parsed.data });
    },
    async markSubscriptionsChecked() {
      const today = toLocalDate(clock());
      await repository.write('subscriptionsCheckedOn', today);
      store.getState().apply({ subscriptionsCheckedOn: today });
    },
    async setAiSettings(ai) {
      const parsed = SETTING_SCHEMAS.ai.parse(ai);
      await repository.write('ai', parsed);
      store.getState().apply({ ai: parsed });
    },
    async setBusinessMode(enabled) {
      const parsed = SETTING_SCHEMAS.businessMode.parse(enabled);
      await repository.write('businessMode', parsed);
      store.getState().apply({ businessMode: parsed });
    },
    async setLastSphere(sphere) {
      const parsed = SETTING_SCHEMAS.lastSphere.parse(sphere);
      await repository.write('lastSphere', parsed);
      store.getState().apply({ lastSphere: parsed });
    },
    async setWorthItCard(enabled) {
      const parsed = SETTING_SCHEMAS.worthItCard.parse(enabled);
      await repository.write('worthItCard', parsed);
      store.getState().apply({ worthItCard: parsed });
    },
    async setStoryDay(day) {
      const parsed = SETTING_SCHEMAS.storyDay.safeParse(day);
      if (!parsed.success) throw new RangeError('A weekday is 0 to 6');
      await repository.write('storyDay', parsed.data);
      store.getState().apply({ storyDay: parsed.data });
    },
    async setQuickAddItems(items) {
      const parsed = SETTING_SCHEMAS.quickAddItems.parse(items);
      await repository.write('quickAddItems', parsed);
      store.getState().apply({ quickAddItems: parsed });
    },
    async setWidgetAmounts(enabled) {
      const parsed = SETTING_SCHEMAS.widgetAmounts.parse(enabled);
      await repository.write('widgetAmounts', parsed);
      store.getState().apply({ widgetAmounts: parsed });
    },
    async setCurrencySymbol(symbol) {
      const parsed = SETTING_SCHEMAS.currency.parse({ ...store.getState().currency, symbol });
      await repository.write('currency', parsed);
      store.getState().apply({ currency: parsed });
    },
    async setShoppingBudget(amountMinor) {
      const parsed = SETTING_SCHEMAS.shoppingBudgetMinor.parse(amountMinor);
      await repository.write('shoppingBudgetMinor', parsed);
      store.getState().apply({ shoppingBudgetMinor: parsed });
    },
    async setCameraCrop(crop) {
      const parsed = SETTING_SCHEMAS.cameraCrop.parse(crop);
      await repository.write('cameraCrop', parsed);
      store.getState().apply({ cameraCrop: parsed });
    },
  };
}
