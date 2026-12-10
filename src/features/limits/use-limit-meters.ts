import { useEffect, useState } from 'react';

import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { useTranslation } from '@/localization/i18n';
import type { LimitMeter } from '@/services/limit-service';
import { useGroupService, useLedgerService, useLimitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { limitTargetLabel } from './limit-target';

const METER_DELAY_MS = 250;

export interface MeterRequest {
  readonly categoryId: string | null;
  readonly date: string | null;
  /** Integer poisha; null while the amount is not a valid number. */
  readonly amountMinor: number | null;
  /** The entry's saved amount when editing it, so it is not counted twice. */
  readonly excludeMinor?: number;
}

/** Live limit meters for an expense being typed or reviewed (D-115). Empty when no limit applies. */
export function useLimitMeters({ categoryId, date, amountMinor, excludeMinor }: MeterRequest) {
  const limits = useLimitService();
  const groupsService = useGroupService();
  const ledger = useLedgerService();
  const { t } = useTranslation();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const [meters, setMeters] = useState<readonly LimitMeter[]>([]);
  const [names, setNames] = useState<{ categories: readonly Category[]; groups: readonly CategoryGroup[] }>({ categories: [], groups: [] });

  useEffect(() => {
    let cancelled = false;
    Promise.all([ledger.listExpenseCategories(), groupsService.listGroups()]).then(
      ([categories, groups]) => {
        if (!cancelled) setNames({ categories, groups });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, groupsService]);

  useEffect(() => {
    let cancelled = false;
    if (categoryId === null || date === null || amountMinor === null) return;
    const timer = setTimeout(() => {
      const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
      limits.meters({ categoryId, date, amountMinor, excludeMinor, weekStart }).then(
        (found) => {
          if (!cancelled) setMeters(found);
        },
        () => {
          // A meter is a hint; saving never depends on it.
          if (!cancelled) setMeters([]);
        },
      );
    }, METER_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [limits, categoryId, date, amountMinor, excludeMinor, weekStartSetting]);

  const labelOf = (meter: LimitMeter) => limitTargetLabel(meter.limit, names.categories, names.groups, t);
  // Without a category, date or amount there is nothing to measure; a late answer is not shown.
  const ready = categoryId !== null && date !== null && amountMinor !== null;
  return { meters: ready ? meters : [], labelOf };
}
