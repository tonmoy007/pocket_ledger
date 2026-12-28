import { z } from 'zod';

import { createActionLogRepository, type ActionLogRepository } from '@/db/repositories/action-log-repository';
import { createLoopRepository } from '@/db/repositories/loop-repository';
import {
  createReceiptLinkRepository,
  type LinkCandidateRow,
  type ShopItemRow,
  type ShopMonthRow,
} from '@/db/repositories/receipt-link-repository';
import { createReceiptRepository, type ReceiptFacts } from '@/db/repositories/receipt-repository';
import { createRecurringRepository } from '@/db/repositories/recurring-repository';
import { createShoppingRepository } from '@/db/repositories/shopping-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { addDays, isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { ENTRY_TEXT_LIMITS } from '@/domain/transaction/manual-entry';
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
import type { LinkedReceipt, ReceiptDetail } from '@/domain/transaction/transaction';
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
  /** The entries of this receipt are not untouched parts of an earlier split (D-270). */
  | 'NOT_SPLIT'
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

export type LinkReceiptInput = z.infer<typeof linkReceiptInputSchema>;

export interface ReceiptLinkResult {
  /** Pass to `undo` within the Undo window (D-97). */
  readonly undoGroupId: string;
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
  /** Puts the parts of an earlier split back as one entry for what they add up to (D-270). Grouped undo. */
  join(receiptId: string): Promise<ReceiptLinkResult & { readonly entryId: string }>;
  /** Undoes a link, unlink, attach or join while nothing touched its rows since (D-48, D-97). */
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
      splitParts: holders.length > 1 ? ((await splitParts(db, link.receiptId))?.length ?? 0) : 0,
    });
  }
  return result;
}

interface SplitPart {
  readonly entry: TransactionSnapshot;
  readonly link: ReceiptLinkSnapshot;
}

/**
 * The entries an earlier version split one receipt into, oldest first; null for anything else. Joining
 * them must not lose or move money, so each must still be what the split wrote: scanned from this
 * receipt, holding only it, for its whole amount, and paid on one day from one wallet.
 */
async function splitParts(db: SqlExecutor, receiptId: string): Promise<SplitPart[] | null> {
  const links = createReceiptLinkRepository(db);
  const transactions = createTransactionRepository(db);
  const recurring = createRecurringRepository(db);
  const loop = createLoopRepository(db);
  const parts: SplitPart[] = [];
  for (const link of await links.listForReceipt(receiptId)) {
    const entry = await transactions.findSnapshot(link.transactionId);
    if (entry === null || entry.deletedAt !== null || entry.receiptId !== receiptId || entry.amountMinor !== link.amountMinor) return null;
    if ((await links.listForTransaction(entry.id)).length !== 1) return null;
    if ((await recurring.findOccurrenceByTransaction(entry.id)) !== null || (await loop.iousOfTransaction(entry.id)).length > 0) return null;
    parts.push({ entry, link });
  }
  const [first] = parts;
  if (first === undefined || parts.length < 2) return null;
  const same = parts.every(
    ({ entry }) =>
      entry.transactionDate === first.entry.transactionDate && (entry.moneyPlaceId ?? null) === (first.entry.moneyPlaceId ?? null) && entry.sphere === first.entry.sphere,
  );
  return same ? parts : null;
}

/** Everything the user wrote on the parts, on the one entry that stays, as far as a note is long. */
function joinNotes(entries: readonly TransactionSnapshot[]): string | null {
  const [first, ...rest] = entries;
  const texts = [first?.notes ?? null, ...rest.flatMap((entry) => [entry.description, entry.notes])].filter((text): text is string => text !== null);
  const kept: string[] = [];
  for (const text of new Set(texts)) if ([...kept, text].join('\n').length <= ENTRY_TEXT_LIMITS.notes) kept.push(text);
  return kept.length === 0 ? null : kept.join('\n');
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

/** Soft-deletes one link, and its receipt when this was the last. */
export async function removeLink(tx: SqlExecutor, link: ReceiptLinkSnapshot, groupId: string, newId: () => string, now: string): Promise<void> {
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
 * entry's snapshot and the live links to its receipts.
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
  // A typed item list gives way to a receipt (D-271), so it does not count.
  const typed = await createReceiptLinkRepository(tx).findTyped(transactionId);
  const links = (await createReceiptLinkRepository(tx).listForTransaction(transactionId)).filter((link) => link.id !== typed?.id);
  if (receiptId !== null && links.some((link) => link.receiptId === receiptId)) throw new ReceiptLinkError('ALREADY_LINKED');
  if (links.length >= MAX_RECEIPTS_PER_ENTRY) throw new ReceiptLinkError('TOO_MANY_RECEIPTS');
  return { entry, links };
}

async function liveReceipt(tx: SqlExecutor, receiptId: string): Promise<ReceiptFacts> {
  const facts = await createReceiptRepository(tx).findFacts(receiptId);
  if (facts === null || facts.deletedAt !== null || facts.typed) throw new ReceiptLinkError('NOT_FOUND');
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
        const typed = await links.findTyped(request.transactionId);
        if (typed !== null) await removeLink(tx, typed, groupId, deps.newId, now);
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

    async join(receiptId) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const parts = await splitParts(tx, receiptId);
        const [first, ...rest] = parts ?? [];
        if (first === undefined) throw new ReceiptLinkError('NOT_SPLIT');
        const transactions = createTransactionRepository(tx);
        const logs = createActionLogRepository(tx);
        const groupId = deps.newId();
        for (const { entry, link } of rest) {
          await removeLink(tx, link, groupId, deps.newId, now);
          await transactions.setDeleted(entry.id, now, now);
          await logs.insert(
            { id: deps.newId(), entityType: 'transaction', entityId: entry.id, actionType: 'delete', previous: entry, next: { ...entry, updatedAt: now, deletedAt: now }, groupId },
            now,
          );
        }
        const amountMinor = [first, ...rest].reduce((sum, part) => sum + part.entry.amountMinor, 0);
        const changes = { ...changesOf(first.entry), amountMinor, notes: joinNotes([first.entry, ...rest.map((part) => part.entry)]) };
        await transactions.update(first.entry.id, changes, now);
        await logs.insert(
          { id: deps.newId(), entityType: 'transaction', entityId: first.entry.id, actionType: 'update', previous: first.entry, next: { ...first.entry, ...changes, updatedAt: now }, groupId },
          now,
        );
        await createReceiptLinkRepository(tx).setAmount(first.link.id, amountMinor, now);
        await logLinkAmount(logs, first.link, amountMinor, groupId, deps.newId(), now);
        return { undoGroupId: groupId, entryId: first.entry.id };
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
              } else if (entry.actionType === 'delete') {
                await transactions.setDeleted(current.id, null, now);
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
