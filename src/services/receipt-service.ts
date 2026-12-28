import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createWalletRepository } from '@/db/repositories/wallet-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { toLocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { attachReceiptInputSchema, saveReceiptInputSchema, type SaveReceiptInput } from '@/domain/receipt/receipt-input';
import { compareAttach, entryChangesFor } from '@/domain/receipt-link/compare';
import { changesOf, lockedFields } from '@/domain/transaction/transaction-edit';
import type { NewReceipt } from '@/db/repositories/receipt-repository';
import { removeTypedList } from '@/services/entry-items-service';
import { checkEntryTakes, coveredByLinks, insertLink, ReceiptLinkError } from '@/services/receipt-link-service';
import type { TransactionMatch } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type ReceiptSaveErrorCode = 'INVALID_INPUT' | 'DATE_IN_FUTURE' | 'CATEGORY_NOT_FOUND' | 'WALLET_NOT_FOUND' | 'IMAGE_STORE_FAILED';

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

export interface AttachReceiptResult {
  /** `already_saved`: this receipt id was saved earlier, so nothing was written again. */
  readonly status: 'attached' | 'already_saved';
  readonly receiptId: string;
  readonly transactionId: string;
  /** Pass to the receipt-link service's `undo` within the Undo window (D-97). Null for `already_saved`. */
  readonly undoGroupId: string | null;
}

export interface ReceiptService {
  /** Existing expenses with the same date and amount, so the user can be warned before saving. */
  findPossibleDuplicates(receiptDate: string, totalMinor: number): Promise<TransactionMatch[]>;
  /**
   * Validates a reviewed receipt and writes the receipt, its lines, its photos and the
   * expense in one database transaction. Safe to retry with the same ids.
   */
  save(input: unknown): Promise<SaveReceiptResult>;
  /**
   * Saves a scanned receipt onto an entry already logged (D-94): the receipt, its lines and photos,
   * the link, and the entry changes chosen on "Which is right?" (D-95), as one grouped action.
   * The entry keeps its category. Safe to retry with the same receipt id. Throws
   * `ReceiptLinkError` for a missing, changed or full entry.
   */
  attach(input: unknown): Promise<AttachReceiptResult>;
}

export interface ReceiptServiceDeps {
  readonly db: SqlExecutor;
  readonly imageStore: ReceiptImageStore;
  readonly newId: () => string;
  /** False when the user chose to delete receipt photos after saving. */
  readonly keepImages: () => boolean;
  readonly clock?: Clock;
}

type ReceiptFields = Omit<SaveReceiptInput, 'transactionId' | 'categoryId'>;

function newReceipt(receipt: ReceiptFields, keep: boolean, paths: readonly string[]): NewReceipt {
  return {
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
      ? receipt.images.map((image, index) => ({ id: image.id, path: paths[index] ?? '', width: image.width, height: image.height }))
      : [],
  };
}

