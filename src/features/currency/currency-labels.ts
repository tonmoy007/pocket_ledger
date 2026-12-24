import { rateSides } from '@/domain/money/currency-change';
import type { CurrencyConversion } from '@/domain/money/currency-change';
import type { CurrencyCode } from '@/domain/money/currency';
import { toBengaliDigits } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';
import type { TranslationKey } from '@/localization/i18n';
import { CurrencyChangeError, type CurrencyChangeErrorCode } from '@/services/currency-service';

export function currencyNameKey(code: CurrencyCode): TranslationKey {
  return `currency.name.${code}`;
}

/** "1 USD = 122.50 BDT", the way the rate was typed. */
export function rateText(conversion: Pick<CurrencyConversion, 'from' | 'to' | 'direction' | 'rate'>, language: Language): string {
  const { one, other } = rateSides(conversion);
  const text = `1 ${one} = ${conversion.rate} ${other}`;
  return language === 'bn' ? toBengaliDigits(text) : text;
}

const ERROR_KEYS: Readonly<Record<CurrencyChangeErrorCode, TranslationKey>> = {
  SCAN_OPEN: 'currency.error.scanOpen',
  INVALID: 'currency.error.failed',
  TOO_LARGE: 'currency.rate.tooLarge',
  LEDGER_CHANGED: 'currency.error.ledgerChanged',
  COPY_FAILED: 'currency.error.copyFailed',
  CHANGE_FAILED: 'currency.error.failed',
  COPY_GONE: 'currency.error.copyGone',
};

export function currencyErrorKey(error: unknown): TranslationKey {
  return error instanceof CurrencyChangeError ? ERROR_KEYS[error.code] : 'currency.error.failed';
}
