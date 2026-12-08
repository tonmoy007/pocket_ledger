import type { TranslationKey } from '@/localization/i18n';

/** Default categories are translated by id; categories the user made keep their own name. */
export function categoryLabel(
  category: { readonly id: string | null; readonly name: string | null; readonly isDefault: boolean },
  t: (key: TranslationKey) => string,
  fallback: string,
): string {
  if (category.id === null || category.name === null) return fallback;
  return category.isDefault ? t(`categories.${category.id}` as TranslationKey) : category.name;
}
