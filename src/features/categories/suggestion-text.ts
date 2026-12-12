import type { CategorySuggestion } from '@/domain/category/category-suggestion';
import type { Language } from '@/domain/settings/settings';
import { formatCount } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

/** The one-line reason under the category row, so a suggestion is never a black box. */
export function suggestionText(
  suggestion: CategorySuggestion,
  category: string,
  payee: string,
  t: (key: TranslationKey, params?: TranslationParams) => string,
  language: Language,
): string {
  const reason = suggestion.reason;
  switch (reason.kind) {
    case 'payee':
      return t('suggest.payee', {
        payee,
        category,
        count: formatCount(reason.count, language),
        total: formatCount(reason.total, language),
      });
    case 'similar':
      return t('suggest.similar', { category, word: reason.word });
    case 'keyword':
      return t('suggest.keyword', { category, word: reason.word });
    case 'model':
      return t('suggest.model', { category });
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}
