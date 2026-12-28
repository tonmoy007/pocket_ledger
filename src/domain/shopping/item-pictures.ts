import type { ItemKind } from '@/domain/lines/item-kinds';

import { builtinByName, builtinItem } from './item-list';
import { itemNameKey } from './item-name';

/**
 * The colour pictures an item can have (D-296), one PNG each in `assets/item-pictures`. The first ones
 * belong to the bundled items, in the order of their list; the rest are for everything else people buy.
 */
export const ITEM_PICTURES = [
  'cooked-rice',
  'flour-bag',
  'bread',
  'bagel',
  'flatbread',
  'steaming-bowl',
  'spaghetti',
  'sheaf-of-rice',
  'bowl-with-spoon',
  'lentils',
  'oil',
  'jar',
  'salt',
  'honey-pot',
  'powder',
  'herb',
  'egg',
  'glass-of-milk',
  'butter',
  'cheese-wedge',
  'poultry-leg',
  'cut-of-meat',
  'meat-on-bone',
  'fish',
  'shrimp',
  'potato',
  'onion',
  'garlic',
  'ginger-root',
  'green-chilli',
  'hot-pepper',
  'tomato',
  'eggplant',
  'carrot',
  'cucumber',
  'cauliflower',
  'cabbage',
  'radish',
  'hyacinth-beans',
  'long-beans',
  'okra',
  'bitter-gourd',
  'bottle-gourd',
  'pumpkin',
  'pointed-gourd',
  'ridge-gourd',
  'papaya',
  'taro',
  'leafy-green',
  'red-amaranth',
  'onion-flower',
  'broccoli',
  'bell-pepper',
  'pea-pod',
  'ear-of-corn',
  'mushroom',
  'lemon',
  'banana',
  'red-apple',
  'tangerine',
  'mango',
  'guava',
  'grapes',
  'watermelon',
  'pineapple',
  'pomegranate',
  'dates',
  'coconut',
  'green-coconut',
  'peanuts',
  'teacup',
  'hot-beverage',
  'cup-with-straw',
  'beverage-box',
  'droplet',
  'cookie',
  'french-fries',
  'shortcake',
  'chocolate-bar',
  'ice-cream',
  'candy',
  'baby-bottle',
  'baby',
  'roll-of-paper',
  'basket',
  'soap',
  'sponge',
  'lotion-bottle',
  'toilet',
  'broom',
  'wastebasket',
  'fire',
  'mosquito',
  'light-bulb',
  'battery',
  'candle',
  'toothbrush',
  'razor',
  'pill',
  'notebook',
  'pen',
  'house',
  'mobile-phone',
  'lipstick',
  'stethoscope',
  'books',
  't-shirt',
  'electric-plug',
  'pot-of-food',
  'fuel-pump',
  'coat',
  'jeans',
  'dress',
  'sari',
  'running-shoe',
  'thong-sandal',
  'handbag',
  'glasses',
  'watch',
  'hospital',
  'syringe',
  'adhesive-bandage',
  'tooth',
  'laptop',
  'headphone',
  'bus',
  'automobile',
  'bicycle',
  'airplane',
  'couch-and-lamp',
  'bed',
  'wrapped-gift',
  'teddy-bear',
  'scissors',
  'hammer-and-wrench',
  'bouquet',
  'cat-face',
  'dog-face',
  'soccer-ball',
  'key',
  'pizza',
  'hamburger',
  'umbrella',
  'ring',
] as const;

export type ItemPictureName = (typeof ITEM_PICTURES)[number];

export function isItemPicture(value: string): value is ItemPictureName {
  return (ITEM_PICTURES as readonly string[]).includes(value);
}

/** For an item only its kind is known of. */
const KIND_PICTURE: Readonly<Record<ItemKind, ItemPictureName>> = {
  rice_grains: 'cooked-rice',
  flour_bread: 'bread',
  lentils: 'lentils',
  oil_ghee: 'oil',
  spices_salt: 'powder',
  sugar_sweets: 'candy',
  fish_meat: 'meat-on-bone',
  eggs_dairy: 'glass-of-milk',
  vegetables_fruit: 'leafy-green',
  snacks: 'cookie',
  drinks: 'cup-with-straw',
  tea_coffee: 'teacup',
  baby: 'baby-bottle',
  cleaning: 'sponge',
  kitchen_disposables: 'roll-of-paper',
  home_supplies: 'house',
  cooking_gas: 'fire',
  mobile_recharge: 'mobile-phone',
  toiletries: 'soap',
  cosmetics: 'lipstick',
  medicine: 'pill',
  medical_supplies: 'stethoscope',
  stationery: 'pen',
  books: 'books',
  clothing: 't-shirt',
  electronics: 'electric-plug',
  prepared_food: 'pot-of-food',
  fuel: 'fuel-pump',
};

