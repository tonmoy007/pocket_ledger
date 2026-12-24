import { z } from 'zod';

/**
 * Currencies a ledger can be kept in, in the order Settings offers them (D-206). Kuwaiti, Omani and
 * Bahraini money needs three decimals, which stored amounts cannot hold, so those are left out.
 */
export const CURRENCY_CODES = ['BDT', 'INR', 'PKR', 'NPR', 'USD', 'EUR', 'GBP', 'SAR', 'AED', 'QAR', 'MYR', 'SGD', 'CAD', 'AUD', 'JPY'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

interface CurrencyInfo {
  /** Offered in Settings, in this order; the first is the default. */
  readonly symbols: readonly [string, ...string[]];
  /** 1,00,000 (lakh and crore) or 100,000 (million). */
  readonly grouping: 'lakh' | 'thousand';
  /** Amounts are always stored in hundredths; yen are whole, so they are kept as multiples of 100. */
  readonly decimals: 0 | 2;
  /** Taka steps and thresholds are divided by this, so ৳500 becomes $5 (D-206). A rough size, never an exchange rate. */
  readonly stepDivisor: number;
}

export const CURRENCIES: Readonly<Record<CurrencyCode, CurrencyInfo>> = {
  BDT: { symbols: ['৳', 'Tk', 'টাকা', 'BDT'], grouping: 'lakh', decimals: 2, stepDivisor: 1 },
  INR: { symbols: ['₹', 'Rs', 'INR'], grouping: 'lakh', decimals: 2, stepDivisor: 1 },
  PKR: { symbols: ['Rs', 'PKR'], grouping: 'lakh', decimals: 2, stepDivisor: 1 },
  NPR: { symbols: ['Rs', 'NPR'], grouping: 'lakh', decimals: 2, stepDivisor: 1 },
  USD: { symbols: ['$', 'US$', 'USD'], grouping: 'thousand', decimals: 2, stepDivisor: 100 },
  EUR: { symbols: ['€', 'EUR'], grouping: 'thousand', decimals: 2, stepDivisor: 100 },
  GBP: { symbols: ['£', 'GBP'], grouping: 'thousand', decimals: 2, stepDivisor: 100 },
  SAR: { symbols: ['SR', 'SAR'], grouping: 'thousand', decimals: 2, stepDivisor: 20 },
  AED: { symbols: ['AED', 'Dh'], grouping: 'thousand', decimals: 2, stepDivisor: 20 },
  QAR: { symbols: ['QR', 'QAR'], grouping: 'thousand', decimals: 2, stepDivisor: 20 },
  MYR: { symbols: ['RM', 'MYR'], grouping: 'thousand', decimals: 2, stepDivisor: 20 },
  SGD: { symbols: ['S$', '$', 'SGD'], grouping: 'thousand', decimals: 2, stepDivisor: 100 },
  CAD: { symbols: ['C$', '$', 'CAD'], grouping: 'thousand', decimals: 2, stepDivisor: 100 },
  AUD: { symbols: ['A$', '$', 'AUD'], grouping: 'thousand', decimals: 2, stepDivisor: 100 },
  JPY: { symbols: ['¥', 'JPY'], grouping: 'thousand', decimals: 0, stepDivisor: 1 },
};

export const DEFAULT_CURRENCY = { code: 'BDT', symbol: '৳' } as const satisfies { code: CurrencyCode; symbol: string };

export const currencyCodeSchema = z.enum(CURRENCY_CODES);

/** The smallest amount a currency can hold, in stored hundredths. */
export function smallestUnitMinor(code: CurrencyCode): number {
  return CURRENCIES[code].decimals === 0 ? 100 : 1;
}

/** A taka step or threshold at the size that suits `code`. */
export function scaleStep(takaMinor: number, code: CurrencyCode): number {
  return Math.max(1, Math.floor(takaMinor / CURRENCIES[code].stepDivisor));
}

/** Counted in code points, so "টাকা" is 4. Longer text pushes amounts out of narrow rows. */
export const SYMBOL_MAX_LENGTH = 4;

/**
 * Letters and currency signs only, with an optional final dot ("Tk."). No digits, signs, separators,
 * masks or spaces: any of those next to an amount could read as part of the number.
 */
const SYMBOL_PATTERN = /^(?=.*[\p{L}\p{Sc}])[\p{L}\p{M}\p{Sc}]+\.?$/u;

export const currencySymbolSchema = z
  .string()
  .transform((value) => value.trim().normalize('NFC'))
  .refine((value) => [...value].length <= SYMBOL_MAX_LENGTH && SYMBOL_PATTERN.test(value), 'Not a currency symbol');

/** The ledger's one currency and the symbol it is shown with. The symbol is only a look (D-204). */
export const currencySchema = z.object({ code: currencyCodeSchema, symbol: currencySymbolSchema }).strict();

export type CurrencySetting = z.infer<typeof currencySchema>;

/** The symbol as written before the digits: "৳", but "Tk " with a no-break space after a word. */
export function symbolPrefix(symbol: string): string {
  return /[\p{L}\p{M}.]$/u.test(symbol) ? `${symbol}\u00a0` : symbol;
}