export function createReceiptService(deps: ReceiptServiceDeps): ReceiptService {
  const clock = deps.clock ?? systemClock;

  /**
   * Copies the photos into private storage (when kept), runs the write, and cleans up after a
   * failure. Returns null when the receipt id was already saved, without writing.
   */
  async function writeWithImages<T>(receipt: ReceiptFields, write: (keep: boolean, paths: readonly string[]) => Promise<T | null>): Promise<T | null> {
    const captureUris = receipt.images.map((image) => image.uri);
    if (await createReceiptRepository(deps.db).exists(receipt.receiptId)) {
      await deps.imageStore.discard(captureUris);
      return null;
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
    let result: T | null;
    try {
      result = await write(keep, paths);
    } catch (error) {
      if (keep) await deps.imageStore.remove(receipt.receiptId);
      throw error;
    }
    await deps.imageStore.discard(captureUris);
    return result;
  }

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

      const status = await writeWithImages(receipt, (keep, paths) =>
        deps.db.transaction(async (tx) => {
          const receipts = createReceiptRepository(tx);
          if (await receipts.exists(receipt.receiptId)) return null;

          const category = await createCategoryRepository(tx).findActiveById(receipt.categoryId);
          if (!category || category.type === 'income') {
            throw new ReceiptSaveError('CATEGORY_NOT_FOUND', ['categoryId']);
          }
          if (receipt.moneyPlaceId != null && !(await createWalletRepository(tx).isActive(receipt.moneyPlaceId))) {
            throw new ReceiptSaveError('WALLET_NOT_FOUND', ['moneyPlaceId']);
          }

          await receipts.insert(newReceipt(receipt, keep, paths), now);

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
            moneyPlaceId: receipt.moneyPlaceId ?? null,
          };
          await createTransactionRepository(tx).insert(transaction, now);
          const groupId = deps.newId();
          await createActionLogRepository(tx).insert(
            {
              id: deps.newId(),
              entityType: 'transaction',
              entityId: transaction.id,
              actionType: 'create',
              previous: null,
              next: transaction,
              groupId,
            },
            now,
          );
          // Every receipt reaches its entries through links (D-91); the scanned entry holds it whole.
          await insertLink(
            tx,
            { id: deps.newId(), transactionId: transaction.id, receiptId: receipt.receiptId, amountMinor: null },
            groupId,
            deps.newId(),
            now,
          );
          return 'saved' as const;
        }),
      );

      return status === null ? { status: 'already_saved', ...result, savedAt: null } : { status, ...result, savedAt: now };
    },

    async attach(input) {
      const parsed = attachReceiptInputSchema.safeParse(input);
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
      const result = { receiptId: receipt.receiptId, transactionId: receipt.entryId };

      const groupId = await writeWithImages(receipt, (keep, paths) =>
        deps.db.transaction(async (tx) => {
          const receipts = createReceiptRepository(tx);
          if (await receipts.exists(receipt.receiptId)) return null;
          const { entry, links } = await checkEntryTakes(tx, receipt.entryId, receipt.expectedUpdatedAt, null);
          const groupId = deps.newId();
          const logs = createActionLogRepository(tx);
          // The receipt says what was bought, so it takes the place of items typed by hand (D-271).
          await removeTypedList(tx, entry.id, groupId, deps.newId, now);

          await receipts.insert(newReceipt(receipt, keep, paths), now);
          await logs.insert(
            {
              id: deps.newId(),
              entityType: 'receipt',
              entityId: receipt.receiptId,
              actionType: 'create',
              previous: null,
              next: { id: receipt.receiptId, updatedAt: now, deletedAt: null },
              groupId,
            },
            now,
          );

          // "Which is right?" (D-95): a scanned entry keeps its locked amount, and its date, which the
          // sheet does not ask about; the user can still change that date by editing the entry (D-269).
          const comparison = compareAttach({
            entryAmountMinor: entry.amountMinor,
            entryDate: entry.transactionDate,
            coveredBeforeMinor: await coveredByLinks(tx, entry.id),
            newCoveredMinor: receipt.totalMinor,
            receiptDate: receipt.receiptDate,
            firstReceipt: links.length === 0,
          });
          const proposed = entryChangesFor(comparison, receipt.choice, receipt.receiptDate);
          const locked = lockedFields(entry.source);
          const changes = {
            ...changesOf(entry),
            ...(proposed.amountMinor !== undefined && !locked.has('amount') ? { amountMinor: proposed.amountMinor } : {}),
            ...(proposed.transactionDate !== undefined && entry.source !== 'receipt' ? { transactionDate: proposed.transactionDate } : {}),
            ...(receipt.merchant !== null && (entry.merchant === null || receipt.useReceiptMerchant) ? { merchant: receipt.merchant } : {}),
          };
          if (changes.amountMinor > MAX_AMOUNT_MINOR) throw new ReceiptLinkError('OVER_TOTAL');
          const changed =
            changes.amountMinor !== entry.amountMinor ||
            changes.transactionDate !== entry.transactionDate ||
            changes.merchant !== entry.merchant;
          if (changed) {
            const transactions = createTransactionRepository(tx);
            await transactions.update(entry.id, changes, now);
            await logs.insert(
              {
                id: deps.newId(),
                entityType: 'transaction',
                entityId: entry.id,
                actionType: 'update',
                previous: entry,
                next: { ...entry, ...changes, updatedAt: now },
                groupId,
              },
              now,
            );
          }
          await insertLink(tx, { id: deps.newId(), transactionId: entry.id, receiptId: receipt.receiptId, amountMinor: null }, groupId, deps.newId(), now);
          return groupId;
        }),
      );

      return groupId === null ? { status: 'already_saved', ...result, undoGroupId: null } : { status: 'attached', ...result, undoGroupId: groupId };
    },
  };
}
