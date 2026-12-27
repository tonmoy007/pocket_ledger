import { ITEM_KINDS, type ItemKind } from '@/domain/lines/item-kinds';

/** The parts of a bazaar the list is grouped by, in the order they are usually walked (D-259). */
export const LIST_GROUPS = ['vegetables', 'fishMeat', 'dryGoods', 'household', 'other'] as const;
export type ListGroup = (typeof LIST_GROUPS)[number];

const GROUP_OF: Readonly<Record<ItemKind, ListGroup>> = {
  vegetables_fruit: 'vegetables',
  fish_meat: 'fishMeat',
  eggs_dairy: 'fishMeat',
  rice_grains: 'dryGoods',
  flour_bread: 'dryGoods',
  lentils: 'dryGoods',
  oil_ghee: 'dryGoods',
  spices_salt: 'dryGoods',
  sugar_sweets: 'dryGoods',
  snacks: 'dryGoods',
  drinks: 'dryGoods',
  tea_coffee: 'dryGoods',
  prepared_food: 'dryGoods',
  baby: 'household',
  cleaning: 'household',
  kitchen_disposables: 'household',
  home_supplies: 'household',
  cooking_gas: 'household',
  toiletries: 'household',
  cosmetics: 'household',
  medicine: 'household',
  medical_supplies: 'household',
  mobile_recharge: 'other',
  stationery: 'other',
  books: 'other',
  clothing: 'other',
  electronics: 'other',
  fuel: 'other',
};

export function listGroup(kind: string | null): ListGroup {
  const known = ITEM_KINDS.find((candidate) => candidate === kind);
  return known === undefined ? 'other' : GROUP_OF[known];
}

/** Rows by group, each group in the order the rows came. Empty groups are left out. */
export function groupRows<T>(rows: readonly T[], kindOf: (row: T) => string | null): { readonly group: ListGroup; readonly rows: readonly T[] }[] {
  return LIST_GROUPS.map((group) => ({ group, rows: rows.filter((row) => listGroup(kindOf(row)) === group) })).filter((entry) => entry.rows.length > 0);
}
