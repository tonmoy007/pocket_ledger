import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { Button, Icon, IconButton, ProgressBar, SegmentedButtons, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { DateRangeDialog } from '@/components/date-range-dialog';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { StateView } from '@/components/state-view';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { daysBetween, type LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { REPORT_PERIODS, shiftRange, type ReportPeriod, type ReportSnapshot } from '@/domain/report/report';
import type { Limit } from '@/domain/limits/limits';
import type { DateRange } from '@/domain/transaction/transaction-query';
import type { TransactionType } from '@/domain/transaction/transaction';
import { AskBox } from '@/features/insights/ask-box';
import { InsightsSection, useOpenWorking } from '@/features/insights/insights-section';
import { FadeSwap, Reveal } from '@/features/dashboard/motion';
import { useEntryActions } from '@/features/transactions/entry-actions';
import { openFilteredList } from '@/features/transactions/open-filtered';
import { TransactionRow } from '@/features/transactions/transactions-screen';
import { useUndone } from '@/features/transactions/undo-snackbar';
import type { SpendTab } from '@/features/trends/trend-row';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useLimitService, useReportService } from '@/services/use-services';
import { useReportsViewStore } from '@/stores/reports-view-store';
import { useSettingsStore } from '@/stores/settings-store';

import { CategoriesCard, type CategoryView } from './categories-card';
import { ExportCard } from './export-card';
import { PeriodPicker } from './period-picker';
import { periodTitle, type Money } from './period-text';
import { ReportsSkeleton } from './reports-skeleton';
import { SummaryCard } from './summary-card';
import { TimeCard } from './time-card';
import { usePeriodSwipe } from './use-period-swipe';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: ReportSnapshot; readonly key: string };

/**
 * Reports (SRS §6.4): a week, month, year or any range of days at a glance. What was spent and received, how it
 * compares with the period before, one chart of the period's days or the last few periods, every
 * category, the largest expenses, and a CSV of the period. The cards are in their own files (D-284).
 */
