import { usesDefaultLabel } from '@/domain/category/category';
import type { TranslationKey } from '@/localization/i18n';

/**
 * Default categories are translated by id until the user renames them; after that, and for
 * categories the user made, the stored name is shown as typed.
 */
export function categoryLabel(
  category: { readonly id: string | null; readonly name: string | null; readonly isDefault: boolean },
  t: (key: TranslationKey) => string,
  fallback: string,
): string {
  if (category.id === null || category.name === null) return fallback;
  const named = { id: category.id, name: category.name, isDefault: category.isDefault };
  return usesDefaultLabel(named) ? t(`categories.${category.id}` as TranslationKey) : category.name;
}
