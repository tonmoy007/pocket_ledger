import { z } from 'zod';

import { ITEM_KINDS } from '@/domain/lines/item-kinds';
import type { Language } from '@/domain/settings/settings';

import { ITEM_UNITS } from './amount';
import itemListJson from './data/item-list.json';
import { itemNameKey } from './item-name';

/**
 * The bundled list of common items (D-218): one entry per thing, with every name people write it by
 * in English, Bangla and Banglish. An entry becomes a row in `items` only when the user first uses
 * it. Checked with Zod when first read, like any other input.
 */
export const itemListSchema = z.object({
  version: z.number().int().positive(),
  note: z.string(),
  items: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z0-9-]{1,40}$/),
        en: z.string().min(1).max(60),
        bn: z.string().min(1).max(60),
        kind: z.enum(ITEM_KINDS),
        unit: z.enum(ITEM_UNITS),
        icon: z.string().min(1).max(60).optional(),
        names: z.array(z.string().min(1).max(60)),
      }),
    )
    .min(1),
});
export type BuiltinItem = z.infer<typeof itemListSchema>['items'][number];

interface Index {
  readonly items: readonly BuiltinItem[];
  readonly byKey: ReadonlyMap<string, BuiltinItem>;
  readonly byName: ReadonlyMap<string, BuiltinItem>;
}

let index: Index | null = null;

function builtinIndex(): Index {
  if (index === null) {
    const { items } = itemListSchema.parse(itemListJson);
    const byName = new Map<string, BuiltinItem>();
    for (const item of items) {
      for (const label of builtinLabels(item)) {
        const key = itemNameKey(label);
        if (key !== null && !byName.has(key)) byName.set(key, item);
      }
    }
    index = { items, byKey: new Map(items.map((item) => [item.key, item])), byName };
  }
  return index;
}

/** Every name of an entry, the two shown names first. */
export function builtinLabels(item: BuiltinItem): string[] {
  return [item.en, item.bn, ...item.names];
}

export function builtinItems(): readonly BuiltinItem[] {
  return builtinIndex().items;
}

export function builtinItem(key: string): BuiltinItem | null {
  return builtinIndex().byKey.get(key) ?? null;
}

export function builtinByName(nameKey: string): BuiltinItem | null {
  return builtinIndex().byName.get(nameKey) ?? null;
}

/** What an item is called on screen: the user's own name, else the bundled one in the app language. */
export function itemDisplayName(item: { readonly name: string | null; readonly builtinKey: string | null }, language: Language): string {
  if (item.name !== null) return item.name;
  const builtin = item.builtinKey === null ? null : builtinItem(item.builtinKey);
  return builtin === null ? '' : builtin[language];
}

/** The icon the user picked, else the bundled one, else none (a letter is shown). */
export function itemIcon(item: { readonly icon: string | null; readonly builtinKey: string | null }): string | null {
  if (item.icon !== null) return item.icon;
  return item.builtinKey === null ? null : (builtinItem(item.builtinKey)?.icon ?? null);
}
