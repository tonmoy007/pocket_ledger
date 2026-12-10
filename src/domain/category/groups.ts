import { z } from 'zod';

/**
 * Parent groups over the categories (SRS §8.9, D-103). Seven expense groups approved by the owner
 * and Earnings for income. Groups are display only: a group's total is the sum of its categories,
 * and no entry ever points at a group.
 */

export type DefaultGroupId = 'grp_food' | 'grp_home' | 'grp_health' | 'grp_move' | 'grp_family' | 'grp_life' | 'grp_other' | 'grp_earnings';

export interface DefaultGroup {
  readonly id: DefaultGroupId;
  /** Canonical English name; the UI shows the localized `groups.<id>` string until renamed. */
  readonly name: string;
  readonly icon: string;
}

/** Seeded by migration 010 in this order. Never change an id. */
export const DEFAULT_GROUPS: readonly DefaultGroup[] = [
  { id: 'grp_food', name: 'Food & bazaar', icon: 'basket' },
  { id: 'grp_home', name: 'Home & bills', icon: 'home' },
  { id: 'grp_health', name: 'Health & care', icon: 'heart' },
  { id: 'grp_move', name: 'Getting around', icon: 'bus' },
  { id: 'grp_family', name: 'Family & learning', icon: 'account-group' },
  { id: 'grp_life', name: 'Lifestyle', icon: 'shopping' },
  { id: 'grp_other', name: 'Other', icon: 'dots-horizontal-circle' },
  { id: 'grp_earnings', name: 'Earnings', icon: 'cash' },
];

/** Where a category without a group goes: income to Earnings, everything else to Other. */
export const FALLBACK_EXPENSE_GROUP: DefaultGroupId = 'grp_other';
export const FALLBACK_INCOME_GROUP: DefaultGroupId = 'grp_earnings';

/** D-103: up to 12 groups, the eight seeded ones included. */
export const MAX_GROUPS = 12;
export const GROUP_NAME_MAX = 40;

export interface CategoryGroup {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly isDefault: boolean;
  readonly sortOrder: number;
  readonly updatedAt: string;
}

const DEFAULT_GROUP_NAMES: ReadonlyMap<string, string> = new Map(DEFAULT_GROUPS.map((group) => [group.id, group.name]));

/** True while a seeded group still has its English name, so the UI shows the translated label. */
export function usesDefaultGroupLabel(group: { readonly id: string; readonly name: string; readonly isDefault: boolean }): boolean {
  return group.isDefault && DEFAULT_GROUP_NAMES.get(group.id) === group.name;
}

export function isDefaultGroupId(id: string): id is DefaultGroupId {
  return DEFAULT_GROUP_NAMES.has(id);
}

/** A group name as stored: width-folded, spaces collapsed and trimmed. */
export function normalizeGroupName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export const groupNameSchema = z.string().transform(normalizeGroupName).pipe(z.string().min(1).max(GROUP_NAME_MAX));

export const renameGroupInputSchema = z
  .object({ id: z.string().min(1).max(64), name: groupNameSchema, expectedUpdatedAt: z.string().min(1).max(40) })
  .strict();

export const newGroupInputSchema = z.object({ id: z.string().min(1).max(64), name: groupNameSchema }).strict();

export const moveCategoryInputSchema = z.object({ categoryId: z.string().min(1).max(64), groupId: z.string().min(1).max(64) }).strict();
