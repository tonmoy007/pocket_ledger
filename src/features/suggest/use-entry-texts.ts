import { useEffect, useMemo, useState } from 'react';

import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { PastEntryText } from '@/domain/transaction/past-texts';
import type { TransactionType } from '@/domain/transaction/transaction';
import { useEntryTextService } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

export interface EntryTexts {
  readonly entries: readonly PastEntryText[];
  readonly today: LocalDate;
}

/** Earlier entries of one type, for the offers under a text field. Empty until read; typing never waits for it. */
export function useEntryTexts(type: TransactionType): EntryTexts {
  const service = useEntryTextService();
  const [loaded, setLoaded] = useState<{ readonly type: TransactionType; readonly entries: readonly PastEntryText[] } | null>(null);
  const today = useMemo(() => toLocalDate(systemClock()), []);
  useEffect(() => {
    let cancelled = false;
    service.past(type).then(
      (entries) => {
        if (!cancelled) setLoaded({ type, entries });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [service, type]);
  return useMemo(() => ({ entries: loaded?.type === type ? loaded.entries : [], today }), [loaded, type, today]);
}
