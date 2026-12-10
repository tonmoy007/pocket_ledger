import { z } from 'zod';

import lineListJson from './data/line-list.json';
import shopListJson from './data/shop-list.json';
import { ITEM_KIND_CATEGORY, ITEM_KINDS, type ItemKind } from './item-kinds';
import { lineTokens } from './normalize';

/**
 * The bundled, versioned lists (D-106, D-112, D-119): product words, phrases and single-purpose
 * brands that point to an item kind, and shop chains with their shop type. Both ship inside the
 * app and are checked with Zod when first used, like any other input.
 */

const kindSchema = z.enum(ITEM_KINDS);
const keyRecord = z.record(z.string().min(1).max(60), kindSchema);

export const lineListSchema = z.object({
  version: z.number().int().positive(),
  note: z.string(),
  words: keyRecord,
  phrases: keyRecord,
  brands: keyRecord,
});
export type LineList = z.infer<typeof lineListSchema>;

export const SHOP_TYPES = ['supershop', 'pharmacy', 'fashion', 'restaurant', 'bookstore', 'electronics'] as const;
export type ShopType = (typeof SHOP_TYPES)[number];

export const shopListSchema = z.object({
  version: z.number().int().positive(),
  note: z.string(),
  shops: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        type: z.enum(SHOP_TYPES),
        keys: z.array(z.string().min(2).max(60)).min(1),
      }),
    )
    .min(1),
});
export type ShopList = z.infer<typeof shopListSchema>;
export type KnownShop = ShopList['shops'][number];

/**
 * What a shop type says about its lines (D-120). A supershop sells everything, so it says nothing.
 */
export const SHOP_TYPE_CATEGORY: Readonly<Record<ShopType, string | null>> = {
  supershop: null,
  pharmacy: 'cat_healthcare',
  fashion: 'cat_shopping',
  restaurant: 'cat_eating_out',
  bookstore: 'cat_education',
  electronics: 'cat_shopping',
};

let lineList: LineList | null = null;
let shopList: ShopList | null = null;

export function builtinLineList(): LineList {
  lineList ??= lineListSchema.parse(lineListJson);
  return lineList;
}

export function builtinShopList(): ShopList {
  shopList ??= shopListSchema.parse(shopListJson);
  return shopList;
}

export interface ListMatch {
  readonly kind: ItemKind;
  /** The list word, phrase or brand that matched, for the "why" line. */
  readonly key: string;
  readonly via: 'phrase' | 'word' | 'brand';
  /** False when two words of the line point to kinds in different categories. */
  readonly sure: boolean;
}

/**
 * Looks a line up in the built-in list: a two-word phrase first ("hair oil" is not cooking oil),
 * then single words, then brands. Words that disagree on the category make the match unsure, and
 * the first word wins only as a guess.
 */
export function matchLineList(name: string, list: LineList = builtinLineList()): ListMatch | null {
  const tokens = lineTokens(name);
  if (tokens.length === 0) return null;

  for (let index = 0; index + 1 < tokens.length; index += 1) {
    const phrase = `${tokens[index]} ${tokens[index + 1]}`;
    const kind = list.phrases[phrase];
    if (kind !== undefined) return { kind, key: phrase, via: 'phrase', sure: true };
  }

  const hits: { kind: ItemKind; key: string }[] = [];
  for (const token of tokens) {
    const kind = list.words[token];
    if (kind !== undefined) hits.push({ kind, key: token });
  }
  const first = hits[0];
  if (first !== undefined) {
    const categories = new Set(hits.map((hit) => ITEM_KIND_CATEGORY[hit.kind]));
    return { kind: first.kind, key: first.key, via: 'word', sure: categories.size === 1 };
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const two = index + 1 < tokens.length ? `${tokens[index]} ${tokens[index + 1]}` : null;
    const byTwo = two === null ? undefined : list.brands[two];
    if (two !== null && byTwo !== undefined) return { kind: byTwo, key: two, via: 'brand', sure: true };
    const token = tokens[index] as string;
    const byOne = list.brands[token];
    if (byOne !== undefined) return { kind: byOne, key: token, via: 'brand', sure: true };
  }
  return null;
}

/** Lower case, letters and digits only, single spaces: how shop names are compared. */
export function shopKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{M}\d]+/gu, ' ')
    .trim();
}

/** The known chain whose key appears as whole words in the printed shop name, if any. */
export function matchShopList(name: string, list: ShopList = builtinShopList()): KnownShop | null {
  const key = ` ${shopKey(name)} `;
  if (key.trim().length === 0) return null;
  let best: { shop: KnownShop; length: number } | null = null;
  for (const shop of list.shops) {
    for (const shopName of shop.keys) {
      const needle = ` ${shopKey(shopName)} `;
      if (key.includes(needle) && (best === null || needle.length > best.length)) best = { shop, length: needle.length };
    }
  }
  return best?.shop ?? null;
}
