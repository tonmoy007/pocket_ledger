import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { SkeletonBlock, SkeletonGroup } from '@/components/skeleton';
import { sharePercent, type Weekday } from '@/domain/dashboard/dashboard';
import type { ReportSpan } from '@/domain/report/report';
import { itemDisplayName } from '@/domain/shopping/item-list';
import type { ItemTrendRow } from '@/domain/shopping/item-trend';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { AnimatedBar } from '@/features/dashboard/motion';
import { visibleShares } from '@/features/reports/visible-shares';
import { ItemPicture } from '@/features/shopping/item-picture';
import { amountText } from '@/features/shopping/shopping-text';
import { useItemImages } from '@/features/shopping/use-item-images';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemTrends } from '@/services/item-trend-service';
import { useItemTrendService, useReceiptMatchService } from '@/services/use-services';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';
import { useAppColors } from '@/theme/theme';

import { TrendRow, useShowsBars } from './trend-row';
import { trendNote } from './trend-text';

type State = { readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly value: ItemTrends; readonly key: string };

const ROWS = 5;
/** Names that are certain are matched once per start of the app, as the match screen does (D-224). */
let caughtUp = false;

function useItemTrends(period: ReportSpan, range: DateRange, weekStart: Weekday, stamp: unknown): { readonly state: State; readonly reload: () => void } {
  const service = useItemTrendService();
  const match = useReceiptMatchService();
  const [state, setState] = useState<State>({ status: 'loading' });
  const request = useRef(0);
  const { from, to } = range;
  const key = `${period}:${from}:${to}:${weekStart}`;
  const reload = useCallback(() => {
    const token = ++request.current;
    const matched = caughtUp ? Promise.resolve() : match.matchSure(null);
    caughtUp = true;
    // Unmatched names still show under their own name, so the tab works when matching fails.
    matched
      .catch(() => undefined)
      .then(() => service.load({ period, range: { from, to }, weekStart }))
      .then(
        (value) => {
          if (token === request.current) setState({ status: 'ready', value, key });
        },
        () => {
          if (token === request.current) setState({ status: 'error' });
        },
      );
  }, [service, match, period, from, to, weekStart, key]);
  // `stamp` is the screen's own figures: when they are read again, so are the items.
  useEffect(() => {
    reload();
  }, [reload, stamp]);
  useReloadOnShoppingChange(reload);
  // Figures of another period are never shown under this one's name.
  return { state: state.status === 'ready' && state.key !== key ? { status: 'loading' } : state, reload };
}

