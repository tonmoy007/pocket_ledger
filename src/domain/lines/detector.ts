import { SHOP_TYPE_CATEGORY, matchLineList, type LineList, type ShopType } from './builtin-list';
import { leftUnderEntry, likeEarlierNames, placedBefore, type ItemHistory } from './history';
import { ITEM_KIND_CATEGORY, type ItemKind } from './item-kinds';
import { LEARNED_SURE_PROBABILITY, predictLearned, type LearnedModel } from './learned';
import { lineKey } from './normalize';

/**
 * Finds a category for each receipt line (D-105, D-106). Layers, first answer wins:
 *
 * 1. memory: a line name the user placed before (item aliases), or another name of that item;
 * 2. list: the bundled word, phrase and brand list;
 * 3. shop: what the shop type says (a pharmacy line is health);
 * 4. learned: the category the item was left under before, then names that share words with it
 *    (D-277), then a character model trained on the user's own fixes. Names clearly like earlier
 *    ones go before an unsure list match and the shop type;
 * 5. model: an optional local model may pick among the offered categories (stub: falls through);
 * 6. fallback: the entry's category, marked unsure.
 *
 * Output is a suggestion only. Nothing is saved until the user saves the receipt.
 */

export const CATEGORY_SOURCES = ['memory', 'list', 'shop', 'learned', 'model', 'user', 'fallback'] as const;
export type CategorySource = (typeof CATEGORY_SOURCES)[number];
export const CATEGORY_BANDS = ['sure', 'unsure'] as const;
export type CategoryBand = (typeof CATEGORY_BANDS)[number];

/** Why a line went where it did, for the one-line "why" under it. */
export type LineReason =
  | { readonly kind: 'memory' }
  | { readonly kind: 'list'; readonly key: string }
  | { readonly kind: 'shop'; readonly shopType: ShopType }
  | { readonly kind: 'learned' }
  /** It shares words with this earlier name. */
  | { readonly kind: 'like'; readonly name: string }
  | { readonly kind: 'model' }
  | { readonly kind: 'user' }
  | { readonly kind: 'fallback' };

export interface DetectLine {
  readonly id: string;
  readonly name: string;
  /** Integer poisha; null when the line has no readable amount. */
  readonly totalMinor: number | null;
}

export interface LineCategory {
  readonly categoryId: string;
  readonly itemKind: ItemKind | null;
  readonly source: CategorySource;
  readonly band: CategoryBand;
  readonly reason: LineReason;
}

export interface MemoryEntry {
  readonly categoryId: string;
  readonly itemKind: ItemKind | null;
}

/** Layer 5. Picks one of `options` by index, or null. Never an amount, never text. */
export type LineModelPicker = (name: string, options: readonly string[]) => number | null;

export interface DetectContext {
  /** Live expense categories that can be offered. A layer that names another one falls through. */
  readonly allowed: ReadonlySet<string>;
  readonly memory: ReadonlyMap<string, MemoryEntry>;
  /** What earlier items say (D-277). */
  readonly history?: ItemHistory | null;
  readonly list?: LineList;
  readonly shopType: ShopType | null;
  readonly learned: LearnedModel | null;
  readonly model?: LineModelPicker | null;
  /** The entry's category, or Other when there is none yet. */
  readonly fallbackCategoryId: string;
}

export function detectLine(line: DetectLine, context: DetectContext): LineCategory {
  const key = lineKey(line.name);
  const ok = (categoryId: string | null | undefined): categoryId is string => categoryId != null && context.allowed.has(categoryId);

  if (key !== null) {
    const remembered = context.memory.get(key);
    if (remembered !== undefined && ok(remembered.categoryId)) {
      return { categoryId: remembered.categoryId, itemKind: remembered.itemKind, source: 'memory', band: 'sure', reason: { kind: 'memory' } };
    }
  }

  const history = context.history ?? null;
  const before = history === null ? undefined : placedBefore(history, line.name);
  if (before !== undefined && ok(before.categoryId)) {
    return { ...before, source: 'memory', band: 'sure', reason: { kind: 'memory' } };
  }

  const alike = history === null ? null : likeEarlierNames(history, line.name, context.allowed);
  const byWords: LineCategory | null =
    alike === null ? null : { categoryId: alike.categoryId, itemKind: null, source: 'learned', band: alike.sure ? 'sure' : 'unsure', reason: { kind: 'like', name: alike.name } };

  const listed = matchLineList(line.name, context.list);
  if (byWords?.band === 'sure' && listed?.sure !== true) return byWords;
  if (listed !== null && ok(ITEM_KIND_CATEGORY[listed.kind])) {
    return {
      categoryId: ITEM_KIND_CATEGORY[listed.kind],
      itemKind: listed.kind,
      source: 'list',
      band: listed.sure ? 'sure' : 'unsure',
      reason: { kind: 'list', key: listed.key },
    };
  }

  if (context.shopType !== null) {
    const byShop = SHOP_TYPE_CATEGORY[context.shopType];
    if (ok(byShop)) return { categoryId: byShop, itemKind: null, source: 'shop', band: 'sure', reason: { kind: 'shop', shopType: context.shopType } };
  }

  const left = history === null ? undefined : leftUnderEntry(history, line.name);
  if (ok(left)) return { categoryId: left, itemKind: null, source: 'learned', band: 'sure', reason: { kind: 'memory' } };
  if (byWords !== null) return byWords;

  if (key !== null && context.learned !== null) {
    const guess = predictLearned(context.learned, key, context.allowed);
    if (guess !== null) {
      return {
        categoryId: guess.categoryId,
        itemKind: null,
        source: 'learned',
        band: guess.probability >= LEARNED_SURE_PROBABILITY ? 'sure' : 'unsure',
        reason: { kind: 'learned' },
      };
    }
  }

  if (context.model) {
    const options = [...context.allowed];
    const picked = context.model(line.name, options);
    const categoryId = picked === null ? undefined : options[picked];
    if (ok(categoryId)) return { categoryId, itemKind: null, source: 'model', band: 'unsure', reason: { kind: 'model' } };
  }

  return { categoryId: context.fallbackCategoryId, itemKind: null, source: 'fallback', band: 'unsure', reason: { kind: 'fallback' } };
}

