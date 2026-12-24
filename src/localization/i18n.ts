import { useCallback, useMemo } from 'react';

import type { MoneyFormat } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';
import { useSettingsStore } from '@/stores/settings-store';

import { bn } from './bn';
import { en, type Dictionary, type TranslationKey } from './en';

export type { TranslationKey } from './en';
export type TranslationParams = Readonly<Record<string, string | number>>;

const DICTIONARIES: Readonly<Record<Language, Dictionary>> = { en, bn };

/** Replaces `{name}` placeholders. Unknown placeholders are left intact. */
export function translate(language: Language, key: TranslationKey, params?: TranslationParams): string {
  const template = DICTIONARIES[language][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

export function useTranslation(): {
  language: Language;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  /** Pass to `formatAmount`; its `symbol` goes beside amount fields. */
  moneyFormat: MoneyFormat;
} {
  const language = useSettingsStore((state) => state.language);
  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(language, key, params),
    [language],
  );
  const symbol = useSettingsStore((state) => state.currency.symbol);
  const currency = useSettingsStore((state) => state.currency.code);
  const moneyFormat = useMemo(() => ({ language, symbol, currency }), [language, symbol, currency]);
  return { language, t, moneyFormat };
}
