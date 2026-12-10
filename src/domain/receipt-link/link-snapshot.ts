import { z } from 'zod';

/** A link row as written to the action log, for grouped undo (D-97). */
export const receiptLinkSnapshotSchema = z.object({
  id: z.string().min(1),
  transactionId: z.string().min(1),
  receiptId: z.string().min(1),
  amountMinor: z.number().int().positive().nullable(),
  updatedAt: z.string().min(1),
  deletedAt: z.string().nullable(),
});

export type ReceiptLinkSnapshot = z.infer<typeof receiptLinkSnapshotSchema>;

/** A receipt's delete state as written to the action log. */
export const receiptStateSnapshotSchema = z.object({
  id: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().nullable(),
});

export type ReceiptStateSnapshot = z.infer<typeof receiptStateSnapshotSchema>;
