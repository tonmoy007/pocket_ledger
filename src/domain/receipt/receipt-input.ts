import { z } from 'zod';

import { isValidLocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/** A long receipt is photographed in parts; more than this is almost certainly a mistake. */
export const MAX_RECEIPT_PARTS = 8;
export const MAX_RECEIPT_ITEMS = 500;

const id = z.string().min(1).max(64);
const amount = z.number().int().min(0).max(MAX_AMOUNT_MINOR);
const signedAmount = z.number().int().min(-MAX_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR);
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
