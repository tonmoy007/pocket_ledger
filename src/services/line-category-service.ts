import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { createShoppingRepository } from '@/db/repositories/shopping-repository';
import { createLineCategoryRepository, type ItemAlias, type MerchantAlias } from '@/db/repositories/line-category-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { fitsType } from '@/domain/category/category';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import type { ShopType } from '@/domain/lines/builtin-list';
import { detectLines, type DetectLine, type LineCategory, type LineModelPicker, type MemoryEntry } from '@/domain/lines/detector';
import { buildItemHistory } from '@/domain/lines/history';
import type { ItemKind } from '@/domain/lines/item-kinds';
import { trainLearnedModel, type LearnedModel } from '@/domain/lines/learned';
import { lineKey } from '@/domain/lines/normalize';
import { nameAliasValue, readShop, type MerchantAliasKind, type ShopIds, type ShopReading } from '@/domain/lines/shop-reader';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/** How many earlier items the detector and the item suggestions look at. */
export const PAST_LINES = 5_000;

/**
 * Line categories on the phone (D-105 to D-108, D-119, D-120): loads what the user taught it,
 * runs the detector and the shop reader, and learns from the user's own fixes when a receipt is
 * saved. Nothing here writes an entry or an amount.
 */

export interface LineDetector {
  /** Live expense categories the detector may offer, in the user's order. */
  readonly allowed: ReadonlySet<string>;
  detect(lines: readonly DetectLine[], options: { readonly shopType: ShopType | null; readonly fallbackCategoryId: string }): Map<string, LineCategory>;
  readShop(rawText: string, parsedMerchant: string | null): ShopReading;
}

export interface LearnLine {
  readonly name: string;
  readonly categoryId: string;
  readonly itemKind: ItemKind | null;
}

export interface ShopConfirmation {
  /** The shop as saved (what the user kept or typed). */
  readonly merchant: string;
  readonly ids: ShopIds;
  /** The header chip it was read from, when one was used. */
  readonly printedName: string | null;
}

export interface LineCategoryService {
  prepare(): Promise<LineDetector>;
  /**
   * Remembers lines the user placed or confirmed (D-108): a new name is added, a known one moves
   * to the new category and its count goes up. Call after the receipt is saved.
   */
  learn(lines: readonly LearnLine[]): Promise<number>;
  /** Remembers the shop's BIN, phone and printed name for next time (D-119). */
  rememberShop(confirmation: ShopConfirmation): Promise<void>;
  /** The category the user filed this shop under most often, or null. */
  usualAtShop(merchant: string): Promise<string | null>;
  listLearned(): Promise<ItemAlias[]>;
  listShops(): Promise<MerchantAlias[]>;
  /** Forgets one learned line (kept as removed, so it can be put back). */
  forget(id: string): Promise<void>;
  /** Puts back a forgotten line, unless the name was learned again since. */
  restore(id: string): Promise<boolean>;
}

export interface LineCategoryServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
  /** Layer 5: an optional local model. Absent while no model is installed (always, for now). */
  readonly model?: LineModelPicker | null;
}

export function createLineCategoryService(deps: LineCategoryServiceDeps): LineCategoryService {
  const clock = deps.clock ?? systemClock;
  const now = () => toUtcTimestamp(clock());

  return {
    async prepare() {
      const lines = createLineCategoryRepository(deps.db);
      const [categories, aliases, shops, forgotten, past, names] = await Promise.all([
        createCategoryRepository(deps.db).listActive(),
        lines.listAliases(),
        lines.listMerchantAliases(),
        lines.listForgottenKeys(),
        createReceiptRepository(deps.db).boughtLines(PAST_LINES),
        createShoppingRepository(deps.db).listNames(),
      ]);
      const history = buildItemHistory(past, new Map(names.map((name) => [name.nameKey, name.itemId])), aliases, new Set(forgotten));
      const allowed = new Set(categories.filter((category) => fitsType(category.type, 'expense') && category.id !== UNTRACKED_CATEGORY_ID).map((c) => c.id));
      const memory = new Map<string, MemoryEntry>(aliases.map((alias) => [alias.aliasKey, { categoryId: alias.categoryId, itemKind: alias.itemKind }]));
      const learned: LearnedModel = trainLearnedModel(aliases.map((alias) => ({ key: alias.aliasKey, categoryId: alias.categoryId, weight: alias.useCount })));
      const shopIndex = new Map(shops.map((shop) => [`${shop.kind}:${shop.value}`, shop]));

      return {
        allowed,
        detect: (items, options) =>
          detectLines(items, { allowed, memory, history, learned, model: deps.model ?? null, shopType: options.shopType, fallbackCategoryId: options.fallbackCategoryId }),
        readShop: (rawText, parsedMerchant) =>
          readShop({
            lines: rawText.split('\n'),
            parsedMerchant,
            remembered: (kind: MerchantAliasKind, value: string) => {
              const shop = shopIndex.get(`${kind}:${value}`);
              return shop === undefined ? null : { merchant: shop.merchant, kind };
            },
          }),
      };
    },

    async learn(items) {
      const at = now();
      return deps.db.transaction(async (tx) => {
        const repository = createLineCategoryRepository(tx);
        let learned = 0;
        for (const item of items) {
          const key = lineKey(item.name);
          if (key === null) continue;
          const existing = await repository.findAlias(key);
          if (existing === null) await repository.insertAlias({ id: deps.newId(), aliasKey: key, categoryId: item.categoryId, itemKind: item.itemKind }, at);
          else await repository.updateAlias(existing.id, item.categoryId, item.itemKind ?? existing.itemKind, existing.useCount + 1, at);
          learned += 1;
        }
        return learned;
      });
    },

    async rememberShop({ merchant, ids, printedName }) {
      const name = merchant.trim();
      if (name.length === 0) return;
      const merchantKey = toMerchantKey(name);
      const at = now();
      const entries: { kind: MerchantAliasKind; value: string }[] = [];
      if (ids.bin !== null) entries.push({ kind: 'bin', value: ids.bin });
      if (ids.phone !== null) entries.push({ kind: 'phone', value: ids.phone });
      if (printedName !== null && nameAliasValue(printedName).length > 0) entries.push({ kind: 'name', value: nameAliasValue(printedName) });
      if (entries.length === 0) return;
      await deps.db.transaction(async (tx) => {
        const repository = createLineCategoryRepository(tx);
        for (const entry of entries) await repository.upsertMerchantAlias({ id: deps.newId(), ...entry, merchant: name, merchantKey }, at);
      });
    },

    async usualAtShop(merchant) {
      const key = toMerchantKey(merchant);
      if (key === null) return null;
      const counts = await createCategoryRepository(deps.db).payeeCounts(key, 'expense');
      const top = [...counts].sort((a, b) => b.count - a.count)[0];
      return top?.categoryId ?? null;
    },

    listLearned: () => createLineCategoryRepository(deps.db).listAliases(),
    listShops: () => createLineCategoryRepository(deps.db).listMerchantAliases(),

    async forget(id) {
      const at = now();
      await deps.db.transaction((tx) => createLineCategoryRepository(tx).deleteAlias(id, at));
    },

    async restore(id) {
      const at = now();
      return deps.db.transaction((tx) => createLineCategoryRepository(tx).restoreAlias(id, at));
    },
  };
}
