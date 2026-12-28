import { z } from 'zod';

import { isValidLocalDate } from '@/domain/date/local-date';
import { CATEGORY_BANDS, CATEGORY_SOURCES } from '@/domain/lines/detector';
import { ITEM_KINDS } from '@/domain/lines/item-kinds';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/** A long receipt is photographed in parts; more than this is almost certainly a mistake. */
export const MAX_RECEIPT_PARTS = 12;
/** `receipt_items.source_part` holds 1 to 8 (migration 009). Lines from later photos are saved without their place. */
export const MAX_SOURCE_PART = 8;
export const MAX_RECEIPT_ITEMS = 500;

const id = z.string().min(1).max(64);
const amount = z.number().int().min(0).max(MAX_AMOUNT_MINOR);
const signedAmount = z.number().int().min(-MAX_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR);
const fraction = z.number().min(0).max(1);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === null || value.length === 0 ? null : value));

export const receiptItemInputSchema = z.object({
  id,
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive().max(100_000).nullable(),
  unitPriceMinor: amount.nullable(),
  /** As printed or as edited by the user; negative for a line discount. */
  totalMinor: signedAmount,
  /** Taken off on the line itself, when `totalMinor` is still without it (D-300). */
  discountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR).nullable().optional(),
  /** Photo the line was read from, 1 = top, and where on it in fractions (D-100). Absent when typed. */
  sourcePart: z.number().int().min(1).max(MAX_SOURCE_PART).nullable().optional(),
  sourceBox: z
    .object({ left: fraction, top: fraction, right: fraction, bottom: fraction })
    .refine((box) => box.left < box.right && box.top < box.bottom, 'Empty box')
    .nullable()
    .optional(),
  /** The line's category, kind, which layer chose it and whether it was sure (D-105, D-106). */
  categoryId: id.nullable().optional(),
  itemKind: z.enum(ITEM_KINDS).nullable().optional(),
  categorySource: z.enum(CATEGORY_SOURCES).nullable().optional(),
  categoryBand: z.enum(CATEGORY_BANDS).nullable().optional(),
});

export const receiptImageInputSchema = z.object({
  id,
  uri: z.string().min(1).max(2048),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const saveReceiptInputSchema = z.object({
  receiptId: id,
  transactionId: id,
  merchant: optionalText(120),
  receiptDate: z.string().refine(isValidLocalDate, 'Not a calendar date'),
  categoryId: id,
  /** The wallet that paid (D-262). */
  moneyPlaceId: id.nullable().optional(),
  items: z.array(receiptItemInputSchema).max(MAX_RECEIPT_ITEMS),
  subtotalMinor: amount.nullable(),
  taxMinor: amount.nullable(),
  discountMinor: amount.nullable(),
  roundingMinor: signedAmount.nullable(),
  /** The amount that becomes the expense. Always what was printed or what the user typed. */
  totalMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
  /** `completed`: the user reviewed OCR output. `failed`: OCR gave nothing and the user typed it in. */
  ocrStatus: z.enum(['completed', 'failed']),
  rawOcrText: optionalText(200_000),
  images: z.array(receiptImageInputSchema).max(MAX_RECEIPT_PARTS),
});

export type ReceiptItemInput = z.infer<typeof receiptItemInputSchema>;
export type ReceiptImageInput = z.infer<typeof receiptImageInputSchema>;
export type SaveReceiptInput = z.infer<typeof saveReceiptInputSchema>;

/**
 * A scanned receipt attached to an entry already logged (D-94, D-95): the receipt fields without
 * the new entry's id and category (the entry keeps its category), plus the entry, the version the
 * screen read, and the answer on "Which is right?".
 */
export const attachReceiptInputSchema = saveReceiptInputSchema
  .omit({ transactionId: true, categoryId: true, moneyPlaceId: true })
  .extend({
    entryId: id,
    expectedUpdatedAt: z.string().min(1).max(40),
    choice: z.object({ amount: z.enum(['receipts', 'entry']), date: z.enum(['receipt', 'entry']) }),
    /** "Receipt says X · Use it": replace the entry's shop name with the receipt's (D-95). */
    useReceiptMerchant: z.boolean(),
  });

export type AttachReceiptInput = z.infer<typeof attachReceiptInputSchema>;