export function ReportsScreen() {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const reports = useReportService();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [anchor, setAnchor] = useState<LocalDate | null>(null);
  /** The picked first and last day; while set, it is shown instead of `period`. */
  const [custom, setCustom] = useState<DateRange | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [categoryView, setCategoryView] = useState<CategoryView>('category');
  const [spendTab, setSpendTab] = useState<SpendTab>('categories');
  const openWorking = useOpenWorking();
  const request = useRef(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const askTop = useRef(0);
  const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
  const requestKey = custom !== null ? `custom:${custom.from}:${custom.to}` : `${period}:${anchor ?? 'today'}:${weekStart}`;

  // Ticks for category limits on the category bars, when the report period is the limit's (D-115).
  const limitService = useLimitService();
  const [limitList, setLimitList] = useState<readonly Limit[]>([]);
  const load = useCallback(() => {
    const token = ++request.current;
    limitService.listLimits().then(setLimitList, () => setLimitList([]));
    reports.load(custom !== null ? { period: 'custom', range: custom, weekStart } : { period, anchor, weekStart }).then(
      (snapshot) => {
        if (token !== request.current) return;
        setState({ status: 'ready', snapshot, key: requestKey });
        setRefreshing(false);
      },
      () => {
        if (token !== request.current) return;
        setState({ status: 'error' });
        setRefreshing(false);
      },
    );
  }, [reports, limitService, period, anchor, custom, weekStart, requestKey]);

  // Reload when the tab is shown (entries may have changed) and whenever the period changes.
  useFocusEffect(load);
  const entries = useEntryActions({ onChanged: load, onRemoved: load });
  useUndone(load);

  // Home's "All items in Reports" opens the running period with its items in view.
  const cardTop = useRef<number | null>(null);
  const showCard = useRef(false);
  const scrollToCard = () => {
    if (!showCard.current || cardTop.current === null) return;
    showCard.current = false;
    scroll.current?.scrollTo({ y: Math.max(0, cardTop.current - 8), animated: true });
  };
  const takeRequest = useCallback(() => {
    const { itemsOf, taken } = useReportsViewStore.getState();
    if (itemsOf === null) return;
    taken();
    showCard.current = true;
    setSelected(null);
    setPeriod(itemsOf);
    setAnchor(null);
    setCustom(null);
    setSpendTab('items');
  }, []);
  useFocusEffect(takeRequest);
  useEffect(scrollToCard, [state]);

  const money: Money = (minor) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });

  const step = (snapshot: ReportSnapshot, by: number) => {
    setSelected(null);
    const range = shiftRange(snapshot.period, snapshot.range, by, weekStart);
    if (snapshot.period === 'custom') setCustom(range);
    else setAnchor(range.from);
  };

  const choosePeriod = (value: string) => {
    // The range is picked first: closing the dialog keeps what was on screen.
    if (value === 'custom') {
      setRangeOpen(true);
      return;
    }
    const next = REPORT_PERIODS.find((option) => option === value);
    if (next === undefined) return;
    setSelected(null);
    setPeriod(next);
    setCustom(null);
    // Keep looking at the same time: the week or year around the month being shown.
    if (state.status === 'ready') setAnchor(state.snapshot.isCurrent ? null : state.snapshot.range.from);
  };

  let body;
  if (state.status === 'loading') {
    body = <ReportsSkeleton />;
  } else if (state.status === 'error') {
    body = (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('reports.loadError')}
        testID="reports-load-error"
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (!state.snapshot.hasTransactions) {
    body = (
      <StateView
        icon="chart-box-outline"
        title={t('reports.empty.title')}
        body={t('reports.empty.body')}
        testID="reports-empty"
        action={
          <Button mode="contained" icon="plus" testID="reports-empty-add" onPress={() => router.push('/transaction/new')}>
            {t('transactions.add')}
          </Button>
        }
      />
    );
  } else {
    const { snapshot } = state;
    const pending = state.key !== requestKey;
    const openRange = (range: DateRange, extra: { type?: TransactionType; categoryId?: string } = {}) =>
      openFilteredList(router, { ...extra, from: range.from, to: range.to });
    body = (
      <>
        <ProgressBar indeterminate visible={pending} style={styles.progress} />
        <PeriodSwipe onPrevious={() => step(snapshot, -1)} onNext={snapshot.canGoForward ? () => step(snapshot, 1) : null}>
          <Reveal index={0}>
            <PeriodNavigator
              snapshot={snapshot}
              onPick={() => (snapshot.period === 'custom' ? setRangeOpen(true) : setPicking(true))}
              onPrevious={() => step(snapshot, -1)}
              onNext={() => step(snapshot, 1)}
              onToday={() => {
                setSelected(null);
                setAnchor(null);
              }}
            />
          </Reveal>
          <Reveal index={1}>
            <SummaryCard snapshot={snapshot} money={money} onOpen={() => openRange(snapshot.range)} />
          </Reveal>
        </PeriodSwipe>
        <View
          onLayout={(event) => {
            askTop.current = event.nativeEvent.layout.y;
          }}>
          <Reveal index={1}>
            <AskBox weekStart={weekStart} money={money} onFocus={() => scroll.current?.scrollTo({ y: Math.max(0, askTop.current - 8), animated: true })} />
          </Reveal>
        </View>
        <Reveal index={2}>
          <TimeCard
            snapshot={snapshot}
            money={money}
            selected={selected}
            onSelect={(key) => setSelected((current) => (current === key ? null : key))}
            onOpen={(bucket) => openRange(bucket.range)}
            onOpenPeriod={(range) => {
              setSelected(null);
              setAnchor(range.from);
            }}
          />
        </Reveal>
        <View
          onLayout={(event) => {
            cardTop.current = event.nativeEvent.layout.y;
            scrollToCard();
          }}>
          <Reveal index={3}>
            <CategoriesCard
              snapshot={snapshot}
              weekStart={weekStart}
              tab={spendTab}
              onTab={setSpendTab}
              limits={
                new Map(
                  limitList
                    .filter((limit) => limit.scope === 'category' && limit.period === snapshot.period)
                    .map((limit) => [limit.targetId, limit.amountMinor] as const),
                )
              }
              view={categoryView}
              onView={setCategoryView}
              money={money}
              onOpen={(type, categoryId) => openRange(snapshot.range, { type, categoryId })}
              onOpenGroup={(group) =>
                openWorking({ type: 'expense', from: snapshot.range.from, to: snapshot.range.to, categoryIds: [...group.categoryIds], merchantKey: null, transactionIds: null })
              }
            />
          </Reveal>
        </View>
        {snapshot.largest.length > 0 ? (
          <Reveal index={4} style={styles.section}>
            <Text variant="titleMedium" accessibilityRole="header">
              {t('reports.largest.title')}
            </Text>
            <View testID="reports-largest">
              {snapshot.largest.map((item, index) => (
                <TransactionRow
                  key={item.id}
                  item={item}
                  first={index === 0}
                  last={index === snapshot.largest.length - 1}
                  flush
                  money={money}
                  onOpen={() => router.push({ pathname: '/transaction/[id]', params: { id: item.id } })}
                  menuItems={() => entries.itemsFor(item)}
                  onMenu={() => entries.open(item)}
                />
              ))}
            </View>
          </Reveal>
        ) : null}
        <Reveal index={5}>
          <InsightsSection weekStart={weekStart} money={money} />
        </Reveal>
        <Reveal index={6}>
          <ExportCard range={snapshot.range} count={snapshot.totals.count} />
        </Reveal>
        {snapshot.period !== 'custom' ? (
          <PeriodPicker
            period={snapshot.period}
            visible={picking}
            selected={snapshot.range.from}
            today={snapshot.today}
            onDismiss={() => setPicking(false)}
            onPick={(date) => {
              setPicking(false);
              setSelected(null);
              setAnchor(date);
            }}
          />
        ) : null}
      </>
    );
  }

  return (
    <KeyboardScreen style={[styles.fill, { backgroundColor: theme.colors.background }]} testID="reports-screen">
      <View style={styles.periods}>
        <SegmentedButtons
          value={custom !== null ? 'custom' : period}
          onValueChange={choosePeriod}
          buttons={([...REPORT_PERIODS, 'custom'] as const).map((option) => ({
            value: option,
            label: t(`reports.period.${option}`),
            testID: `reports-period-${option}`,
          }))}
        />
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
          />
        }>
        {body}
      </ScrollView>
      <DateRangeDialog
        testID="reports-range"
        visible={rangeOpen}
        initial={state.status === 'ready' ? state.snapshot.range : null}
        onDismiss={() => setRangeOpen(false)}
        onApply={(range) => {
          setRangeOpen(false);
          setSelected(null);
          setCustom(range);
        }}
      />
      {entries.sheets}
    </KeyboardScreen>
  );
}

