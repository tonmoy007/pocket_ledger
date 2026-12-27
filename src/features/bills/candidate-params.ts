import { z } from 'zod';

import { isValidLocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import type { BillCandidate } from '@/domain/recurring/detection';
import { frequencySchema } from '@/domain/recurring/schedule';
import type { TransactionType } from '@/domain/transaction/transaction';

/**
 * Route parameters that open the bill editor prefilled from a suggestion, or from an entry ("Repeat this"). Route parameters are
 * untrusted text: they are parsed here and dropped when they do not parse (D-78).
 */
const single = (value: unknown) => (Array.isArray(value) ? value[0] : value);

const prefillSchema = z.object({
  type: z.enum(['expense', 'income']).optional(),
  from: z.literal('entry').optional(),
  lastDate: z.string().refine(isValidLocalDate).optional(),
  name: z.string().max(60).optional(),
  amountMinor: z.coerce.number().int().positive().max(MAX_AMOUNT_MINOR).optional(),
  merchant: z.string().max(100).optional(),
  categoryId: z.string().min(1).max(64).optional(),
  frequency: frequencySchema.optional(),
  nextDueDate: z.string().refine(isValidLocalDate).optional(),
  isVariable: z.enum(['1', '0']).optional(),
});

export interface BillPrefill {
  readonly type?: TransactionType;
  /** Set when an entry was chosen to repeat, rather than something the app found. */
  readonly from?: 'entry';
  /** The day that entry happened: the next date follows from it while the user has not picked one. */
  readonly lastDate?: string;
  readonly name?: string;
  readonly amountMinor?: number;
  readonly merchant?: string;
  readonly categoryId?: string;
  readonly frequency?: z.infer<typeof frequencySchema>;
  readonly nextDueDate?: string;
  readonly isVariable?: boolean;
}

export function candidateToParams(candidate: BillCandidate, name: string): Record<string, string> {
  const params: Record<string, string> = {
    name: name.slice(0, 60),
    amountMinor: String(candidate.typicalAmountMinor),
    frequency: candidate.frequency,
    nextDueDate: candidate.nextEstimated,
    isVariable: candidate.isVariable ? '1' : '0',
  };
  if (candidate.merchant !== null) params.merchant = candidate.merchant.slice(0, 100);
  if (candidate.categoryId !== null) params.categoryId = candidate.categoryId;
  return params;
}

export function parsePrefill(params: Record<string, unknown>): BillPrefill | null {
  const raw = Object.fromEntries(Object.entries(params).map(([key, value]) => [key, single(value)]));
  if (raw.prefill !== '1') return null;
  const parsed = prefillSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { isVariable, ...rest } = parsed.data;
  return { ...rest, ...(isVariable === undefined ? {} : { isVariable: isVariable === '1' }) };
}
