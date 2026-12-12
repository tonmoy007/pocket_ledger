import type { DefaultCategoryId } from '@/domain/category/default-categories';

/** An expense typed by hand: what the entry form sends the category suggester. */
export interface CategoryCase {
  readonly merchant: string;
  readonly description: string;
  readonly expected: DefaultCategoryId;
  /** English, or Bangla typed in Latin letters. */
  readonly language: 'en' | 'latin';
}

const c = (merchant: string, description: string, expected: DefaultCategoryId, language: 'en' | 'latin' = 'en'): CategoryCase => ({
  merchant,
  description,
  expected,
  language,
});

export const CATEGORY_CASES: readonly CategoryCase[] = [
  // Food and eating out
  c('Star Kabab', 'dinner with friends', 'cat_eating_out'),
  c('Takeout', 'burger and fries', 'cat_eating_out'),
  c('Cafe Mocha', 'cappuccino', 'cat_eating_out'),
  c('Sultan Dine', 'kacchi', 'cat_eating_out', 'latin'),
  c('Office canteen', 'lunch', 'cat_food'),
  c('Tong dokan', 'cha ar biskut', 'cat_food', 'latin'),
  c('Fuchka mama', 'fuchka', 'cat_food', 'latin'),
  c('Hotel Al Razzak', 'bhat mangsho', 'cat_eating_out', 'latin'),
  c('Pizza place', 'medium pepperoni', 'cat_eating_out'),
  c('Bakery', 'cake for evening', 'cat_food'),
  // Groceries
  c('Shwapno', 'weekly bazar', 'cat_groceries', 'latin'),
  c('Karwan Bazar', 'sobji ar mach', 'cat_groceries', 'latin'),
  c('Corner store', 'atta, sugar, salt', 'cat_groceries'),
  c('Mudi dokan', 'chal dal tel', 'cat_groceries', 'latin'),
  c('Fruit stall', 'mangoes and bananas', 'cat_groceries'),
  c('Milkman', 'monthly milk', 'cat_groceries'),
  c('Kacha bazar', 'alu peyaj', 'cat_groceries', 'latin'),
  c('Meat shop', 'beef 2 kg', 'cat_groceries'),
  // Transport
  c('Pathao', 'ride to office', 'cat_transportation'),
  c('Rickshaw', '', 'cat_transportation', 'latin'),
  c('CNG', 'Mirpur to Gulshan', 'cat_transportation'),
  c('Shohoz', 'bus ticket to Sylhet', 'cat_transportation'),
  c('Petrol pump', 'octane full tank', 'cat_transportation'),
  c('Dhaka Metro', 'rapid pass top up', 'cat_transportation'),
  c('Launch ghat', 'cabin to Barishal', 'cat_transportation'),
  c('Car wash', 'monthly service', 'cat_transportation'),
  // Bills and home
  c('DESCO', 'prepaid meter', 'cat_utilities'),
  c('Link3', 'home broadband', 'cat_utilities'),
  c('Grameenphone', 'recharge', 'cat_utilities'),
  c('Titas', 'gas bill', 'cat_utilities'),
  c('Landlord', 'basha vara', 'cat_housing', 'latin'),
  c('Building office', 'service charge', 'cat_housing'),
  c('Darwan', 'guard salary share', 'cat_housing'),
  c('Bua', 'kajer bua beton', 'cat_household', 'latin'),
  c('Hardware shop', 'bulb and switch', 'cat_household'),
  c('Gas cylinder', 'LPG refill', 'cat_utilities'),
  // Health and care
  c('Lazz Pharma', 'napa and seclo', 'cat_healthcare'),
  c('Popular Diagnostic', 'blood test', 'cat_healthcare'),
  c('Dental clinic', 'scaling', 'cat_healthcare'),
  c('Salon', 'haircut', 'cat_personal_care'),
  c('Persona', 'facial', 'cat_personal_care'),
  c('Cosmetics shop', 'face wash and lotion', 'cat_personal_care'),
  // Shopping
  c('Aarong', 'panjabi for Eid', 'cat_shopping'),
  c('Bata', 'sandals', 'cat_shopping'),
  c('Daraz', 'phone case', 'cat_shopping'),
  c('Tailor', 'blouse stitching', 'cat_shopping'),
  c('Ryans', 'mouse and keyboard', 'cat_shopping'),
  // Education
  c('Coaching center', 'monthly fee', 'cat_education'),
  c('Nilkhet', 'used textbooks', 'cat_education'),
  c('School', 'exam fee', 'cat_education'),
  c('Udemy', 'online course', 'cat_education'),
  // Fun
  c('Star Cineplex', 'two tickets', 'cat_entertainment'),
  c('Netflix', 'monthly plan', 'cat_entertainment'),
  c('Cox trip', 'hotel two nights', 'cat_entertainment'),
  c('Bowling', 'with cousins', 'cat_entertainment'),
  // Family and giving
  c('Ammu', 'taka pathalam bari te', 'cat_family', 'latin'),
  c('Bhaiya', 'eid salami', 'cat_family', 'latin'),
  c('Wedding', 'gift for cousin', 'cat_family'),
];
