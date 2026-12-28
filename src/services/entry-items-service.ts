import { z } from 'zod';

import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptLinkRepository } from '@/db/repositories/receipt-link-repository';
import { createShoppingRepository } from '@/db/repositories/shopping-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { fitsType } from '@/domain/category/category';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import { groupPastItems, type PastItem } from '@/domain/transaction/past-items';
import { itemsFromLines, itemsSum, toItemInputs, type EntryItemInput } from '@/domain/transaction/entry-items';
import type { ReceiptDetail } from '@/domain/transaction/transaction';
import { PAST_LINES } from '@/services/line-category-service';
import { insertLink, removeLink } from '@/services/receipt-link-service';

/**
 * Items typed by hand on an entry (D-271). A list is kept as a receipt with `typed = 1` and one link,
 * so the database counts it by category, matches it to items and backs it up like a scanned one. It
 * never changes once saved, apart from a line's category: an edit writes a new list and removes the
 * old one in the same action, and undo brings the old one back.
 */
export interface ItemListFacts {
  readonly entryId: string;
  readonly amountMinor: number;
  readonly date: string;
  readonly merchant: string | null;
}

export interface EntryItemsService {
  /** What was bought before, from receipts and typed lists. */
  past(): Promise<readonly PastItem[]>;
}

export function createEntryItemsService(db: SqlExecutor): EntryItemsService {
  return {
    async past() {
      const names = await createShoppingRepository(db).listNames();
      return groupPastItems(await createReceiptRepository(db).boughtLines(PAST_LINES), new Map(names.map((name) => [name.nameKey, name.itemId])));
    },
  };
}

/** The first item category that cannot be used, or null. One the entry's list already had may stay. */
export async function unusableCategory(tx: SqlExecutor, items: readonly EntryItemInput[], kept: readonly EntryItemInput[]): Promise<string | null> {
  const known = new Set(kept.map((item) => item.categoryId));
  for (const id of new Set(items.map((item) => item.categoryId))) {
    if (id === null || known.has(id)) continue;
    const category = await createCategoryRepository(tx).findActiveById(id);
    if (category === null || !fitsType(category.type, 'expense') || category.id === UNTRACKED_CATEGORY_ID) return id;
  }
  return null;
}

export interface TypedList {
  readonly linkId: string;
  readonly amountMinor: number | null;
  readonly list: ReceiptDetail;
  readonly items: readonly EntryItemInput[];
}

export async function findTypedList(db: SqlExecutor, entryId: string): Promise<TypedList | null> {
  const link = await createReceiptLinkRepository(db).findTyped(entryId);
  const list = link === null ? null : await createReceiptRepository(db).findDetail(link.receiptId);
  return link === null || list === null ? null : { linkId: link.id, amountMinor: link.amountMinor, list, items: toItemInputs(itemsFromLines(list.items)) };
}

/** The part of the entry the items cover: all they come to, or no more than the entry when they come to more. */
export function coveredByItems(items: readonly EntryItemInput[], amountMinor: number): number | null {
  return itemsSum(items) > amountMinor ? amountMinor : null;
}

/** Writes a list with its link, as part of the action `groupId`. Returns its id. */
export async function insertTypedList(
  tx: SqlExecutor,
  facts: ItemListFacts,
  items: readonly EntryItemInput[],
  groupId: string,
  newId: () => string,
  now: string,
): Promise<string> {
  const listId = newId();
  await createReceiptRepository(tx).insert(
    {
      id: listId,
      typed: true,
      merchant: facts.merchant,
      receiptDate: facts.date,
      subtotalMinor: null,
      taxMinor: null,
      discountMinor: null,
      roundingMinor: null,
      totalMinor: itemsSum(items),
      rawOcrText: null,
      ocrStatus: 'completed',
      partCount: 0,
      items: items.map((item) => ({ ...item, id: newId(), unitPriceMinor: null, categoryBand: item.categoryId === null ? null : 'sure' })),
      images: [],
    },
    now,
  );
  await createActionLogRepository(tx).insert(
    { id: newId(), entityType: 'receipt', entityId: listId, actionType: 'create', previous: null, next: { id: listId, updatedAt: now, deletedAt: null }, groupId },
    now,
  );
  await insertLink(tx, { id: newId(), transactionId: facts.entryId, receiptId: listId, amountMinor: coveredByItems(items, facts.amountMinor) }, groupId, newId(), now);
  return listId;
}

/** Takes the typed list off an entry, as part of the action `groupId`. */
export async function removeTypedList(tx: SqlExecutor, entryId: string, groupId: string, newId: () => string, now: string): Promise<void> {
  const link = await createReceiptLinkRepository(tx).findTyped(entryId);
  if (link !== null) await removeLink(tx, link, groupId, newId, now);
}

const createdSchema = z.object({ id: z.string(), deletedAt: z.null() });

/** Undo of an edit: the list it wrote goes. `restoreLinksOfGroup` then brings the one before back. */
export async function removeListsOfGroup(tx: SqlExecutor, groupId: string, now: string): Promise<void> {
  const links = createReceiptLinkRepository(tx);
  const receipts = createReceiptRepository(tx);
  for (const entry of await createActionLogRepository(tx).listGroup(groupId)) {
    if (entry.actionType !== 'create' || !createdSchema.safeParse(entry.next).success) continue;
    if (entry.entityType === 'receipt_link') await links.setDeleted(entry.entityId, now, now);
    else if (entry.entityType === 'receipt') await receipts.setDeleted(entry.entityId, now, now);
  }
}
