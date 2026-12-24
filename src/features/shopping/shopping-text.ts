import { amountDigits, amountNumber, type ItemAmount } from '@/domain/shopping/amount';
import type { Language } from '@/domain/settings/settings';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

type T = (key: TranslationKey, params?: TranslationParams) => string;

/** "12 pieces", "1 piece", "1.5 kg". */
export function amountText(amount: ItemAmount, t: T, language: Language): string {
  const one = amountNumber(amount) === '1';
  return t(one ? `shopping.amount.one.${amount.unit}` : `shopping.amount.${amount.unit}`, { n: amountDigits(amount, language) });
}
