import { z } from 'zod';

/** The app keeps one currency (D-13). Changing it needs conversion of saved amounts and is not built yet (D-204). */
export const DEFAULT_CURRENCY = { code: 'BDT', symbol: '৳' } as const;

/** Offered in Settings, in this order. */
export const SYMBOL_PRESETS = ['৳', 'Tk', 'টাকা', 'BDT'] as const;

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

/** How money is shown. The symbol is only a look: it never changes a saved amount or the currency code. */
export const currencySchema = z.object({ code: z.literal(DEFAULT_CURRENCY.code), symbol: currencySymbolSchema }).strict();

export type CurrencySetting = z.infer<typeof currencySchema>;

/** The symbol as written before the digits: "৳", but "Tk " with a no-break space after a word. */
export function symbolPrefix(symbol: string): string {
  return /[\p{L}\p{M}.]$/u.test(symbol) ? `${symbol}\u00a0` : symbol;
}
