import { z } from 'zod';

import { aiSettingsSchema, DEFAULT_AI_SETTINGS, type AiSettings } from '@/domain/ai/ai-settings';
import { isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { currencySchema, DEFAULT_CURRENCY, type CurrencySetting } from '@/domain/money/currency';
import { currencyHistorySchema, safetyCopySchema, type CurrencyConversion, type SafetyCopy } from '@/domain/money/currency-change';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { cropSchema, type Crop } from '@/domain/receipt/photo-crop';
import { quickAddItemsSchema, type QuickAddItem } from '@/domain/quick-add/quick-add';

export const languageSchema = z.enum(['en', 'bn']);
export const themeModeSchema = z.enum(['system', 'light', 'dark']);
/** `device` follows the phone's calendar (SRS §6.4, D-14). */
export const weekStartSchema = z.enum(['device', 'saturday', 'sunday', 'monday']);

/**
 * What the user had on a calendar date (SRS §6.1, D-25). Signed integer poisha: an overdrawn
 * account starts below zero. Transactions dated before `date` are history and do not move the balance.
 */
export const openingBalanceSchema = z
  .object({
    amountMinor: z.number().int().min(-MAX_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR),
    date: z.string().refine(isValidLocalDate, 'Not a calendar date'),
  })
  .strict();

export type Language = z.infer<typeof languageSchema>;
export type ThemeMode = z.infer<typeof themeModeSchema>;
export type WeekStart = z.infer<typeof weekStartSchema>;
export interface OpeningBalance {
  readonly amountMinor: number;
  readonly date: LocalDate;
}

export interface AppSettings {
  readonly language: Language;
  readonly themeMode: ThemeMode;
  /** When true, receipt photos are not kept once the receipt is saved. */
  readonly deleteReceiptImagesAfterSave: boolean;
  /** Null until the user sets one; the Home card then says "Net", never "Balance". */
  readonly openingBalance: OpeningBalance | null;
  readonly weekStart: WeekStart;
  /** The next income date the user set by hand (SRS §23.3); it wins over the detected one. */
  readonly nextIncomeDate: LocalDate | null;
  /** Weekday of the Pocket Check card, 0 = Sunday (SRS §23.5.2; Friday by default). */
  readonly pocketCheckDay: number;
  /** When the quarterly "Still using it?" check of subscriptions was last answered (SRS §23.5.15). */
  readonly subscriptionsCheckedOn: LocalDate | null;
  /** Helpers, workflows and phone settings for models (D-126 to D-132); device-only. */
  readonly ai: AiSettings;
  /** Dokan / Ghor (SRS §23.5.13): off by default; the entry form then shows the toggle. */
  readonly businessMode: boolean;
  /** The toggle starts on the sphere used last. */
  readonly lastSphere: 'household' | 'business';
  /** The Worth it? card next morning (SRS §23.5.5); it can be turned off. */
  readonly worthItCard: boolean;
  /** Weekday of the weekly story card, 0 = Sunday (SRS §23.5.8; Friday afternoon by default). */
  readonly storyDay: number;
  /** Preset Quick Add items: only the amount changes at entry time (D-194). */
  readonly quickAddItems: QuickAddItem[];
  /** Amounts on the home screen widget (D-199). Off by default and device-only: anyone near the phone can read it. */
  readonly widgetAmounts: boolean;
  /** The ledger's one currency (D-206) and the symbol amounts are shown with (D-204). */
  readonly currency: CurrencySetting;
  /** Past conversions, for the note on older receipts (D-207). */
  readonly currencyHistory: CurrencyConversion[];
  /** The copy "Go back" uses for seven days after a change of currency (D-208). Device-only. */
  readonly currencySafetyCopy: SafetyCopy | null;
  /** What one shopping trip should cost at most (D-238); null until the user sets it. */
  readonly shoppingBudgetMinor: number | null;
  /** The receipt camera's frame as the user left it (D-252); null for the default. Device-only. */
  readonly cameraCrop: Crop | null;
}

export const SETTING_SCHEMAS = {
  language: languageSchema,
  themeMode: themeModeSchema,
  deleteReceiptImagesAfterSave: z.boolean(),
  openingBalance: openingBalanceSchema.nullable(),
  weekStart: weekStartSchema,
  nextIncomeDate: z.string().refine(isValidLocalDate, 'Not a calendar date').nullable(),
  pocketCheckDay: z.number().int().min(0).max(6),
  subscriptionsCheckedOn: z.string().refine(isValidLocalDate, 'Not a calendar date').nullable(),
  ai: aiSettingsSchema,
  businessMode: z.boolean(),
  lastSphere: z.enum(['household', 'business']),
  worthItCard: z.boolean(),
  storyDay: z.number().int().min(0).max(6),
  quickAddItems: quickAddItemsSchema,
  widgetAmounts: z.boolean(),
  currency: currencySchema,
  currencyHistory: currencyHistorySchema,
  currencySafetyCopy: safetyCopySchema.nullable(),
  shoppingBudgetMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR).nullable(),
  cameraCrop: cropSchema.nullable(),
} as const satisfies { [K in keyof AppSettings]: z.ZodType<AppSettings[K]> };

