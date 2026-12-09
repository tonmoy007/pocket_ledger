import { addDays, type LocalDate } from '@/domain/date/local-date';

import type { Category } from './category';
import type { CategoryIcon } from './category-style';

/** How often a category was used for one transaction type, from confirmed live entries. */
export interface CategoryUsage {
  readonly categoryId: string;
  /** Entries in the usage window. */
  readonly uses: number;
  /** Date of the newest entry in the window. */
  readonly lastUsed: LocalDate;
}

/** Days of history the ranking looks at. */
export const USAGE_WINDOW_DAYS = 90;
const RECENT_DAYS = 7;
/** A category used in the last week gets this many extra points: today's habits beat last quarter's. */
const RECENT_BONUS = 3;

/**
 * Orders categories for the picker: pinned ones first in the user's order, then the most used in
 * the last 90 days (recent use counts extra), then the rest in the user's order. Deterministic:
 * ties keep the user's order.
 */
export function rankCategories(categories: readonly Category[], usage: readonly CategoryUsage[], today: LocalDate): Category[] {
  const recentFrom = addDays(today, -RECENT_DAYS);
  const score = new Map(usage.map((entry) => [entry.categoryId, entry.uses + (entry.lastUsed >= recentFrom ? RECENT_BONUS : 0)]));
  const position = new Map(categories.map((category, index) => [category.id, index]));
  const order = (category: Category) => position.get(category.id) ?? 0;

  return [...categories].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (!a.pinned) {
      const difference = (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0);
      if (difference !== 0) return difference;
    }
    return order(a) - order(b);
  });
}

/** Lower-case, width-folded text for matching what the user types against names. */
export function searchKey(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
}

/**
 * True when every word the user typed starts a word of one of the names (so "gro" finds
 * Groceries and "বা" finds বাজার). An empty query matches everything.
 */
export function matchesSearch(query: string, names: readonly string[]): boolean {
  const words = searchKey(query)
    .split(' ')
    .filter((word) => word.length > 0);
  if (words.length === 0) return true;
  const nameWords = names.flatMap((name) => searchKey(name).split(' '));
  return words.every((word) => nameWords.some((nameWord) => nameWord.startsWith(word)));
}

/**
 * Icon guesses for a new category from words in its name, in English, Bangla and Banglish.
 * Checked in order; the first hit wins.
 */
