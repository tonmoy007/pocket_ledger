import type { BundledOccasion } from '@/domain/habit/occasions';
import type { WishEquivalent } from '@/domain/habit/wishes';
import { toBengaliDigits } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';
import type { TranslationKey } from '@/localization/en';

type T = (key: TranslationKey, params?: Readonly<Record<string, string | number>>) => string;

/** A bundled occasion's localised name, or the user's own. */
export function occasionName(key: BundledOccasion | null, name: string | null, t: T): string {
  return key === null ? (name ?? '') : t(`occasion.name.${key}`);
}

export function count(value: number, language: Language): string {
  return language === 'bn' ? toBengaliDigits(String(value)) : String(value);
}

/** "8 days of today's number", "the whole Eid fund", "half the family pot". */
export function equivalentText(item: WishEquivalent, t: T, language: Language): string {
  switch (item.kind) {
    case 'days':
      return t('wish.equiv.days', { days: count(item.days, language) });
    case 'whole_pot':
      return t('wish.equiv.wholePot', { pot: item.potName });
    case 'share_of_pot':
      return t('wish.equiv.sharePot', { pot: item.potName, percent: count(item.percent, language) });
    default: {
      const never: never = item;
      return never;
    }
  }
}