export type SettingKey = keyof typeof SETTING_SCHEMAS;

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_SCHEMAS, key);
}

function pick<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

/**
 * Merges stored values over defaults. Stored values are untrusted: anything that
 * fails validation falls back to the default for that key.
 */
export function resolveSettings(stored: Readonly<Record<string, unknown>>, defaults: AppSettings): AppSettings {
  return {
    language: pick(SETTING_SCHEMAS.language, stored.language, defaults.language),
    themeMode: pick(SETTING_SCHEMAS.themeMode, stored.themeMode, defaults.themeMode),
    deleteReceiptImagesAfterSave: pick(
      SETTING_SCHEMAS.deleteReceiptImagesAfterSave,
      stored.deleteReceiptImagesAfterSave,
      defaults.deleteReceiptImagesAfterSave,
    ),
    openingBalance: pick(SETTING_SCHEMAS.openingBalance, stored.openingBalance, defaults.openingBalance),
    weekStart: pick(SETTING_SCHEMAS.weekStart, stored.weekStart, defaults.weekStart),
    nextIncomeDate: pick(SETTING_SCHEMAS.nextIncomeDate, stored.nextIncomeDate, defaults.nextIncomeDate),
    pocketCheckDay: pick(SETTING_SCHEMAS.pocketCheckDay, stored.pocketCheckDay, defaults.pocketCheckDay),
    subscriptionsCheckedOn: pick(SETTING_SCHEMAS.subscriptionsCheckedOn, stored.subscriptionsCheckedOn, defaults.subscriptionsCheckedOn),
    ai: pick(SETTING_SCHEMAS.ai, stored.ai, defaults.ai),
    businessMode: pick(SETTING_SCHEMAS.businessMode, stored.businessMode, defaults.businessMode),
    lastSphere: pick(SETTING_SCHEMAS.lastSphere, stored.lastSphere, defaults.lastSphere),
    worthItCard: pick(SETTING_SCHEMAS.worthItCard, stored.worthItCard, defaults.worthItCard),
    storyDay: pick(SETTING_SCHEMAS.storyDay, stored.storyDay, defaults.storyDay),
    quickAddItems: pick(SETTING_SCHEMAS.quickAddItems, stored.quickAddItems, defaults.quickAddItems),
    widgetAmounts: pick(SETTING_SCHEMAS.widgetAmounts, stored.widgetAmounts, defaults.widgetAmounts),
    currency: pick(SETTING_SCHEMAS.currency, stored.currency, defaults.currency),
    currencyHistory: pick(SETTING_SCHEMAS.currencyHistory, stored.currencyHistory, defaults.currencyHistory),
    currencySafetyCopy: pick(SETTING_SCHEMAS.currencySafetyCopy, stored.currencySafetyCopy, defaults.currencySafetyCopy),
    shoppingBudgetMinor: pick(SETTING_SCHEMAS.shoppingBudgetMinor, stored.shoppingBudgetMinor, defaults.shoppingBudgetMinor),
    cameraCrop: pick(SETTING_SCHEMAS.cameraCrop, stored.cameraCrop, defaults.cameraCrop),
  };
}

/** Settings before the user changes anything. Only the language depends on the device. */
export function defaultSettings(language: Language): AppSettings {
  return {
    language,
    themeMode: 'system',
    deleteReceiptImagesAfterSave: false,
    openingBalance: null,
    weekStart: 'device',
    nextIncomeDate: null,
    pocketCheckDay: 5,
    subscriptionsCheckedOn: null,
    ai: DEFAULT_AI_SETTINGS,
    businessMode: false,
    lastSphere: 'household',
    worthItCard: true,
    storyDay: 5,
    quickAddItems: [],
    widgetAmounts: false,
    currency: DEFAULT_CURRENCY,
    currencyHistory: [],
    currencySafetyCopy: null,
    shoppingBudgetMinor: null,
    cameraCrop: null,
  };
}
