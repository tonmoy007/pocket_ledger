import { z } from 'zod';

import { createActionLogRepository, type ActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import {
  createReceiptLinkRepository,
  type LinkCandidateRow,
  type ShopItemRow,
  type ShopMonthRow,
} from '@/db/repositories/receipt-link-repository';
import { createReceiptRepository, type ReceiptFacts } from '@/db/repositories/receipt-repository';
import { createShoppingRepository } from '@/db/repositories/shopping-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { addDays, isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { candidateWindow, rankCandidates, type AttachCandidate } from '@/domain/receipt-link/candidates';
import {
  canTakeReceipt,
  checkReceiptLinks,
  coveredMinor,
  linkAmountSchema,
  MAX_ENTRIES_PER_RECEIPT,
  MAX_RECEIPTS_PER_ENTRY,
} from '@/domain/receipt-link/link-rules';
import {
  receiptLinkSnapshotSchema,
  receiptStateSnapshotSchema,
  type ReceiptLinkSnapshot,
} from '@/domain/receipt-link/link-snapshot';
import { changesOf, transactionSnapshotSchema, type TransactionSnapshot } from '@/domain/transaction/transaction-edit';
import type { LinkedReceipt, NewTransaction, ReceiptDetail } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type ReceiptLinkErrorCode =
  | 'INVALID_INPUT'
  /** The entry or the receipt does not exist or was deleted. */
  | 'NOT_FOUND'
  /** The entry or link changed after the screen read it; reload first. */
  | 'CHANGED_ELSEWHERE'
  /** Income and Pocket Check entries take no receipts (D-92). */
  | 'CANNOT_TAKE_RECEIPT'
  | 'ALREADY_LINKED'
  /** The entry already holds 10 receipts (D-92). */
  | 'TOO_MANY_RECEIPTS'
  /** The receipt already feeds 10 entries (D-92). */
  | 'TOO_MANY_ENTRIES'
  /** The links would cover more than the receipt total (D-93). */
  | 'OVER_TOTAL'
  /** An old receipt without a total can only belong to one entry. */
  | 'NO_TOTAL'
  /** Split parts do not add up to the total, or a part is invalid (D-96). */
  | 'SPLIT_INVALID'
  /** Only a receipt held by this one entry can be split. */
  | 'SHARED_RECEIPT'
  | 'CATEGORY_NOT_FOUND'
  /** Something happened after this action, or the group is unreadable. Nothing was changed. */
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain amounts or names. */
export class ReceiptLinkError extends Error {
  readonly code: ReceiptLinkErrorCode;

  constructor(code: ReceiptLinkErrorCode) {
    super(`Receipt link failed: ${code}`);
    this.name = 'ReceiptLinkError';
    this.code = code;
  }
}

const id = z.string().min(1).max(64);

export const linkReceiptInputSchema = z
  .object({
    transactionId: id,
    expectedUpdatedAt: z.string().min(1).max(40),
    receiptId: id,
    /** The part of the receipt this entry covers; null only for a receipt nothing else holds. */
    amountMinor: linkAmountSchema.nullable(),
  })
  .strict();

export const splitReceiptInputSchema = z
  .object({
    receiptId: id,
    /** The entry being split. It becomes the first part and keeps its id (D-96). */
    entryId: id,
    expectedUpdatedAt: z.string().min(1).max(40),
    parts: z
      .array(
        z
          .object({
            categoryId: id,
            amountMinor: linkAmountSchema,
            /** Point this part at an entry already logged instead of making a new one. */
            existingEntryId: id.nullable(),
          })
          .strict(),
      )
      .min(2)
      .max(MAX_ENTRIES_PER_RECEIPT),
  })
  .strict();

export type LinkReceiptInput = z.infer<typeof linkReceiptInputSchema>;
export type SplitReceiptInput = z.infer<typeof splitReceiptInputSchema>;

export interface ReceiptLinkResult {
  /** Pass to `undo` within the Undo window (D-97). */
  readonly undoGroupId: string;
}

export interface SplitReceiptResult extends ReceiptLinkResult {
  /** Entry ids of the parts, in the order given; the first is the split entry. */
  readonly entryIds: readonly string[];
}

/** One entry holding a receipt, for the receipt screen and the "Link" sheet. */
export interface ReceiptHolder {
  readonly linkId: string;
  readonly transactionId: string;
  readonly amountMinor: number;
  readonly linkAmountMinor: number | null;
  readonly categoryId: string | null;
  readonly merchant: string | null;
  readonly transactionDate: LocalDate;
  readonly origin: boolean;
}

/** One receipt with the entries holding it, for the receipt screen (Flow D). */
export interface ReceiptView {
  readonly receipt: ReceiptDetail;
  readonly holders: readonly ReceiptHolder[];
  /** The shop it groups under (D-102); null without a shop name. */
  readonly merchantKey: string | null;
}

/** Shop sheet (D-102): money from entries, "what you buy" from receipt lines. */
export interface ShopSummary {
  readonly months: readonly ShopMonthRow[];
  readonly items: readonly ShopItemRow[];
  readonly from: LocalDate;
  readonly to: LocalDate;
}

export const SHOP_MONTHS = 6;
export const SHOP_ITEM_DAYS = 90;

export interface CandidateQuery {
  readonly receiptDate: LocalDate;
  readonly totalMinor: number;
  readonly merchant: string | null;
  /** Entries that already hold the receipt, left out. */
  readonly excludeIds?: readonly string[];
}

export interface ReceiptLinkService {
  /** Live receipts of an entry with what each covers (D-91). */
  listForEntry(transactionId: string): Promise<LinkedReceipt[]>;
  /** A receipt (live or deleted) with its holders; null when missing. */
  getReceipt(receiptId: string): Promise<ReceiptView | null>;
  /** The last six months at a shop, and what is bought there in the last 90 days. */
  shopSummary(merchantKey: string, today: LocalDate): Promise<ShopSummary>;
  /** Live entries holding a receipt, oldest link first. */
  listHolders(receiptId: string): Promise<ReceiptHolder[]>;
  /** "Already logged this?": up to three expenses a scanned receipt may belong to (D-94). */
  findCandidates(query: CandidateQuery): Promise<AttachCandidate<LinkCandidateRow>[]>;
  /** Links a saved receipt to another entry for part of its total (D-91, D-93). Grouped undo. */
  link(input: unknown): Promise<ReceiptLinkResult>;
  /** Removes a link; the receipt is deleted only when its last link goes (D-97). */
  unlink(linkId: string, expectedUpdatedAt: string): Promise<ReceiptLinkResult>;
  /** Splits a receipt held by one entry into entries per category (D-96). */
  split(input: unknown): Promise<SplitReceiptResult>;
  /** Undoes a link, unlink, attach or split while nothing touched its rows since (D-48, D-97). */
  undo(groupId: string): Promise<void>;
}

export interface ReceiptLinkServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

/** Live receipts of an entry with what each covers. Shared by the ledger reads. */
export async function loadLinkedReceipts(db: SqlExecutor, transactionId: string): Promise<LinkedReceipt[]> {
  const links = createReceiptLinkRepository(db);
  const receipts = createReceiptRepository(db);
  const origin = (await createTransactionRepository(db).findSnapshot(transactionId))?.receiptId ?? null;
  const result: LinkedReceipt[] = [];
  for (const link of await links.listForTransaction(transactionId)) {
    const detail = await receipts.findDetail(link.receiptId);
    if (detail === null || detail.deletedAt !== null) continue;
    const holders = await links.listForReceipt(link.receiptId);
    result.push({
      ...detail,
      linkId: link.id,
      linkUpdatedAt: link.updatedAt,
      linkAmountMinor: link.amountMinor,
      coveredMinor: coveredMinor(link, detail.totalMinor),
      sharedWith: holders.filter((holder) => holder.transactionId !== transactionId).length,
      origin: origin === link.receiptId,
    });
  }
  return result;
}

/** Writes a link with its grouped log entry. */
export async function insertLink(
  tx: SqlExecutor,
  link: { id: string; transactionId: string; receiptId: string; amountMinor: number | null },
  groupId: string,
  logId: string,
  now: string,
): Promise<void> {
  await createReceiptLinkRepository(tx).insert(link, now);
  const next: ReceiptLinkSnapshot = { ...link, updatedAt: now, deletedAt: null };
  await createActionLogRepository(tx).insert(
    { id: logId, entityType: 'receipt_link', entityId: link.id, actionType: 'create', previous: null, next, groupId },
    now,
  );
}

/** Soft-deletes the live links of an entry being deleted, and each receipt whose last link this was. */
export async function deleteLinksOfEntry(tx: SqlExecutor, transactionId: string, groupId: string, newId: () => string, now: string): Promise<void> {
  const links = createReceiptLinkRepository(tx);
  for (const link of await links.listForTransaction(transactionId)) {
    await removeLink(tx, link, groupId, newId, now);
  }
}

async function removeLink(tx: SqlExecutor, link: ReceiptLinkSnapshot, groupId: string, newId: () => string, now: string): Promise<void> {
  const links = createReceiptLinkRepository(tx);
  const logs = createActionLogRepository(tx);
  await links.setDeleted(link.id, now, now);
  await logs.insert(
    {
      id: newId(),
      entityType: 'receipt_link',
      entityId: link.id,
      actionType: 'delete',
      previous: link,
      next: { ...link, updatedAt: now, deletedAt: now },
      groupId,
    },
    now,
  );
  const left = (await links.listForReceipt(link.receiptId)).filter((other) => other.transactionId !== link.transactionId);
  if (left.length > 0) return;
  const receipts = createReceiptRepository(tx);
  const facts = await receipts.findFacts(link.receiptId);
  if (facts === null || facts.deletedAt !== null) return;
  await receipts.setDeleted(facts.id, now, now);
  await logs.insert(
    {
      id: newId(),
      entityType: 'receipt',
      entityId: facts.id,
      actionType: 'delete',
      previous: { id: facts.id, updatedAt: facts.updatedAt, deletedAt: null },
      next: { id: facts.id, updatedAt: now, deletedAt: now },
      groupId,
    },
    now,
  );
}

/**
 * Restores what an entry's delete group took away with it: its links and the receipts whose last
 * link went. Called by the entry's undo, after the entry itself is live again.
 */
export async function restoreLinksOfGroup(tx: SqlExecutor, groupId: string, now: string): Promise<void> {
  const links = createReceiptLinkRepository(tx);
  const receipts = createReceiptRepository(tx);
  for (const entry of await createActionLogRepository(tx).listGroup(groupId)) {
    if (entry.actionType !== 'delete') continue;
    if (entry.entityType === 'receipt_link') {
      const current = await links.findById(entry.entityId);
      if (current === null || current.deletedAt === null) continue;
      // A pair can be linked again later; then the old link stays removed.
      if ((await links.findLive(current.transactionId, current.receiptId)) !== null) continue;
      await links.setDeleted(current.id, null, now);
    } else if (entry.entityType === 'receipt') {
      const current = await receipts.findFacts(entry.entityId);
      if (current !== null && current.deletedAt !== null) await receipts.setDeleted(current.id, null, now);
    }
  }
}

/** Puts back link amounts an entry edit lowered (D-98), when undoing that edit. */
export async function restoreLinkAmounts(tx: SqlExecutor, groupId: string, now: string): Promise<void> {
  const links = createReceiptLinkRepository(tx);
  for (const entry of await createActionLogRepository(tx).listGroup(groupId)) {
    if (entry.entityType !== 'receipt_link' || entry.actionType !== 'update') continue;
    const before = receiptLinkSnapshotSchema.safeParse(entry.previous);
    const current = await links.findById(entry.entityId);
    if (!before.success || current === null || current.deletedAt !== null) continue;
    await links.setAmount(current.id, before.data.amountMinor, now);
  }
}

const receiptDateChangeSchema = z.object({ receiptDate: z.string().refine(isValidLocalDate), purchaseIds: z.array(z.string()) });

/**
 * Follows a corrected entry date (D-269): the receipt the entry was scanned from gets the date too,
 * with the item purchases it added, so shopping history agrees. Left alone when the receipt feeds
 * other entries or already had another date. The user's own ticks keep their day.
 */
export async function moveReceiptDate(
  tx: SqlExecutor,
  receiptId: string,
  transactionId: string,
  from: LocalDate,
  to: LocalDate,
  groupId: string,
  logId: string,
  now: string,
): Promise<void> {
  const receipts = createReceiptRepository(tx);
  const shopping = createShoppingRepository(tx);
  const holders = await createReceiptLinkRepository(tx).listForReceipt(receiptId);
  if (holders.length !== 1 || holders[0]?.transactionId !== transactionId) return;
  const facts = await receipts.findFacts(receiptId);
  if (facts === null || facts.deletedAt !== null || facts.receiptDate !== from) return;
  const purchaseIds = await shopping.receiptPurchaseIds(receiptId, from);
  await receipts.setDate(receiptId, to, now);
  for (const id of purchaseIds) await shopping.setPurchaseDay(id, to, now);
  await createActionLogRepository(tx).insert(
    {
      id: logId,
      entityType: 'receipt',
      entityId: receiptId,
      actionType: 'update',
      previous: { receiptDate: from, purchaseIds },
      next: { receiptDate: to, purchaseIds },
      groupId,
    },
    now,
  );
}

/** Puts back what `moveReceiptDate` changed in this group. Called by the entry's undo. */
export async function restoreReceiptDate(tx: SqlExecutor, groupId: string, now: string): Promise<void> {
  const receipts = createReceiptRepository(tx);
  const shopping = createShoppingRepository(tx);
  for (const entry of await createActionLogRepository(tx).listGroup(groupId)) {
    if (entry.entityType !== 'receipt' || entry.actionType !== 'update') continue;
    const before = receiptDateChangeSchema.safeParse(entry.previous);
    const after = receiptDateChangeSchema.safeParse(entry.next);
    const facts = await receipts.findFacts(entry.entityId);
    if (!before.success || !after.success || facts?.receiptDate !== after.data.receiptDate) continue;
    await receipts.setDate(entry.entityId, before.data.receiptDate, now);
    // Only purchases still on the corrected day and still this receipt's.
    const still = new Set(await shopping.receiptPurchaseIds(entry.entityId, after.data.receiptDate));
    for (const id of before.data.purchaseIds) {
      if (still.has(id)) await shopping.setPurchaseDay(id, before.data.receiptDate, now);
    }
  }
}

/**
 * Checks that an entry may take one more receipt (D-92) and that the pair is new. Returns the
 * entry's snapshot and its live links.
 */
export async function checkEntryTakes(
  tx: SqlExecutor,
  transactionId: string,
  expectedUpdatedAt: string | null,
  receiptId: string | null,
): Promise<{ entry: TransactionSnapshot; links: ReceiptLinkSnapshot[] }> {
  const entry = await createTransactionRepository(tx).findSnapshot(transactionId);
  if (entry === null || entry.deletedAt !== null) throw new ReceiptLinkError('NOT_FOUND');
  if (expectedUpdatedAt !== null && entry.updatedAt !== expectedUpdatedAt) throw new ReceiptLinkError('CHANGED_ELSEWHERE');
  if (!canTakeReceipt(entry)) throw new ReceiptLinkError('CANNOT_TAKE_RECEIPT');
  const links = await createReceiptLinkRepository(tx).listForTransaction(transactionId);
  if (receiptId !== null && links.some((link) => link.receiptId === receiptId)) throw new ReceiptLinkError('ALREADY_LINKED');
  if (links.length >= MAX_RECEIPTS_PER_ENTRY) throw new ReceiptLinkError('TOO_MANY_RECEIPTS');
  return { entry, links };
}

async function liveReceipt(tx: SqlExecutor, receiptId: string): Promise<ReceiptFacts> {
  const facts = await createReceiptRepository(tx).findFacts(receiptId);
  if (facts === null || facts.deletedAt !== null) throw new ReceiptLinkError('NOT_FOUND');
  return facts;
}

async function logLinkAmount(
  logs: ActionLogRepository,
  link: ReceiptLinkSnapshot,
  amountMinor: number | null,
  groupId: string,
  logId: string,
  now: string,
): Promise<void> {
  await logs.insert(
    {
      id: logId,
      entityType: 'receipt_link',
      entityId: link.id,
      actionType: 'update',
      previous: link,
      next: { ...link, amountMinor, updatedAt: now },
      groupId,
    },
    now,
  );
}

/**
 * Lowers an entry's explicit link amounts, newest first, so they cover no more than `amountMinor`
 * (D-98). Each stays at least 1 poisha. Returns false when that is impossible.
 */
export async function lowerLinksTo(
  tx: SqlExecutor,
  transactionId: string,
  amountMinor: number,
  groupId: string,
  newId: () => string,
  now: string,
): Promise<boolean> {
  const links = createReceiptLinkRepository(tx);
  const receipts = createReceiptRepository(tx);
  const logs = createActionLogRepository(tx);
  const live = await links.listForTransaction(transactionId);
  const covered: { link: ReceiptLinkSnapshot; minor: number }[] = [];
  for (const link of live) {
    const facts = await receipts.findFacts(link.receiptId);
    covered.push({ link, minor: coveredMinor(link, facts?.totalMinor ?? null) });
  }
  let excess = covered.reduce((sum, item) => sum + item.minor, 0) - amountMinor;
  for (const item of [...covered].reverse()) {
    if (excess <= 0) break;
    const cut = Math.min(excess, item.minor - 1);
    if (cut <= 0) continue;
    const next = item.minor - cut;
    await links.setAmount(item.link.id, next, now);
    await logLinkAmount(logs, item.link, next, groupId, newId(), now);
    excess -= cut;
  }
  return excess <= 0;
}

/** What an entry's live links cover in poisha. */
export async function coveredByLinks(db: SqlExecutor, transactionId: string): Promise<number> {
  const receipts = createReceiptRepository(db);
  let total = 0;
  for (const link of await createReceiptLinkRepository(db).listForTransaction(transactionId)) {
    total += coveredMinor(link, (await receipts.findFacts(link.receiptId))?.totalMinor ?? null);
  }
  return total;
}

export function createReceiptLinkService(deps: ReceiptLinkServiceDeps): ReceiptLinkService {
  const clock = deps.clock ?? systemClock;

  return {
    listForEntry: (transactionId) => loadLinkedReceipts(deps.db, transactionId),

    async getReceipt(receiptId) {
      const receipt = await createReceiptRepository(deps.db).findDetail(receiptId);
      if (receipt === null) return null;
      const holders = await this.listHolders(receiptId);
      const merchantKey = (await createReceiptLinkRepository(deps.db).merchantKeyOfReceipt(receiptId)) ?? toMerchantKey(receipt.merchant);
      return { receipt, holders, merchantKey };
    },

    async shopSummary(merchantKey, today) {
      const repository = createReceiptLinkRepository(deps.db);
      const from = `${shiftMonth(today.slice(0, 7), -(SHOP_MONTHS - 1))}-01`;
      const itemsFrom = addDays(today, -SHOP_ITEM_DAYS);
      const [months, items] = await Promise.all([repository.shopMonths(merchantKey, from, today), repository.shopItems(merchantKey, itemsFrom, 8)]);
      return { months, items, from, to: today };
    },

    async listHolders(receiptId) {
      const transactions = createTransactionRepository(deps.db);
      const facts = await createReceiptRepository(deps.db).findFacts(receiptId);
      const holders: ReceiptHolder[] = [];
      for (const link of await createReceiptLinkRepository(deps.db).listForReceipt(receiptId)) {
        const entry = await transactions.findSnapshot(link.transactionId);
        if (entry === null) continue;
        holders.push({
          linkId: link.id,
          transactionId: entry.id,
          amountMinor: coveredMinor(link, facts?.totalMinor ?? null),
          linkAmountMinor: link.amountMinor,
          categoryId: entry.categoryId,
          merchant: entry.merchant,
          transactionDate: entry.transactionDate,
          origin: entry.receiptId === receiptId,
        });
      }
      return holders;
    },

    async findCandidates(query) {
      if (!isValidLocalDate(query.receiptDate) || !Number.isSafeInteger(query.totalMinor) || query.totalMinor <= 0) return [];
      const window = candidateWindow(query.receiptDate);
      const exclude = new Set(query.excludeIds ?? []);
      const rows = (await createReceiptLinkRepository(deps.db).listCandidates(window.from, window.to)).filter(
        (row) => !exclude.has(row.id) && row.receiptCount < MAX_RECEIPTS_PER_ENTRY,
      );
      return rankCandidates({ receiptDate: query.receiptDate, totalMinor: query.totalMinor, merchantKey: toMerchantKey(query.merchant) }, rows);
    },

    async link(input) {
      const parsed = linkReceiptInputSchema.safeParse(input);
      if (!parsed.success) throw new ReceiptLinkError('INVALID_INPUT');
      const request = parsed.data;
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        await checkEntryTakes(tx, request.transactionId, request.expectedUpdatedAt, request.receiptId);
        const receipt = await liveReceipt(tx, request.receiptId);
        const links = createReceiptLinkRepository(tx);
        const logs = createActionLogRepository(tx);
        const holders = await links.listForReceipt(receipt.id);
        if (holders.length >= MAX_ENTRIES_PER_RECEIPT) throw new ReceiptLinkError('TOO_MANY_ENTRIES');
        if (holders.length > 0 && receipt.totalMinor === null) throw new ReceiptLinkError('NO_TOTAL');
        if (holders.length > 0 && request.amountMinor === null) throw new ReceiptLinkError('OVER_TOTAL');

        const groupId = deps.newId();
        // A receipt held whole by one entry keeps what the new link leaves of it (D-91).
        const amounts: (number | null)[] = [];
        for (const holder of holders) {
          if (holder.amountMinor === null && receipt.totalMinor !== null && request.amountMinor !== null) {
            const rest = receipt.totalMinor - request.amountMinor;
            if (rest < 1) throw new ReceiptLinkError('OVER_TOTAL');
            await links.setAmount(holder.id, rest, now);
            await logLinkAmount(logs, holder, rest, groupId, deps.newId(), now);
            amounts.push(rest);
          } else {
            amounts.push(holder.amountMinor);
          }
        }
        amounts.push(request.amountMinor);
        const problem = checkReceiptLinks(receipt.totalMinor, amounts);
        if (problem !== null) throw new ReceiptLinkError(problem === 'TOO_MANY_ENTRIES' ? 'TOO_MANY_ENTRIES' : 'OVER_TOTAL');

        await insertLink(
          tx,
          { id: deps.newId(), transactionId: request.transactionId, receiptId: receipt.id, amountMinor: request.amountMinor },
          groupId,
          deps.newId(),
          now,
        );
        return { undoGroupId: groupId };
      });
    },

    async unlink(linkId, expectedUpdatedAt) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const link = await createReceiptLinkRepository(tx).findById(linkId);
        if (link === null || link.deletedAt !== null) throw new ReceiptLinkError('NOT_FOUND');
        if (link.updatedAt !== expectedUpdatedAt) throw new ReceiptLinkError('CHANGED_ELSEWHERE');
        const groupId = deps.newId();
        await removeLink(tx, link, groupId, deps.newId, now);
        return { undoGroupId: groupId };
      });
    },

    async split(input) {
      const parsed = splitReceiptInputSchema.safeParse(input);
      if (!parsed.success) throw new ReceiptLinkError('INVALID_INPUT');
      const request = parsed.data;
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const transactions = createTransactionRepository(tx);
        const links = createReceiptLinkRepository(tx);
        const logs = createActionLogRepository(tx);
        const categories = createCategoryRepository(tx);

        const entry = await transactions.findSnapshot(request.entryId);
        if (entry === null || entry.deletedAt !== null) throw new ReceiptLinkError('NOT_FOUND');
        if (entry.updatedAt !== request.expectedUpdatedAt) throw new ReceiptLinkError('CHANGED_ELSEWHERE');
        if (!canTakeReceipt(entry)) throw new ReceiptLinkError('CANNOT_TAKE_RECEIPT');
        const receipt = await liveReceipt(tx, request.receiptId);
        if (receipt.totalMinor === null) throw new ReceiptLinkError('NO_TOTAL');
        const holders = await links.listForReceipt(receipt.id);
        const own = holders.find((holder) => holder.transactionId === entry.id);
        if (own === undefined) throw new ReceiptLinkError('NOT_FOUND');
        if (holders.length > 1) throw new ReceiptLinkError('SHARED_RECEIPT');

        const [first, ...rest] = request.parts;
        if (first === undefined || first.existingEntryId !== null) throw new ReceiptLinkError('SPLIT_INVALID');
        const sum = request.parts.reduce((total, part) => total + part.amountMinor, 0);
        if (sum !== receipt.totalMinor) throw new ReceiptLinkError('SPLIT_INVALID');
        const pointed = rest.map((part) => part.existingEntryId).filter((value): value is string => value !== null);
        if (new Set(pointed).size !== pointed.length || pointed.includes(entry.id)) throw new ReceiptLinkError('SPLIT_INVALID');
        for (const part of request.parts) {
          const category = await categories.findActiveById(part.categoryId);
          if (!category || category.type === 'income') throw new ReceiptLinkError('CATEGORY_NOT_FOUND');
        }

        const groupId = deps.newId();
        // The split entry becomes the first part: its amount and category, same id (D-96).
        const changes = { ...changesOf(entry), amountMinor: first.amountMinor, categoryId: first.categoryId };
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
        await links.setAmount(own.id, first.amountMinor, now);
        await logLinkAmount(logs, own, first.amountMinor, groupId, deps.newId(), now);

        const entryIds = [entry.id];
        for (const part of rest) {
          let partId: string;
          if (part.existingEntryId !== null) {
            await checkEntryTakes(tx, part.existingEntryId, null, receipt.id);
            partId = part.existingEntryId;
          } else {
            partId = deps.newId();
            const created: NewTransaction = {
              id: partId,
              type: 'expense',
              amountMinor: part.amountMinor,
              categoryId: part.categoryId,
              merchant: entry.merchant ?? receipt.merchant,
              description: null,
              notes: null,
              transactionDate: entry.transactionDate,
              source: 'receipt',
              receiptId: receipt.id,
              // The parts of one receipt were paid together.
              moneyPlaceId: entry.moneyPlaceId ?? null,
            };
            await transactions.insert(created, now);
            await logs.insert(
              { id: deps.newId(), entityType: 'transaction', entityId: partId, actionType: 'create', previous: null, next: { ...created, updatedAt: now, deletedAt: null }, groupId },
              now,
            );
          }
          await insertLink(tx, { id: deps.newId(), transactionId: partId, receiptId: receipt.id, amountMinor: part.amountMinor }, groupId, deps.newId(), now);
          entryIds.push(partId);
        }
        return { undoGroupId: groupId, entryIds };
      });
    },

    async undo(groupId) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const logs = createActionLogRepository(tx);
        if (!(await logs.isGroupUndoable(groupId))) throw new ReceiptLinkError('CANNOT_UNDO');
        const links = createReceiptLinkRepository(tx);
        const receipts = createReceiptRepository(tx);
        const transactions = createTransactionRepository(tx);
        for (const entry of [...(await logs.listGroup(groupId))].reverse()) {
          switch (entry.entityType) {
            case 'receipt_link': {
              const after = receiptLinkSnapshotSchema.safeParse(entry.next);
              const current = await links.findById(entry.entityId);
              if (!after.success || current === null || current.updatedAt !== after.data.updatedAt) throw new ReceiptLinkError('CANNOT_UNDO');
              if (entry.actionType === 'create') {
                await links.setDeleted(current.id, now, now);
              } else {
                const before = receiptLinkSnapshotSchema.safeParse(entry.previous);
                if (!before.success) throw new ReceiptLinkError('CANNOT_UNDO');
                if (entry.actionType === 'delete') {
                  if ((await links.findLive(current.transactionId, current.receiptId)) !== null) throw new ReceiptLinkError('CANNOT_UNDO');
                  await links.setDeleted(current.id, null, now);
                } else {
                  await links.setAmount(current.id, before.data.amountMinor, now);
                }
              }
              break;
            }
            case 'receipt': {
              const after = receiptStateSnapshotSchema.safeParse(entry.next);
              const current = await receipts.findFacts(entry.entityId);
              if (!after.success || current === null) throw new ReceiptLinkError('CANNOT_UNDO');
              // create: a receipt scanned straight onto an entry goes away with the attach.
              await receipts.setDeleted(current.id, entry.actionType === 'create' ? now : null, now);
              break;
            }
            case 'transaction': {
              const after = transactionSnapshotSchema.safeParse(entry.next);
              const current = await transactions.findSnapshot(entry.entityId);
              if (!after.success || current === null || current.updatedAt !== after.data.updatedAt) throw new ReceiptLinkError('CANNOT_UNDO');
              if (entry.actionType === 'create') {
                await transactions.setDeleted(current.id, now, now);
              } else if (entry.actionType === 'update') {
                const before = transactionSnapshotSchema.safeParse(entry.previous);
                if (!before.success) throw new ReceiptLinkError('CANNOT_UNDO');
                await transactions.update(current.id, changesOf(before.data), now);
              } else {
                throw new ReceiptLinkError('CANNOT_UNDO');
              }
              break;
            }
            default:
              throw new ReceiptLinkError('CANNOT_UNDO');
          }
        }
        await logs.markGroupUndone(groupId, now);
      });
    },
  };
}

export type { LinkCandidateRow, ShopItemRow, ShopMonthRow };

/** `YYYY-MM` moved by whole months. */
export function shiftMonth(month: string, by: number): string {
  const [year = 0, mon = 1] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + by;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
