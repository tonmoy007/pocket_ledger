import type { DefaultGroupId } from './groups';

export type CategoryType = 'income' | 'expense' | 'both';

/** `categories.spend_class` (D-52). The user can change it for any category. */
export type SpendClass = 'essential' | 'discretionary' | 'neutral';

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
  | 'cat_other'
  | 'cat_untracked'
  | 'cat_household'
  | 'cat_personal_care'
  | 'cat_eating_out';

export interface DefaultCategory {
  readonly id: DefaultCategoryId;
  /** Canonical English name; UI shows the localized `categories.<id>` string. */
  readonly name: string;
  /** MaterialCommunityIcons glyph name. */
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
  /** D-52: essentials are never questioned or offered for a rule (SRS §23.2). */
  readonly spendClass: SpendClass;
  /** Parent group it starts in (D-103). The user can move it. */
  readonly groupId: DefaultGroupId;
}

/**
 * Default categories from SRS §5.2. IDs are stable so seeding is idempotent and
 * localization can key off the ID. Never change an existing ID.
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { id: 'cat_food', name: 'Food', icon: 'silverware-fork-knife', color: '#E76F51', type: 'expense', spendClass: 'neutral', groupId: 'grp_food' },
  { id: 'cat_groceries', name: 'Groceries', icon: 'cart', color: '#2A9D8F', type: 'expense', spendClass: 'neutral', groupId: 'grp_food' },
  { id: 'cat_transportation', name: 'Transportation', icon: 'bus', color: '#457B9D', type: 'expense', spendClass: 'neutral', groupId: 'grp_move' },
  { id: 'cat_shopping', name: 'Shopping', icon: 'shopping', color: '#B5179E', type: 'expense', spendClass: 'neutral', groupId: 'grp_life' },
  { id: 'cat_housing', name: 'Housing', icon: 'home-city', color: '#6D597A', type: 'expense', spendClass: 'essential', groupId: 'grp_home' },
  { id: 'cat_utilities', name: 'Utilities', icon: 'lightning-bolt', color: '#E9C46A', type: 'expense', spendClass: 'essential', groupId: 'grp_home' },
  { id: 'cat_healthcare', name: 'Healthcare', icon: 'medical-bag', color: '#D62828', type: 'expense', spendClass: 'essential', groupId: 'grp_health' },
  { id: 'cat_education', name: 'Education', icon: 'school', color: '#3A86FF', type: 'expense', spendClass: 'essential', groupId: 'grp_family' },
  { id: 'cat_entertainment', name: 'Entertainment', icon: 'movie-open', color: '#FB8500', type: 'expense', spendClass: 'neutral', groupId: 'grp_life' },
  { id: 'cat_family', name: 'Family', icon: 'account-group', color: '#8338EC', type: 'expense', spendClass: 'essential', groupId: 'grp_family' },
  { id: 'cat_salary', name: 'Salary', icon: 'cash', color: '#2B9348', type: 'income', spendClass: 'neutral', groupId: 'grp_earnings' },
  { id: 'cat_freelance', name: 'Freelance', icon: 'laptop', color: '#0077B6', type: 'income', spendClass: 'neutral', groupId: 'grp_earnings' },
  { id: 'cat_other', name: 'Other', icon: 'dots-horizontal-circle', color: '#6C757D', type: 'both', spendClass: 'neutral', groupId: 'grp_other' },
  // Pocket Check's "Don't know" (SRS §23.5.2, D-51): never in the manual picker, never merged into.
  { id: 'cat_untracked', name: 'Untracked', icon: 'help-circle-outline', color: '#8D99AE', type: 'expense', spendClass: 'neutral', groupId: 'grp_other' },
  // Added in migration 010 with the parent groups (D-104). Appended so existing ids keep their order.
  { id: 'cat_household', name: 'Household', icon: 'washing-machine', color: '#FB8500', type: 'expense', spendClass: 'neutral', groupId: 'grp_home' },
  { id: 'cat_personal_care', name: 'Personal care', icon: 'face-woman-shimmer', color: '#2A9D8F', type: 'expense', spendClass: 'neutral', groupId: 'grp_health' },
  { id: 'cat_eating_out', name: 'Eating out', icon: 'coffee', color: '#B08900', type: 'expense', spendClass: 'neutral', groupId: 'grp_move' },
];

/** Seeded for Pocket Check; kept out of pickers and the category manager (D-51). */
export const UNTRACKED_CATEGORY_ID = 'cat_untracked';