const ICON_HINTS: readonly (readonly [readonly string[], CategoryIcon])[] = [
  [['gym', 'fitness', 'sport', 'জিম', 'ব্যায়াম'], 'dumbbell'],
  [['rickshaw', 'riksha', 'rikshaw', 'রিকশা', 'cng'], 'rickshaw'],
  [['bike', 'motor', 'pathao', 'বাইক'], 'motorbike'],
  [['bus', 'বাস', 'transport', 'যাতায়াত'], 'bus'],
  [['uber', 'taxi', 'cab', 'car', 'গাড়ি'], 'car'],
  [['train', 'metro', 'rail', 'ট্রেন', 'মেট্রো'], 'train'],
  [['flight', 'air', 'travel', 'tour', 'trip', 'ভ্রমণ'], 'airplane'],
  [['fuel', 'petrol', 'octane', 'diesel', 'gas station', 'তেল'], 'gas-station'],
  [['tea', 'cha', 'চা'], 'tea'],
  [['coffee', 'cafe', 'কফি'], 'coffee'],
  [['fruit', 'ফল'], 'food-apple'],
  [['food', 'khabar', 'lunch', 'dinner', 'breakfast', 'restaurant', 'biryani', 'kacchi', 'খাবার', 'নাস্তা'], 'silverware-fork-knife'],
  [['bazar', 'bajar', 'grocery', 'groceries', 'market', 'বাজার', 'মুদি'], 'cart'],
  [['vegetable', 'sobji', 'সবজি', 'fish', 'mach', 'মাছ'], 'basket'],
  [['cloth', 'dress', 'shirt', 'kapor', 'কাপড়', 'জামা'], 'tshirt-crew'],
  [['shop', 'shopping', 'কেনাকাটা'], 'shopping'],
  [['rent', 'bhara', 'ভাড়া', 'house', 'home', 'বাসা'], 'home'],
  [['electric', 'current', 'bidyut', 'বিদ্যুৎ', 'কারেন্ট'], 'lightning-bolt'],
  [['water', 'pani', 'পানি'], 'water'],
  [['gas', 'গ্যাস'], 'fire'],
  [['internet', 'wifi', 'broadband', 'ইন্টারনেট'], 'wifi'],
  [['mobile', 'phone', 'recharge', 'flexiload', 'মোবাইল', 'রিচার্জ'], 'cellphone'],
  [['tv', 'dish', 'netflix', 'টিভি'], 'television'],
  [['medicine', 'pharmacy', 'osudh', 'oshudh', 'ওষুধ'], 'pill'],
  [['doctor', 'hospital', 'clinic', 'health', 'ডাক্তার', 'হাসপাতাল'], 'hospital-box'],
  [['school', 'college', 'university', 'tuition', 'fee', 'স্কুল', 'টিউশন'], 'school'],
  [['book', 'boi', 'বই'], 'book-open-variant'],
  [['movie', 'cinema', 'সিনেমা'], 'movie-open'],
  [['game', 'gaming', 'খেলা'], 'gamepad-variant'],
  [['music', 'গান'], 'music'],
  [['gift', 'upohar', 'উপহার'], 'gift'],
  [['baby', 'child', 'kids', 'বাচ্চা', 'শিশু'], 'baby-carriage'],
  [['pet', 'cat', 'dog', 'বিড়াল', 'কুকুর'], 'paw'],
  [['salon', 'parlour', 'parlor', 'beauty', 'পার্লার'], 'face-woman-shimmer'],
  [['haircut', 'barber', 'চুল'], 'content-cut'],
  [['laundry', 'dhopa', 'লন্ড্রি'], 'washing-machine'],
  [['repair', 'servicing', 'মেরামত'], 'tools'],
  [['garden', 'plant', 'গাছ'], 'sprout'],
  [['charity', 'donation', 'zakat', 'sadaqah', 'দান', 'যাকাত'], 'charity'],
  [['mosque', 'masjid', 'মসজিদ'], 'mosque'],
  [['family', 'parents', 'ma', 'baba', 'পরিবার', 'বাবা', 'মা'], 'account-group'],
  [['salary', 'beton', 'বেতন'], 'cash'],
  [['freelance', 'upwork', 'fiverr', 'ফ্রিল্যান্স'], 'laptop'],
  [['business', 'office', 'ব্যবসা', 'অফিস'], 'briefcase'],
  [['bank', 'ব্যাংক'], 'bank'],
  [['saving', 'savings', 'dps', 'সঞ্চয়'], 'piggy-bank'],
  [['card', 'credit', 'emi', 'কার্ড'], 'credit-card'],
  [['loan', 'rin', 'ঋণ', 'ধার'], 'hand-coin'],
  [['refund', 'cashback', 'ফেরত'], 'cash-refund'],
  [['invest', 'stock', 'share', 'বিনিয়োগ'], 'chart-line'],
  [['love', 'প্রেম'], 'heart'],
  [['ticket', 'event', 'টিকিট'], 'ticket'],
];

/** An icon that fits the name, or null when no word in it is known. */
export function guessIcon(name: string): CategoryIcon | null {
  const words = searchKey(name)
    .split(/[\s/,&+-]+/)
    .filter((word) => word.length > 0);
  for (const [hints, icon] of ICON_HINTS) {
    if (hints.some((hint) => (hint.includes(' ') ? searchKey(name).includes(hint) : words.includes(hint)))) return icon;
  }
  return null;
}
