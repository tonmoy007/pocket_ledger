export type CategoryType = 'income' | 'expense' | 'both';

export type DefaultCategoryId =
  | 'cat_food'
  | 'cat_groceries'
  | 'cat_transportation'
  | 'cat_shopping'
  | 'cat_housing'
  | 'cat_utilities'
  | 'cat_healthcare'
  | 'cat_education'
  | 'cat_entertainment'
  | 'cat_family'
  | 'cat_salary'
  | 'cat_freelance'
  | 'cat_other';

export interface DefaultCategory {
  readonly id: DefaultCategoryId;
  /** Canonical English name; UI shows the localized `categories.<id>` string. */
  readonly name: string;
  /** MaterialCommunityIcons glyph name. */
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
}

/**
 * Default categories from SRS §5.2. IDs are stable so seeding is idempotent and
 * localization can key off the ID. Never change an existing ID.
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { id: 'cat_food', name: 'Food', icon: 'silverware-fork-knife', color: '#E76F51', type: 'expense' },
  { id: 'cat_groceries', name: 'Groceries', icon: 'cart', color: '#2A9D8F', type: 'expense' },
  { id: 'cat_transportation', name: 'Transportation', icon: 'bus', color: '#457B9D', type: 'expense' },
  { id: 'cat_shopping', name: 'Shopping', icon: 'shopping', color: '#B5179E', type: 'expense' },
  { id: 'cat_housing', name: 'Housing', icon: 'home-city', color: '#6D597A', type: 'expense' },
  { id: 'cat_utilities', name: 'Utilities', icon: 'lightning-bolt', color: '#E9C46A', type: 'expense' },
  { id: 'cat_healthcare', name: 'Healthcare', icon: 'medical-bag', color: '#D62828', type: 'expense' },
  { id: 'cat_education', name: 'Education', icon: 'school', color: '#3A86FF', type: 'expense' },
  { id: 'cat_entertainment', name: 'Entertainment', icon: 'movie-open', color: '#FB8500', type: 'expense' },
  { id: 'cat_family', name: 'Family', icon: 'account-group', color: '#8338EC', type: 'expense' },
  { id: 'cat_salary', name: 'Salary', icon: 'cash', color: '#2B9348', type: 'income' },
  { id: 'cat_freelance', name: 'Freelance', icon: 'laptop', color: '#0077B6', type: 'income' },
  { id: 'cat_other', name: 'Other', icon: 'dots-horizontal-circle', color: '#6C757D', type: 'both' },
];
