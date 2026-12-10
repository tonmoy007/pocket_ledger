import { usesDefaultGroupLabel, type CategoryGroup } from '@/domain/category/groups';
import type { TranslationKey } from '@/localization/i18n';

/** A default group is translated by id until the user renames it (D-103). */
export function groupLabel(group: Pick<CategoryGroup, 'id' | 'name' | 'isDefault'>, t: (key: TranslationKey) => string): string {
  return usesDefaultGroupLabel(group) ? t(`groups.${group.id}` as TranslationKey) : group.name;
}
