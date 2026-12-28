import { daysBetween, type LocalDate } from '@/domain/date/local-date';
import { formatAmount, type MoneyFormat } from '@/domain/money/money';
import { amountDigits, amountNumber, type ItemAmount } from '@/domain/shopping/amount';
import type { ItemPrices } from '@/domain/shopping/item-prices';
import type { ItemReport } from '@/domain/shopping/item-report';
import { ENTRY_TEXT_LIMITS } from '@/domain/transaction/manual-entry';
import type { ShopNote } from '@/domain/shopping/shops';
import type { Rhythm } from '@/domain/shopping/rhythm';
import type { Language } from '@/domain/settings/settings';
import { formatCount } from '@/localization/format';
import type { ShopHint } from '@/services/shop-service';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

type T = (key: TranslationKey, params?: TranslationParams) => string;

/** "12 pieces", "1 piece", "1.5 kg". */
export function amountText(amount: ItemAmount, t: T, language: Language): string {
  const one = amountNumber(amount) === '1';
  return t(one ? `shopping.amount.one.${amount.unit}` : `shopping.amount.${amount.unit}`, { n: amountDigits(amount, language) });
}

/** "About every 29 days. Last bought 26 days ago." Only what was bought, never what is left. */
export function reasonText(rhythm: Rhythm, today: LocalDate, t: T, language: Language): string {
  const ago = daysBetween(rhythm.lastOn, today);
  const base = rhythm.own ? 'shopping.suggest.own' : 'shopping.suggest.reason';
  const key = ago === 0 ? (`${base}.today` as const) : ago === 1 ? (`${base}.one` as const) : base;
  return t(key, { every: formatCount(rhythm.everyDays, language), ago: formatCount(ago, language) });
}

const NAMES_IN_SUMMARY = 4;

/** What an entry says was bought: "Rice, eggs, oil and 2 more", short enough for its description. */
export function tripSummary(names: readonly string[], t: T, language: Language): string {
  let shown = names.length <= NAMES_IN_SUMMARY ? names.length : NAMES_IN_SUMMARY - 1;
  for (;;) {
    const list = names.slice(0, shown).join(', ');
    const text = shown === names.length ? list : t('shopping.home.more', { names: list, n: formatCount(names.length - shown, language) });
    if (shown <= 1 || text.length <= ENTRY_TEXT_LIMITS.description) return text;
    shown--;
  }
}

/** "4 times, 20 litres". */
export function boughtText(report: ItemReport, t: T, language: Language): string {
  const times = t(report.times === 1 ? 'shopping.report.times.one' : 'shopping.report.times', { n: formatCount(report.times, language) });
  return [times, ...report.amounts.map((amount) => amountText(amount, t, language))].join(', ');
}

/** How many of the purchases the money spent stands for. */
export function coverageText({ times, pricedTimes, spentMinor }: ItemReport, t: T, language: Language): string {
  if (spentMinor === 0) return t('shopping.report.noPrices');
  if (pricedTimes === times) return t(times === 1 ? 'shopping.report.priced.one' : 'shopping.report.priced.all', { n: formatCount(times, language) });
  return t('shopping.report.priced', { n: formatCount(pricedTimes, language), total: formatCount(times, language) });
}

/** "X less than usual", or null while there are too few prices to know what is usual. */
export function fromUsualText({ fromUsualMinor }: ItemPrices, t: T, format: MoneyFormat): string | null {
  if (fromUsualMinor === null) return null;
  if (fromUsualMinor === 0) return t('shopping.price.about');
  return t(fromUsualMinor > 0 ? 'shopping.price.above' : 'shopping.price.below', { amount: formatAmount(Math.abs(fromUsualMinor), format) });
}

/** "Good: dry and firm", "Avoid", or just the line. */
export function noteText({ rating, note }: ShopNote, t: T): string {
  if (rating === null) return note ?? '';
  return note === null ? t(`shopping.note.${rating}`) : t('shopping.note.with', { rating: t(`shopping.note.${rating}`), note });
}

/** How the price at the shop compares: "Cheapest here", "X per kg less at Karim Store". */
export function priceHintText({ price, unit }: Pick<ShopHint, 'price' | 'unit'>, t: T, format: MoneyFormat): string | null {
  if (price === null || unit === null) return null;
  if (price.kind === 'cheapest') return t('shopping.shop.hint.cheapest');
  const per = t(`shopping.report.per.${unit}`);
  if (price.kind === 'elsewhere') return t('shopping.shop.hint.elsewhere', { amount: formatAmount(price.lessMinor, format), per, shop: price.merchant });
  return t('shopping.shop.hint.last', { amount: formatAmount(price.priceMinor, format), per });
}
