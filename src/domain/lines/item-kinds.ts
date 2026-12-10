import type { DefaultCategoryId } from '@/domain/category/default-categories';

/**
 * Hidden item kinds (D-105): what a receipt line is, finer than a category. The user never manages
 * them; each maps to a default category. They let ideas talk about "snacks inside your bazaar" and
 * let Bazaar Memory (H4) compare like with like.
 */
export const ITEM_KINDS = [
  'rice_grains',
  'flour_bread',
  'lentils',
  'oil_ghee',
  'spices_salt',
  'sugar_sweets',
  'fish_meat',
  'eggs_dairy',
  'vegetables_fruit',
  'snacks',
  'drinks',
  'tea_coffee',
  'baby',
  'cleaning',
  'kitchen_disposables',
  'home_supplies',
  'cooking_gas',
  'mobile_recharge',
  'toiletries',
  'cosmetics',
  'medicine',
  'medical_supplies',
  'stationery',
  'books',
  'clothing',
  'electronics',
  'prepared_food',
  'fuel',
] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];

export const ITEM_KIND_CATEGORY: Readonly<Record<ItemKind, DefaultCategoryId>> = {
  rice_grains: 'cat_groceries',
  flour_bread: 'cat_groceries',
  lentils: 'cat_groceries',
  oil_ghee: 'cat_groceries',
  spices_salt: 'cat_groceries',
  sugar_sweets: 'cat_groceries',
  fish_meat: 'cat_groceries',
  eggs_dairy: 'cat_groceries',
  vegetables_fruit: 'cat_groceries',
  snacks: 'cat_groceries',
  drinks: 'cat_groceries',
  tea_coffee: 'cat_groceries',
  baby: 'cat_family',
  cleaning: 'cat_household',
  kitchen_disposables: 'cat_household',
  home_supplies: 'cat_household',
  cooking_gas: 'cat_utilities',
  mobile_recharge: 'cat_utilities',
  toiletries: 'cat_personal_care',
  cosmetics: 'cat_personal_care',
  medicine: 'cat_healthcare',
  medical_supplies: 'cat_healthcare',
  stationery: 'cat_education',
  books: 'cat_education',
  clothing: 'cat_shopping',
  electronics: 'cat_shopping',
  prepared_food: 'cat_eating_out',
  fuel: 'cat_transportation',
};

export function isItemKind(value: string): value is ItemKind {
  return (ITEM_KINDS as readonly string[]).includes(value);
}
