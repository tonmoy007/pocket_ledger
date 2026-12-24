import { z } from 'zod';

import type { ItemRecord, ListRow, ShoppingRepository } from '@/db/repositories/shopping-repository';
import { matchLineList } from '@/domain/lines/builtin-list';
import { ITEM_KIND_CATEGORY } from '@/domain/lines/item-kinds';
import { addAmounts } from '@/domain/shopping/amount';
import { builtinByName, builtinLabels, type BuiltinItem } from '@/domain/shopping/item-list';
import { cleanItemName, ITEM_NAME_MAX, itemNameKey } from '@/domain/shopping/item-name';

export type ShoppingErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  /** The new name already belongs to another item. */
  | 'NAME_TAKEN'
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain names or amounts. */
export class ShoppingError extends Error {
  readonly code: ShoppingErrorCode;

  constructor(code: ShoppingErrorCode) {
    super(`Shopping list action failed: ${code}`);
    this.name = 'ShoppingError';
    this.code = code;
  }
}

export const nameSchema = z.string().transform(cleanItemName).pipe(z.string().min(1).max(ITEM_NAME_MAX));

/** Finding or making the one item behind a name, shared by the list and receipt matching (D-217). */
export function createItemBook(newId: () => string) {
  async function itemOrThrow(repo: ShoppingRepository, id: string): Promise<ItemRecord> {
    const item = await repo.findItem(id);
    if (item === null) throw new ShoppingError('NOT_FOUND');
    return item;
  }

  async function takeBuiltin(repo: ShoppingRepository, builtin: BuiltinItem, now: string): Promise<ItemRecord> {
    let item = await repo.findItemByBuiltin(builtin.key);
    // After a merge or a rename another item can go by these names; it is the one then.
    for (const label of item === null ? builtinLabels(builtin) : []) {
      const owner = await repo.findName(itemNameKey(label) ?? '');
      if (owner !== null) {
        item = await itemOrThrow(repo, owner.itemId);
        break;
      }
    }
    if (item === null) {
      const id = newId();
      await repo.insertItem({ id, builtinKey: builtin.key, name: null, categoryId: ITEM_KIND_CATEGORY[builtin.kind], itemKind: builtin.kind, usualUnit: builtin.unit }, now);
      item = await itemOrThrow(repo, id);
    }
    // Names the user already gave to another item stay there.
    for (const label of builtinLabels(builtin)) {
      const nameKey = itemNameKey(label);
      if (nameKey !== null) await repo.addName({ nameKey, itemId: item.id, label, source: 'builtin' }, now);
    }
    return item;
  }

  /** The one item a name belongs to, made on first use. */
  async function resolveItem(repo: ShoppingRepository, name: string, now: string): Promise<ItemRecord> {
    const label = nameSchema.safeParse(name);
    const nameKey = label.success ? itemNameKey(label.data) : null;
    if (!label.success || nameKey === null) throw new ShoppingError('INVALID_INPUT');
    const known = await repo.findName(nameKey);
    if (known !== null) return itemOrThrow(repo, known.itemId);
    const builtin = builtinByName(nameKey);
    if (builtin !== null) return takeBuiltin(repo, builtin, now);

    const kind = matchLineList(label.data)?.kind ?? null;
    const id = newId();
    await repo.insertItem({ id, builtinKey: null, name: label.data, categoryId: kind === null ? null : ITEM_KIND_CATEGORY[kind], itemKind: kind, usualUnit: null }, now);
    await repo.addName({ nameKey, itemId: id, label: label.data, source: 'typed' }, now);
    return itemOrThrow(repo, id);
  }

  async function join(repo: ShoppingRepository, kept: ListRow, removed: ListRow, now: string): Promise<void> {
    const amount = kept.amount === null ? removed.amount : removed.amount === null ? kept.amount : (addAmounts(kept.amount, removed.amount) ?? kept.amount);
    await repo.updateRow(kept.id, { amount, brand: kept.brand ?? removed.brand, expectedMinor: kept.expectedMinor ?? removed.expectedMinor }, now);
    await repo.setRowState(removed.id, 'removed', now);
  }

  /** Opens a row, or joins it to the open row its item has got since. */
  async function reopen(repo: ShoppingRepository, row: ListRow, now: string): Promise<void> {
    const open = await repo.findOpenRow(row.itemId);
    if (open !== null && open.id !== row.id) await join(repo, open, row, now);
    else await repo.setRowState(row.id, 'open', now);
  }

  return { itemOrThrow, takeBuiltin, resolveItem, join, reopen };
}