/** Words that say what a thing is when it is not on the bundled list. */
const WORD_PICTURES: Partial<Readonly<Record<ItemPictureName, readonly string[]>>> = {
  coat: ['jacket', 'coat', 'sweater', 'hoodie', 'blazer', 'জ্যাকেট', 'সোয়েটার'],
  't-shirt': ['shirt', 'tshirt', 'panjabi', 'শার্ট', 'পাঞ্জাবি'],
  jeans: ['jeans', 'pant', 'pants', 'trouser', 'trousers', 'প্যান্ট'],
  dress: ['dress', 'kameez', 'kurti', 'জামা'],
  sari: ['sari', 'saree', 'শাড়ি'],
  'running-shoe': ['shoe', 'shoes', 'sneaker', 'sneakers', 'জুতা'],
  'thong-sandal': ['sandal', 'sandals', 'slippers', 'স্যান্ডেল'],
  handbag: ['handbag', 'purse', 'backpack'],
  glasses: ['glasses', 'sunglasses', 'spectacles', 'চশমা'],
  watch: ['watch', 'ঘড়ি'],
  stethoscope: ['doctor', 'checkup', 'ডাক্তার'],
  hospital: ['hospital', 'clinic', 'হাসপাতাল'],
  tooth: ['dentist', 'dental'],
  syringe: ['vaccine', 'injection', 'টিকা'],
  pill: ['medicine', 'medicines', 'tablet', 'tablets', 'capsule', 'capsules', 'ওষুধ', 'ঔষধ'],
  'adhesive-bandage': ['bandage'],
  books: ['book', 'books', 'বই'],
  laptop: ['laptop', 'computer'],
  'mobile-phone': ['phone', 'mobile', 'recharge', 'মোবাইল', 'রিচার্জ'],
  headphone: ['headphone', 'headphones', 'earphone', 'earphones', 'earbuds'],
  'electric-plug': ['charger', 'cable', 'multiplug'],
  bus: ['bus', 'বাস'],
  automobile: ['taxi', 'uber', 'cng'],
  bicycle: ['bicycle', 'cycle', 'rickshaw', 'সাইকেল', 'রিকশা'],
  airplane: ['flight'],
  'wrapped-gift': ['gift', 'উপহার'],
  'teddy-bear': ['toy', 'toys', 'খেলনা'],
  scissors: ['haircut', 'salon', 'scissors'],
  bouquet: ['flower', 'flowers', 'ফুল'],
  pizza: ['pizza'],
  hamburger: ['burger', 'burgers'],
  umbrella: ['umbrella', 'ছাতা'],
};

let words: ReadonlyMap<string, ItemPictureName> | null = null;

function pictureOfWord(word: string): ItemPictureName | undefined {
  words ??= new Map(ITEM_PICTURES.flatMap((picture) => (WORD_PICTURES[picture] ?? []).map((name) => [itemNameKey(name) ?? name, picture] as const)));
  return words.get(word);
}

/** "5", "5kg" and "ml" say how much, not what. */
const AMOUNT_WORD = /^(\d+(\.\d+)?)?(kg|g|gm|gms|l|lt|ltr|ml|pc|pcs|pack|pkt)?$/;

/**
 * A picture from what the item is called: a bundled item at the end of the name, where English and
 * Bangla put the thing itself ("Boal fish", but not "Fish sauce"), then a word that says what it is.
 */
function pictureByName(name: string): ItemPictureName | null {
  const parts = (itemNameKey(name) ?? '').split(' ').filter((word) => !AMOUNT_WORD.test(word));
  for (let from = 0; from < parts.length; from += 1) {
    const picture = builtinByName(parts.slice(from).join(' '))?.picture;
    if (picture !== undefined && isItemPicture(picture)) return picture;
  }
  for (const word of parts) {
    const picture = pictureOfWord(word);
    if (picture !== undefined) return picture;
  }
  return null;
}

/** What is known of an item, or of a line that is not an item yet. */
export interface PicturedItem {
  readonly name: string | null;
  readonly builtinKey: string | null;
  /** What the user picked: a picture, or one of the line icons. */
  readonly icon: string | null;
  readonly itemKind?: string | null;
}

/** The app's own picture for an item, or null when only its first letter can stand for it. */
export function defaultPicture(item: Omit<PicturedItem, 'icon'>): ItemPictureName | null {
  const builtin = item.builtinKey === null ? null : builtinItem(item.builtinKey);
  if (builtin !== null && isItemPicture(builtin.picture)) return builtin.picture;
  const named = item.name === null ? null : pictureByName(item.name);
  if (named !== null) return named;
  const kind = item.itemKind ?? null;
  return kind !== null && Object.hasOwn(KIND_PICTURE, kind) ? KIND_PICTURE[kind as ItemKind] : null;
}
