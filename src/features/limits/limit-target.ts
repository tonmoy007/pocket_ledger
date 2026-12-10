import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import type { Limit } from '@/domain/limits/limits';
import { categoryLabel } from '@/features/receipt/category-label';
import type { TranslationKey } from '@/localization/i18n';

import { groupLabel } from '../categories/group-label';

/** The name of what a limit is on: a category or a group, translated while it keeps its default name. */
export function limitTargetLabel(
  limit: Pick<Limit, 'scope' | 'targetId'>,
  categories: readonly Pick<Category, 'id' | 'name' | 'isDefault'>[],
  groups: readonly CategoryGroup[],
  t: (key: TranslationKey) => string,
): string {
  if (limit.scope === 'group') {
    const group = groups.find((entry) => entry.id === limit.targetId);
    return group ? groupLabel(group, t) : t('limits.unknown');
  }
  const category = categories.find((entry) => entry.id === limit.targetId);
  return category ? categoryLabel(category, t, category.name) : t('limits.unknown');
}
