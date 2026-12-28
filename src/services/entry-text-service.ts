import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { PastEntryText } from '@/domain/transaction/past-texts';
import type { TransactionType } from '@/domain/transaction/transaction';

/** How many earlier entries the suggestions look at. */
const PAST_ENTRIES = 3_000;

/** What earlier entries say about payees and what entries were for (D-275). Read only. */
export interface EntryTextService {
  /** Newest first. */
  past(type: TransactionType): Promise<readonly PastEntryText[]>;
}

export function createEntryTextService(db: SqlExecutor): EntryTextService {
  return { past: (type) => createTransactionRepository(db).pastTexts(type, PAST_ENTRIES) };
}
