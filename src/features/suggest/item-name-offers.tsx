import { useEffect, useMemo, useState } from 'react';

import { toLocalDate } from '@/domain/date/local-date';
import { offerPastItems, type PastItem } from '@/domain/transaction/past-items';
import { useTranslation } from '@/localization/i18n';
import { useEntryItemsService } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

import { TextOffers } from './text-offers';

const MAX_OFFERS = 6;

/** Names of items bought before, for a line of a scanned receipt. Only the name: the prices are the receipt's. */
export function ItemNameOffers({ text, testID, onPick }: { text: string; testID: string; onPick: (name: string) => void }) {
  const { t } = useTranslation();
  const service = useEntryItemsService();
  const [past, setPast] = useState<readonly PastItem[]>([]);
  useEffect(() => {
    let cancelled = false;
    service.past().then(
      (found) => {
        if (!cancelled) setPast(found);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [service]);
  const names = useMemo(
    () =>
      offerPastItems(past, { text, merchant: '', taken: [], today: toLocalDate(systemClock()), limit: MAX_OFFERS })
        .map((offer) => offer.name)
        .filter((name, index, all) => name !== text && all.indexOf(name) === index),
    [past, text],
  );
  return <TextOffers texts={names} label={t('entry.items.offers.past')} testID={testID} onPick={onPick} />;
}
