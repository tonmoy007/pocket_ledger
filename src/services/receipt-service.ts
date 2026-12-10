import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { toLocalDate } from '@/domain/date/local-date';
import { saveReceiptInputSchema } from '@/domain/receipt/receipt-input';
import type { TransactionMatch } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type ReceiptSaveErrorCode = 'INVALID_INPUT' | 'DATE_IN_FUTURE' | 'CATEGORY_NOT_FOUND' | 'IMAGE_STORE_FAILED';

/** Messages are for diagnostics and never contain receipt content. */
export class ReceiptSaveError extends Error {
  readonly code: ReceiptSaveErrorCode;
  /** Paths of the invalid fields, for `INVALID_INPUT`. */
  readonly fields: readonly string[];

  constructor(code: ReceiptSaveErrorCode, fields: readonly string[] = [], options?: { cause?: unknown }) {
    super(`Receipt could not be saved: ${code}`, options);
    this.name = 'ReceiptSaveError';
    this.code = code;
    this.fields = fields;
  }
}

/** Private storage for receipt photos. Implemented with expo-file-system on device. */
export interface ReceiptImageStore {
  /** Copies the photos into private storage. Returns one path per photo, relative to the document directory. */
  persist(receiptId: string, uris: readonly string[]): Promise<string[]>;
  /** Removes everything stored for a receipt. Never throws. */
  remove(receiptId: string): Promise<void>;
  /** Deletes temporary capture files. Never throws. */
  discard(uris: readonly string[]): Promise<void>;
}

export interface SaveReceiptResult {
  /** `already_saved`: this receipt id was saved earlier, so nothing was written again. */
  readonly status: 'saved' | 'already_saved';
  readonly receiptId: string;
  readonly transactionId: string;
  /** The expense's `updated_at` after this save, so it can be deleted again at once (undo). Null for `already_saved`. */
  readonly savedAt: string | null;
}

export interface ReceiptService {
  /** Existing expenses with the same date and amount, so the user can be warned before saving. */
  findPossibleDuplicates(receiptDate: string, totalMinor: number): Promise<TransactionMatch[]>;
  /**
   * Validates a reviewed receipt and writes the receipt, its lines, its photos and the
   * expense in one database transaction. Safe to retry with the same ids.
   */
  save(input: unknown): Promise<SaveReceiptResult>;
}

export interface ReceiptServiceDeps {
  readonly db: SqlExecutor;
  readonly imageStore: ReceiptImageStore;
  readonly newId: () => string;
  /** False when the user chose to delete receipt photos after saving. */
  readonly keepImages: () => boolean;
  readonly clock?: Clock;
}

export function createReceiptService(deps: ReceiptServiceDeps): ReceiptService {
  const clock = deps.clock ?? systemClock;

  return {
    findPossibleDuplicates(receiptDate, totalMinor) {
      return createTransactionRepository(deps.db).findByDateAndAmount(receiptDate, totalMinor, 'expense');
    },

    async save(input) {
      const parsed = saveReceiptInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new ReceiptSaveError(
          'INVALID_INPUT',
          parsed.error.issues.map((issue) => issue.path.join('.')),
        );
      }
      const receipt = parsed.data;
      const instant = clock();
      if (receipt.receiptDate > toLocalDate(instant)) {
        throw new ReceiptSaveError('DATE_IN_FUTURE', ['receiptDate']);
      }
      const now = toUtcTimestamp(instant);
      const result = { receiptId: receipt.receiptId, transactionId: receipt.transactionId };
      const captureUris = receipt.images.map((image) => image.uri);

      if (await createReceiptRepository(deps.db).exists(receipt.receiptId)) {
        await deps.imageStore.discard(captureUris);
        return { status: 'already_saved', ...result, savedAt: null };
      }

      const keep = deps.keepImages() && receipt.images.length > 0;
      let paths: string[] = [];
      if (keep) {
        try {
          paths = await deps.imageStore.persist(receipt.receiptId, captureUris);
          if (paths.length !== receipt.images.length) throw new Error('Stored image count does not match');
        } catch (cause) {
          await deps.imageStore.remove(receipt.receiptId);
          throw new ReceiptSaveError('IMAGE_STORE_FAILED', [], { cause });
        }
      }

      let status: SaveReceiptResult['status'];
      try {
        status = await deps.db.transaction(async (tx) => {
          const receipts = createReceiptRepository(tx);
          if (await receipts.exists(receipt.receiptId)) return 'already_saved';

          const category = await createCategoryRepository(tx).findActiveById(receipt.categoryId);
          if (!category || category.type === 'income') {
            throw new ReceiptSaveError('CATEGORY_NOT_FOUND', ['categoryId']);
          }

          await receipts.insert(
            {
              id: receipt.receiptId,
              merchant: receipt.merchant,
              receiptDate: receipt.receiptDate,
              subtotalMinor: receipt.subtotalMinor,
              taxMinor: receipt.taxMinor,
              discountMinor: receipt.discountMinor,
              roundingMinor: receipt.roundingMinor,
              totalMinor: receipt.totalMinor,
              rawOcrText: receipt.rawOcrText,
              ocrStatus: receipt.ocrStatus,
              partCount: receipt.images.length,
              items: receipt.items,
              images: keep
                ? receipt.images.map((image, index) => ({
                    id: image.id,
                    path: paths[index] ?? '',
                    width: image.width,
                    height: image.height,
                  }))
                : [],
            },
            now,
          );

          const transaction = {
            id: receipt.transactionId,
            type: 'expense' as const,
            amountMinor: receipt.totalMinor,
            categoryId: receipt.categoryId,
            merchant: receipt.merchant,
            description: null,
            notes: null,
            transactionDate: receipt.receiptDate,
            source: 'receipt' as const,
            receiptId: receipt.receiptId,
          };
          await createTransactionRepository(tx).insert(transaction, now);
          await createActionLogRepository(tx).insert(
            {
              id: deps.newId(),
              entityType: 'transaction',
              entityId: transaction.id,
              actionType: 'create',
              previous: null,
              next: transaction,
            },
            now,
          );
          return 'saved';
        });
      } catch (error) {
        if (keep) await deps.imageStore.remove(receipt.receiptId);
        throw error;
      }

      await deps.imageStore.discard(captureUris);
      return { status, ...result, savedAt: status === 'saved' ? now : null };
    },
  };
}
