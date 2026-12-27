import { useEffect, useState } from 'react';

import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import type { CategoryAmount } from '@/domain/lines/category-parts';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { useTranslation } from '@/localization/i18n';
import type { LimitMeter, MeterRequest } from '@/services/limit-service';
import { useGroupService, useLedgerService, useLimitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { limitTargetLabel } from './limit-target';

const METER_DELAY_MS = 250;

export interface LiveMeterRequest {
  readonly date: string | null;
  /** What it counts under each category; null while the amount or category is not there yet. */
  readonly parts: readonly CategoryAmount[] | null;
  /** The entry as saved, when editing it, so it is not counted twice. */
  readonly saved?: MeterRequest['saved'];
}

/** Live limit meters for an expense being typed or reviewed (D-115). Empty when no limit applies. */
export function useLimitMeters({ date, parts, saved }: LiveMeterRequest) {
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

  // The request as text: the callers build it anew on every render, and only a new value should ask again.
  const request = date === null || parts === null ? null : JSON.stringify({ date, parts, saved });
  useEffect(() => {
    let cancelled = false;
    if (request === null) return;
    const timer = setTimeout(() => {
      const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
      limits.meters({ ...(JSON.parse(request) as Omit<MeterRequest, 'weekStart'>), weekStart }).then(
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
  }, [limits, request, weekStartSetting]);

  const labelOf = (meter: LimitMeter) => limitTargetLabel(meter.limit, names.categories, names.groups, t);
  // Without a category, date or amount there is nothing to measure; a late answer is not shown.
  return { meters: request !== null ? meters : [], labelOf };
}