/** The period and its figures: a sideways swipe on them moves one period. */
function PeriodSwipe({ onPrevious, onNext, children }: { onPrevious: () => void; onNext: (() => void) | null; children: ReactNode }) {
  const swipe = usePeriodSwipe(onPrevious, onNext);
  return (
    <GestureDetector gesture={swipe}>
      <View style={styles.swipe}>{children}</View>
    </GestureDetector>
  );
}

function PeriodNavigator({
  snapshot,
  onPick,
  onPrevious,
  onNext,
  onToday,
}: {
  snapshot: ReportSnapshot;
  onPick: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const title = periodTitle(snapshot, language);
  const days = daysBetween(snapshot.range.from, snapshot.range.to) + 1;
  return (
    <View style={styles.navigator}>
      <IconButton
        hitSlop={8}
        icon="chevron-left"
        style={styles.arrow}
        accessibilityLabel={t(`reports.previous.${snapshot.period}`)}
        testID="reports-previous"
        onPress={onPrevious}
      />
      <View style={styles.navigatorTitle} accessibilityLiveRegion="polite">
        <FadeSwap swapKey={title}>
          <TouchableRipple
            borderless
            style={styles.titleTap}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityHint={t('reports.pick.hint')}
            testID="reports-pick-open"
            onPress={onPick}>
            <View style={styles.titleRow}>
              <Text variant="titleLarge" style={[styles.center, styles.shrink]} numberOfLines={1} adjustsFontSizeToFit testID="reports-period-title">
                {title}
              </Text>
              <Icon source="menu-down" size={24} color={theme.colors.onSurfaceVariant} />
            </View>
          </TouchableRipple>
        </FadeSwap>
        <View style={styles.under}>
          {snapshot.period === 'custom' ? (
            <Text variant="labelMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]} testID="reports-days">
              {days === 1 ? t('reports.days.one') : t('reports.days', { n: formatCount(days, language) })}
            </Text>
          ) : snapshot.isCurrent ? (
            <Text variant="labelMedium" style={[styles.center, { color: theme.colors.primary }]} testID="reports-current">
              {t(`reports.current.${snapshot.period}`)}
            </Text>
          ) : (
            <TouchableRipple
              borderless
              hitSlop={12}
              style={[styles.today, { backgroundColor: theme.colors.secondaryContainer }]}
              accessibilityRole="button"
              testID="reports-today"
              onPress={onToday}>
              <View style={styles.todayRow}>
                <Icon source="calendar-today" size={14} color={theme.colors.onSecondaryContainer} />
                <Text variant="labelMedium" style={{ color: theme.colors.onSecondaryContainer }}>
                  {t(`reports.current.${snapshot.period}`)}
                </Text>
              </View>
            </TouchableRipple>
          )}
        </View>
      </View>
      <IconButton
        hitSlop={8}
        icon="chevron-right"
        style={styles.arrow}
        disabled={!snapshot.canGoForward}
        accessibilityLabel={t(`reports.next.${snapshot.period}`)}
        testID="reports-next"
        onPress={onNext}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  periods: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  progress: { height: 2, marginTop: -8 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 12, paddingBottom: 40 },
  section: { gap: 8 },
  navigator: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  arrow: { margin: 0 },
  swipe: { gap: 12 },
  titleTap: { borderRadius: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 32, paddingLeft: 8 },
  shrink: { flexShrink: 1 },
  navigatorTitle: { flex: 1, alignItems: 'center' },
  // The same height for the words and the button, so stepping through periods moves nothing.
  under: { minHeight: 26, justifyContent: 'center' },
  today: { borderRadius: 999 },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 26, paddingHorizontal: 10 },
});
