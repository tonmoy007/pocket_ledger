import { z } from 'zod';

import { currencyCodeSchema, currencySchema, type CurrencyCode } from './currency';

/** What a change of currency does with the amounts already saved (D-207). */
export const CHANGE_KINDS = ['convert', 'relabel', 'start_fresh'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** Days the safety copy, and with it "Go back", is kept. */
export const SAFETY_COPY_DAYS = 7;
export const CURRENCY_HISTORY_LIMIT = 20;

/** The two places a safety copy can be in: a new one is written beside the old one, then replaces it. */
export const SAFETY_SLOTS = ['a', 'b'] as const;
export type SafetySlot = (typeof SAFETY_SLOTS)[number];

const instant = z.iso.datetime();

/**
 * The encrypted copy made just before the last change. Only on this phone: its key is in the phone's
 * secure storage, and neither goes into a backup.
 */
export const safetyCopySchema = z
  .object({
    slot: z.enum(SAFETY_SLOTS),
    kind: z.enum(CHANGE_KINDS),
    from: currencySchema,
    at: instant,
    expiresAt: instant,
    /** Receipts erased by "Start fresh": their photos go when the copy does. */
    erasedReceiptIds: z.array(z.string().min(1).max(64)),
  })
  .strict();
export type SafetyCopy = z.infer<typeof safetyCopySchema>;

/** Past conversions, newest last, so a receipt from before one can say what its paper shows. */
export const currencyHistorySchema = z
  .array(
    z
      .object({
        at: instant,
        from: currencyCodeSchema,
        to: currencyCodeSchema,
        direction: z.enum(['per_new', 'per_old']),
        rate: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/),
      })
      .strict(),
  )
  .max(CURRENCY_HISTORY_LIMIT);
export type CurrencyConversion = z.infer<typeof currencyHistorySchema>[number];

/** The conversions a saved receipt has been through, oldest first. */
export function conversionsSince(history: readonly CurrencyConversion[], savedAt: string): CurrencyConversion[] {
  return history.filter((conversion) => conversion.at > savedAt);
}

/** The two sides of a rate as shown: "1 USD = 122.50 BDT". */
export function rateSides(change: { readonly from: CurrencyCode; readonly to: CurrencyCode; readonly direction: 'per_new' | 'per_old' }): { readonly one: CurrencyCode; readonly other: CurrencyCode } {
  return change.direction === 'per_new' ? { one: change.to, other: change.from } : { one: change.from, other: change.to };
}