export function detectLines(lines: readonly DetectLine[], context: DetectContext): Map<string, LineCategory> {
  return new Map(lines.map((line) => [line.id, detectLine(line, context)]));
}

/** A line the user placed by hand. */
export function userLineCategory(categoryId: string, itemKind: ItemKind | null = null): LineCategory {
  return { categoryId, itemKind, source: 'user', band: 'sure', reason: { kind: 'user' } };
}

// ---- Shares and the invoice category (D-107, D-120) ----

export interface CategoryShare {
  readonly categoryId: string;
  readonly totalMinor: number;
  readonly lineCount: number;
  /** Whole percent of the lines' sum, rounded down; 0 when the lines add up to nothing. */
  readonly percent: number;
  readonly unsureCount: number;
}

/** Categories of the lines, largest first (ties by first appearance). */
export function categoryShares(
  lines: readonly DetectLine[],
  categories: ReadonlyMap<string, Pick<LineCategory, 'categoryId' | 'band'>>,
): CategoryShare[] {
  const order: string[] = [];
  const sums = new Map<string, { total: number; count: number; unsure: number }>();
  let sum = 0;
  for (const line of lines) {
    const placed = categories.get(line.id);
    if (placed === undefined) continue;
    const amount = line.totalMinor ?? 0;
    sum += amount;
    let entry = sums.get(placed.categoryId);
    if (entry === undefined) {
      entry = { total: 0, count: 0, unsure: 0 };
      sums.set(placed.categoryId, entry);
      order.push(placed.categoryId);
    }
    entry.total += amount;
    entry.count += 1;
    if (placed.band === 'unsure') entry.unsure += 1;
  }
  return order
    .map((categoryId) => {
      const entry = sums.get(categoryId) ?? { total: 0, count: 0, unsure: 0 };
      return {
        categoryId,
        totalMinor: entry.total,
        lineCount: entry.count,
        percent: sum > 0 ? Math.floor((entry.total * 100) / sum) : 0,
        unsureCount: entry.unsure,
      };
    })
    .sort((a, b) => b.totalMinor - a.totalMinor || order.indexOf(a.categoryId) - order.indexOf(b.categoryId));
}

export type InvoiceCategorySource = 'items' | 'usual' | 'shop' | 'model' | 'none';

export interface InvoiceCategoryInput {
  readonly shares: readonly CategoryShare[];
  /** The category the user filed this shop under most often, if any. */
  readonly usualAtShop: string | null;
  readonly shopType: ShopType | null;
  readonly allowed: ReadonlySet<string>;
  readonly model?: (() => string | null) | null;
}

/**
 * One category for the whole receipt (D-120): what the items say, then what the user usually
 * files this shop under, then the shop type, then the model; otherwise the user picks.
 * "What the items say" needs a line category that is not only a fallback.
 */
export function invoiceCategory(input: InvoiceCategoryInput): { readonly categoryId: string | null; readonly source: InvoiceCategorySource } {
  const top = input.shares[0];
  if (top !== undefined && top.unsureCount < top.lineCount && input.allowed.has(top.categoryId)) {
    return { categoryId: top.categoryId, source: 'items' };
  }
  if (input.usualAtShop !== null && input.allowed.has(input.usualAtShop)) return { categoryId: input.usualAtShop, source: 'usual' };
  const byShop = input.shopType === null ? null : SHOP_TYPE_CATEGORY[input.shopType];
  if (byShop !== null && input.allowed.has(byShop)) return { categoryId: byShop, source: 'shop' };
  const picked = input.model?.() ?? null;
  if (picked !== null && input.allowed.has(picked)) return { categoryId: picked, source: 'model' };
  return { categoryId: null, source: 'none' };
}