/** The Items tab of "Where your money went" (D-291), on Home (five rows) and in Reports (all of them). */
export function ItemRows({
  place,
  period,
  range,
  weekStart,
  stamp,
  money,
  onAll,
}: {
  place: 'home' | 'reports';
  period: ReportSpan;
  range: DateRange;
  weekStart: Weekday;
  stamp: unknown;
  money: (minor: number) => string;
  /** Home's way to the rest of the items. */
  onAll?: () => void;
}) {
  const { t, language } = useTranslation();
  const showsBars = useShowsBars();
  const colors = useAppColors();
  const router = useRouter();
  const { state, reload } = useItemTrends(period, range, weekStart, stamp);
  const images = useItemImages();
  const [all, setAll] = useState(false);
  const muted = { color: colors.onSurfaceVariant };

  if (state.status === 'loading') {
    return (
      <SkeletonGroup label={t('trend.items.loading')} testID={`${place}-items-loading`}>
        <View style={styles.skeleton}>
          {Array.from({ length: ROWS }, (_, index) => (
            <SkeletonBlock key={index} height={32} radius={8} />
          ))}
        </View>
      </SkeletonGroup>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.message} testID={`${place}-items-error`}>
        <Text variant="bodyMedium">{t('trend.items.error')}</Text>
        <Button compact style={styles.start} onPress={reload}>
          {t('common.retry')}
        </Button>
      </View>
    );
  }

  const { rows, ranges, hasPast, coveredMinor, spentMinor } = state.value;
  if (rows.length === 0) {
    return (
      <View style={styles.message} testID={`${place}-items-empty`}>
        <Text variant="bodyMedium" style={muted}>
          {t('trend.items.empty')}
        </Text>
        <Button compact icon="line-scan" style={styles.start} testID={`${place}-items-scan`} onPress={() => router.push('/receipt/capture')}>
          {t('trend.items.scan')}
        </Button>
      </View>
    );
  }

  const row = (entry: ItemTrendRow) => {
    const shared = { money, amount: money(entry.totalMinor), sums: entry.sums };
    switch (entry.kind) {
      case 'item': {
        const { item, times, amount } = entry;
        const count = formatCount(times, language);
        const much = amount === null ? [] : [amountText(amount, t, language)];
        return (
          <TrendRow
            key={entry.key}
            {...shared}
            testID={`${place}-item-${item.builtinKey ?? item.id}`}
            label={itemDisplayName(item, language)}
            detail={[...much, t('trend.items.times', { n: count })].join(' · ')}
            spokenDetail={[...much, t(times === 1 ? 'shopping.report.times.one' : 'shopping.report.times', { n: count })].join(', ')}
            icon="basket"
            picture={<ItemPicture item={item} image={images.get(item.id)} size={28} />}
            color={colors.primary}
            compares={hasPast}
            hint={t('trend.items.openHint')}
            onPress={() => router.push({ pathname: '/shopping/report/[id]', params: { id: item.id } })}
          />
        );
      }
      case 'printed':
        return (
          <TrendRow
            key={entry.key}
            {...shared}
            testID={`${place}-item-${entry.key}`}
            label={entry.printed}
            detail={t('trend.items.unmatched')}
            icon="tag-outline"
            picture={<ItemPicture item={{ name: entry.printed, builtinKey: null, icon: null }} size={28} />}
            color={colors.outline}
            compares={false}
            hint={t('trend.items.matchHint')}
            onPress={() => router.push({ pathname: '/shopping/match', params: { receiptId: entry.receiptId } })}
          />
        );
      case 'other':
        return <TrendRow key={entry.key} {...shared} testID={`${place}-item-other`} label={t('trend.items.other')} detail="" icon="dots-horizontal" color={colors.outline} compares={false} />;
      default: {
        const unknown: never = entry;
        return unknown;
      }
    }
  };

  // What is covered never rounds up to everything while something is left out.
  const share = sharePercent(coveredMinor, spentMinor);
  const percent = coveredMinor < spentMinor ? Math.min(share, 99) : share;
  const covered = { percent: formatCount(percent, language) };
  const unmatched = rows.filter((entry) => entry.kind === 'printed').length;
  const note = trendNote(period, ranges, hasPast, t, language, showsBars);
  const { shown, hidden, folds } = place === 'home' ? { shown: rows.slice(0, ROWS), hidden: 0, folds: false } : visibleShares(rows, all);
  return (
    <View testID={`${place}-items`}>
      {place === 'reports' ? (
        <View style={styles.cover} accessible accessibilityLabel={`${t('trend.items.covered', covered)}, ${t('trend.items.coveredOf', { covered: money(coveredMinor), spent: money(spentMinor) })}`}>
          <View style={styles.coverText}>
            <Text variant="bodySmall">{t('trend.items.covered', covered)}</Text>
            <Text variant="bodySmall" style={[styles.tabular, muted]}>
              {t('trend.items.coveredOf', { covered: money(coveredMinor), spent: money(spentMinor) })}
            </Text>
          </View>
          <AnimatedBar thin percent={percent} color={colors.primary} track={colors.surfaceVariant} />
        </View>
      ) : null}
      {shown.map(row)}
      {folds ? (
        <Button compact icon={all ? 'chevron-up' : 'chevron-down'} style={styles.start} testID={`${place}-items-more`} onPress={() => setAll(!all)}>
          {all ? t('reports.categories.fewer') : t('plan.subs.more', { n: formatCount(hidden, language) })}
        </Button>
      ) : null}
      {place === 'reports' && unmatched > 0 ? (
        <Button compact icon="tag-text-outline" style={styles.start} testID="reports-items-match" onPress={() => router.push('/shopping/match')}>
          {t(unmatched === 1 ? 'trend.items.match.one' : 'trend.items.match', { n: formatCount(unmatched, language) })}
        </Button>
      ) : null}
      {place === 'home' ? (
        <Text variant="bodySmall" style={[styles.note, muted]}>
          {t('trend.items.coveredHome', covered)}
        </Text>
      ) : note !== null ? (
        <Text variant="bodySmall" style={[styles.note, muted]}>
          {note}
        </Text>
      ) : null}
      {onAll !== undefined && rows.length > shown.length ? (
        <Button compact icon="chevron-right" contentStyle={styles.reverse} style={styles.start} testID="home-items-all" onPress={onAll}>
          {t('trend.items.all')}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  skeleton: { gap: 16, paddingVertical: 8 },
  message: { gap: 4, paddingVertical: 8 },
  start: { alignSelf: 'flex-start', marginLeft: -4 },
  reverse: { flexDirection: 'row-reverse' },
  cover: { gap: 6, marginTop: 6, marginBottom: 6 },
  coverText: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8 },
  tabular: { fontVariant: ['tabular-nums'] },
  note: { marginTop: 6 },
});
