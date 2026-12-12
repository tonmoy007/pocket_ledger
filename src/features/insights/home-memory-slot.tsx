import { useCallback, useEffect, useState } from 'react';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import type { Insight } from '@/domain/insights/spending-memory';
import { HomeLimitCard } from '@/features/limits/home-limit-card';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { useTranslation } from '@/localization/i18n';
import type { Traced } from '@/services/insight-service';
import { useInsightService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { InsightCard, useOpenWorking } from './insights-section';
import { useNameBook } from './use-name-book';

/**
 * Home's one Spending Memory slot (D-143): a limit card when one is due, otherwise the one insight
 * worth showing (an unusual entry, then a category rise, then a week above usual). At most one card.
 */
export function HomeMemorySlot({ version, money }: { version: number; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const insights = useInsightService();
  const openWorking = useOpenWorking();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const [limitShown, setLimitShown] = useState<boolean | null>(null);
  const [insight, setInsight] = useState<Traced<Insight> | null>(null);
  const names = useNameBook(version);
  const onShown = useCallback((shown: boolean) => setLimitShown(shown), []);

  useEffect(() => {
    if (limitShown !== false) return;
    let cancelled = false;
    insights.home(resolveWeekStart(weekStartSetting, getDeviceFirstWeekday())).then(
      (found) => {
        if (!cancelled) setInsight(found);
      },
      // An insight is a hint; Home works without it.
      () => {
        if (!cancelled) setInsight(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [insights, weekStartSetting, version, limitShown]);

  const shown = insight;
  return (
    <>
      <HomeLimitCard version={version} money={money} onShown={onShown} />
      {limitShown === false && shown !== null ? (
        <MotionView key={shown.key} entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)} exiting={FadeOut.duration(160).reduceMotion(ReduceMotion.System)}>
          <InsightCard
            traced={shown}
            context={{ t, language, money, names }}
            testID="home-insight-card"
            onOpen={() => openWorking(shown.working)}
            onNotNow={() => {
              setInsight(null);
              insights.dismiss(shown.key).catch(() => setInsight(shown));
            }}
          />
        </MotionView>
      ) : null}
    </>
  );
}
