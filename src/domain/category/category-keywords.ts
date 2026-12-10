import type { DefaultCategoryId } from './default-categories';

/**
 * Words that point to a default category, in English, Bangla and Banglish (Bangla typed in Latin
 * letters, several spellings). Matched against whole tokens of the payee and description after
 * `tokenize`. Shared later with the voice parser's category synonyms (SRS §7.4).
 *
 * Keep each word under one category only; a test checks this.
 */
export const CATEGORY_KEYWORDS: Readonly<Record<DefaultCategoryId, readonly string[]>> = {
  cat_food: [
    'food', 'lunch', 'dinner', 'breakfast', 'snack', 'snacks', 'coffee', 'tea', 'cha', 'biryani', 'biriyani',
    'kacchi', 'tehari', 'fuchka', 'phuchka', 'chotpoti', 'singara', 'samosa', 'nasta', 'khabar', 'খাবার', 'নাস্তা', 'চা', 'কফি', 'বিরিয়ানি', 'কাচ্চি', 'তেহারি', 'ফুচকা', 'সিঙ্গারা', 'দুপুরের', 'রাতের',
  ],
  cat_groceries: [
    'grocery', 'groceries', 'bazar', 'bajar', 'market', 'vegetables', 'sobji', 'shobji', 'fish', 'mach', 'mangsho', 'meat', 'chicken',
    'murgi', 'rice', 'chal', 'dal', 'daal', 'oil', 'tel', 'egg', 'dim', 'milk', 'dudh', 'onion', 'peyaj', 'piaj', 'shwapno', 'agora',
    'meena', 'unimart', 'chaldal', 'বাজার', 'মুদি', 'সবজি', 'মাছ', 'মাংস', 'মুরগি', 'চাল', 'ডাল', 'ডিম', 'দুধ', 'পেঁয়াজ',
  ],
  cat_transportation: [
    'rickshaw', 'riksha', 'rikshaw', 'bus', 'cng', 'uber', 'pathao', 'obhai', 'taxi', 'cab', 'train', 'metro', 'launch', 'ferry',
    'fare', 'vara', 'fuel', 'petrol', 'octane', 'diesel', 'parking', 'toll', 'রিকশা', 'বাস', 'সিএনজি', 'ট্রেন', 'মেট্রো',
    'লঞ্চ', 'পাঠাও', 'উবার',
  ],
  cat_shopping: [
    'shopping', 'clothes', 'cloth', 'dress', 'shirt', 'shoes', 'juta', 'kapor', 'jama', 'daraz', 'aarong', 'mall', 'gadget', 'electronics',
    'কেনাকাটা', 'কাপড়', 'জামা', 'জুতা', 'শাড়ি', 'শপিং',
  ],
  cat_housing: ['rent', 'house', 'flat', 'basha', 'bari', 'landlord', 'ভাড়া', 'বাসা', 'বাড়ি', 'বাড়িভাড়া', 'বাসাভাড়া'],
  cat_utilities: [
    'electricity', 'electric', 'current', 'bidyut', 'desco', 'dpdc', 'water', 'wasa', 'gas', 'titas', 'internet', 'wifi', 'broadband',
    'mobile', 'recharge', 'flexiload', 'bill', 'বিদ্যুৎ', 'কারেন্ট', 'পানি', 'গ্যাস', 'ইন্টারনেট', 'রিচার্জ', 'বিল',
  ],
  cat_healthcare: [
    'doctor', 'hospital', 'clinic', 'medicine', 'pharmacy', 'osudh', 'oshudh', 'diagnostic', 'dental', 'lazz', 'ডাক্তার',
    'হাসপাতাল', 'ওষুধ', 'ঔষধ', 'ফার্মেসি', 'ক্লিনিক',
  ],
  cat_education: [
    'school', 'college', 'university', 'tuition', 'coaching', 'fees', 'book', 'books', 'boi', 'exam', 'course', 'স্কুল', 'কলেজ',
    'টিউশন', 'কোচিং', 'বই', 'পরীক্ষা',
  ],
  cat_entertainment: ['movie', 'cinema', 'netflix', 'spotify', 'game', 'concert', 'trip', 'tour', 'sinema', 'সিনেমা', 'খেলা', 'ভ্রমণ'],
  cat_family: ['family', 'parents', 'abba', 'amma', 'baba', 'gift', 'eid', 'salami', 'পরিবার', 'বাবা', 'মা', 'উপহার', 'সালামি', 'ঈদ'],
  cat_salary: ['salary', 'beton', 'payroll', 'bonus', 'বেতন', 'বোনাস'],
  cat_freelance: ['freelance', 'upwork', 'fiverr', 'client', 'project', 'invoice', 'ফ্রিল্যান্স'],
  cat_other: [],
  // Added with the parent groups (D-104).
  cat_household: ['household', 'detergent', 'cleaner', 'tissue', 'harpic', 'vim', 'wheel', 'rin', 'surf', 'lizol', 'aerosol', 'coil', 'ডিটারজেন্ট', 'টিস্যু'],
  cat_personal_care: ['salon', 'parlour', 'parlor', 'barber', 'shampoo', 'toothpaste', 'cosmetics', 'lotion', 'sunsilk', 'lifebuoy', 'pepsodent', 'সেলুন', 'পার্লার', 'শ্যাম্পু'],
  cat_eating_out: ['restaurant', 'cafe', 'burger', 'pizza', 'foodpanda', 'kfc', 'starbucks', 'hotel', 'dine', 'রেস্টুরেন্ট', 'হোটেল'],
  // Only Pocket Check files entries here; the suggester never proposes it.
  cat_untracked: [],
};

const KEYWORD_INDEX: ReadonlyMap<string, DefaultCategoryId> = new Map(
  (Object.entries(CATEGORY_KEYWORDS) as [DefaultCategoryId, readonly string[]][]).flatMap(([id, words]) =>
    words.map((word) => [word, id] as const),
  ),
);

/** Default categories named by keywords among the tokens, with the word that matched, in token order. */
export function keywordHits(tokens: readonly string[]): { readonly categoryId: DefaultCategoryId; readonly word: string }[] {
  const hits: { categoryId: DefaultCategoryId; word: string }[] = [];
  for (const token of tokens) {
    const categoryId = KEYWORD_INDEX.get(token);
    if (categoryId !== undefined && !hits.some((hit) => hit.categoryId === categoryId)) hits.push({ categoryId, word: token });
  }
  return hits;
}
