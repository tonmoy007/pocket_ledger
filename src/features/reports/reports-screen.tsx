import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import {
  Button,
  Card,
  Chip,
  Icon,
  IconButton,
  ProgressBar,
  SegmentedButtons,
  Surface,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { ActionButton } from '@/components/action-button';
import { DateRangeDialog } from '@/components/date-range-dialog';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { StateView } from '@/components/state-view';
import { percentChange, resolveWeekStart, sharePercent, type CategoryBreakdown } from '@/domain/dashboard/dashboard';
import { addDays, dayOfWeek, daysBetween, type LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { REPORT_PERIODS, shiftRange, type Bucket, type GroupTotal, type ReportPeriod, type ReportSnapshot } from '@/domain/report/report';
import type { Limit } from '@/domain/limits/limits';
import type { DateRange } from '@/domain/transaction/transaction-query';
import type { TransactionType } from '@/domain/transaction/transaction';
import { CsvWarningDialog, useCsvExport } from '@/features/backup/csv-export';
import { groupName } from '@/features/insights/insight-copy';
import { AskBox } from '@/features/insights/ask-box';
import { InsightsSection, useOpenWorking } from '@/features/insights/insights-section';
import { useNameBook } from '@/features/insights/use-name-book';
import { AnimatedBar, FadeSwap, Reveal } from '@/features/dashboard/motion';
import { categoryLabel } from '@/features/receipt/category-label';
import { useEntryActions } from '@/features/transactions/entry-actions';
import { openFilteredList } from '@/features/transactions/open-filtered';
import { TransactionRow } from '@/features/transactions/transactions-screen';
import { useUndone } from '@/features/transactions/undo-snackbar';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import {
  formatCompactAmount,
  formatCount,
  formatDate,
  formatDateRange,
  formatDayOfMonth,
  formatMonth,
  formatMonthShort,
  formatWeekdayShort,
  formatYear,
} from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useBackupService, useLimitService, useReportService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { PeriodPicker } from './period-picker';
import { ReportChart, type ChartColumn } from './report-chart';
import { usePeriodSwipe } from './use-period-swipe';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: ReportSnapshot; readonly key: string };

type Money = (minor: number) => string;
type Language = 'en' | 'bn';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Reports (SRS §6.4): a week, month, year or any range of days at a glance. What was spent and received, how it
 * compares with the period before, each day or month as a bar (tap one for its entries), the trend
 * over recent periods, every category, the largest expenses, and a CSV of the period.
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
  const [categoryType, setCategoryType] = useState<TransactionType>('expense');
  const [byGroup, setByGroup] = useState(false);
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
    body = <StateView loading title={t('reports.title')} />;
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
          <BucketsCard
            snapshot={snapshot}
            money={money}
            selected={selected}
            onSelect={(key) => setSelected((current) => (current === key ? null : key))}
            onOpen={(bucket) => openRange(bucket.range)}
          />
        </Reveal>
        {snapshot.period !== 'custom' ? (
          <Reveal index={3}>
            <TrendCard
              snapshot={snapshot}
              period={snapshot.period}
              money={money}
              onOpenPeriod={(range) => {
                setSelected(null);
                setAnchor(range.from);
              }}
            />
          </Reveal>
        ) : null}
        <Reveal index={4}>
          <CategoriesCard
            breakdowns={snapshot.categories}
            groups={snapshot.groups}
            byGroup={byGroup}
            onByGroup={setByGroup}
            onOpenGroup={(group) =>
              openWorking({ type: 'expense', from: snapshot.range.from, to: snapshot.range.to, categoryIds: [...group.categoryIds], merchantKey: null, transactionIds: null })
            }
            type={categoryType}
            onType={setCategoryType}
            money={money}
            limits={
              new Map(
                limitList
                  .filter((limit) => limit.scope === 'category' && limit.period === snapshot.period)
                  .map((limit) => [limit.targetId, limit.amountMinor] as const),
              )
            }
            onOpen={(categoryId) => openRange(snapshot.range, { type: categoryType, categoryId })}
          />
        </Reveal>
        <Reveal index={5}>
          <InsightsSection weekStart={weekStart} money={money} />
        </Reveal>
        {snapshot.largest.length > 0 ? (
          <Reveal index={5} style={styles.section}>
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

function periodTitle(snapshot: ReportSnapshot, language: Language): string {
  switch (snapshot.period) {
    case 'week':
    case 'custom':
      return formatDateRange(snapshot.range, language);
    case 'month':
      return formatMonth(snapshot.range.from, language);
    case 'year':
      return formatYear(snapshot.range.from, language);
    default: {
      const unknown: never = snapshot.period;
      return String(unknown);
    }
  }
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
        mode="contained-tonal"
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
        {snapshot.period === 'custom' ? (
          <Text variant="labelMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]} testID="reports-days">
            {days === 1 ? t('reports.days.one') : t('reports.days', { n: formatCount(days, language) })}
          </Text>
        ) : snapshot.isCurrent ? (
          <Text variant="labelMedium" style={[styles.center, { color: theme.colors.primary }]} testID="reports-current">
            {t(`reports.current.${snapshot.period}`)}
          </Text>
        ) : (
          <Chip compact icon="calendar-today" style={styles.todayChip} testID="reports-today" onPress={onToday}>
            {t(`reports.current.${snapshot.period}`)}
          </Chip>
        )}
      </View>
      <IconButton
        hitSlop={8}
        icon="chevron-right"
        mode="contained-tonal"
        disabled={!snapshot.canGoForward}
        accessibilityLabel={t(`reports.next.${snapshot.period}`)}
        testID="reports-next"
        onPress={onNext}
      />
    </View>
  );
}

function signed(minor: number, money: Money): string {
  return minor < 0 ? `−${money(-minor)}` : money(minor);
}

/** Spent, received and net for the period, the comparison with the one before, and the daily average. */
function SummaryCard({ snapshot, money, onOpen }: { snapshot: ReportSnapshot; money: Money; onOpen: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const { totals, comparison } = snapshot;
  const net = totals.incomeMinor - totals.expenseMinor;
  const change = percentChange(comparison.currentTotals.expenseMinor, comparison.previousTotals.expenseMinor);
  const onCard = theme.colors.onPrimaryContainer;
  let verdict: string;
  let icon: string;
  if (change === null) {
    verdict = t('home.compare.none');
    icon = 'minus';
  } else if (change === 0) {
    verdict = t('home.compare.same');
    icon = 'equal';
  } else {
    verdict = t(change > 0 ? 'home.compare.more' : 'home.compare.less', { percent: formatCount(Math.abs(change), language) });
    icon = change > 0 ? 'trending-up' : 'trending-down';
  }
  const compareKey: TranslationKey = comparison.partial
    ? `reports.compare.partial.${snapshot.period}`
    : `reports.compare.full.${snapshot.period}`;
  const spent = money(totals.expenseMinor);
  return (
    <Surface mode="flat" elevation={1} style={[styles.hero, { backgroundColor: theme.colors.primaryContainer }]} testID="reports-summary">
      <TouchableRipple
        borderless
        style={styles.heroTap}
        accessibilityRole="button"
        accessibilityLabel={`${t('reports.spent')}, ${spent}`}
        accessibilityHint={t('reports.openEntriesHint')}
        testID="reports-summary-open"
        onPress={onOpen}>
        <View>
          <Text variant="labelLarge" style={{ color: onCard }}>
            {t('reports.spent')}
          </Text>
          <FadeSwap swapKey={spent}>
            <Text
              variant="displaySmall"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.heroValue, { color: onCard }]}
              testID="reports-spent">
              {spent}
            </Text>
          </FadeSwap>
        </View>
      </TouchableRipple>
      <View style={styles.figures}>
        <Figure label={t('reports.received')} value={money(totals.incomeMinor)} color={onCard} testID="reports-received" />
        <Figure label={t('reports.net')} value={signed(net, money)} color={onCard} testID="reports-net" />
        <Figure
          label={t('reports.perDay')}
          value={money(snapshot.averagePerDayMinor)}
          color={onCard}
          testID="reports-per-day"
        />
      </View>
      <View style={[styles.verdict, { backgroundColor: theme.colors.surface }]}>
        <Icon source={icon} size={16} color={theme.colors.onSurface} />
        <Text variant="labelLarge" style={[styles.flex, { color: theme.colors.onSurface }]} testID="reports-verdict">
          {verdict}
        </Text>
      </View>
      <Text variant="bodySmall" style={{ color: onCard }} testID="reports-compare-body">
        {t(compareKey, {
          amount: money(comparison.currentTotals.expenseMinor),
          previous: money(comparison.previousTotals.expenseMinor),
          days: formatCount(snapshot.daysCounted, language),
        })}
      </Text>
    </Surface>
  );
}

function Figure({ label, value, color, testID }: { label: string; value: string; color: string; testID: string }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text variant="labelMedium" style={{ color }}>
        {label}
      </Text>
      <Text variant="titleMedium" numberOfLines={1} adjustsFontSizeToFit style={[styles.figureValue, { color }]} testID={testID}>
        {value}
      </Text>
    </View>
  );
}

function bucketLabel(bucket: Bucket, snapshot: ReportSnapshot, language: Language): string {
  const count = snapshot.buckets.length;
  if (snapshot.unit === 'year') return count <= 8 || Number(bucket.range.from.slice(0, 4)) % 5 === 0 ? formatYear(bucket.range.from, language) : '';
  // Past a year of month bars, only the quarters have room for a name.
  if (snapshot.unit === 'month') return count <= 12 || Number(bucket.range.from.slice(5, 7)) % 3 === 1 ? formatMonthShort(bucket.range.from, language) : '';
  if (snapshot.period === 'week') return formatWeekdayShort(dayOfWeek(bucket.range.from), language);
  const day = Number(bucket.range.from.slice(8, 10));
  // A month has up to 31 bars: label the 1st and every 5th day so the labels never collide.
  return count <= 10 || day === 1 || day % 5 === 0 ? formatDayOfMonth(bucket.range.from, language) : '';
}

function bucketName(bucket: Bucket, snapshot: ReportSnapshot, language: Language): string {
  const { from, to } = bucket.range;
  if (snapshot.unit === 'day') return formatDate(from, language);
  // A bar at the end of a custom range can cover part of its month or year: then its days are named.
  const start = snapshot.unit === 'month' ? '-01' : '-01-01';
  if (!from.endsWith(start) || !addDays(to, 1).endsWith(start)) return formatDateRange(bucket.range, language);
  return snapshot.unit === 'month' ? formatMonth(from, language) : formatYear(from, language);
}

const BY_UNIT = { day: 'reports.byDay', month: 'reports.byMonth', year: 'reports.byYear' } as const;
const TAP_UNIT = { day: 'reports.tapDay', month: 'reports.tapMonth', year: 'reports.tapYear' } as const;

/** One bar per day (week, month), month (year) or, in a long custom range, year. Tap a bar for its figures and its entries. */
function BucketsCard({
  snapshot,
  money,
  selected,
  onSelect,
  onOpen,
}: {
  snapshot: ReportSnapshot;
  money: Money;
  selected: string | null;
  onSelect: (key: string) => void;
  onOpen: (bucket: Bucket) => void;
}) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const [show, setShow] = useState<TransactionType>('expense');
  const value = (bucket: Bucket) => (show === 'expense' ? bucket.expenseMinor : bucket.incomeMinor);
  const columns: ChartColumn[] = snapshot.buckets.map((bucket) => ({
    key: bucket.range.from,
    values: [value(bucket)],
    label: bucketLabel(bucket, snapshot, language),
    accessibilityLabel: t('reports.bar.label', {
      name: bucketName(bucket, snapshot, language),
      spent: money(bucket.expenseMinor),
      received: money(bucket.incomeMinor),
    }),
    dim: bucket.range.from > snapshot.today,
    mark: bucket.range.from <= snapshot.today && snapshot.today <= bucket.range.to,
  }));
  const top = snapshot.buckets.reduce((max, bucket) => (value(bucket) > max ? value(bucket) : max), 0);
  const chosen = snapshot.buckets.find((bucket) => bucket.range.from === selected) ?? null;
  return (
    <Card mode="contained" testID="reports-buckets">
      <Card.Content style={styles.cardContent}>
        <View style={styles.row}>
          <Text variant="titleSmall" accessibilityRole="header" style={styles.flex}>
            {t(BY_UNIT[snapshot.unit])}
          </Text>
          <TypeToggle value={show} onChange={setShow} testID="reports-buckets-type" />
        </View>
        <ReportChart
          columns={columns}
          colors={[show === 'expense' ? theme.colors.primary : theme.colors.secondary]}
          selected={selected}
          onSelect={onSelect}
          topLabel={top > 0 ? formatCompactAmount(top, moneyFormat) : undefined}
          testID="reports-chart"
        />
        {chosen !== null ? (
          <View style={[styles.selection, { backgroundColor: theme.colors.surfaceVariant }]} testID="reports-selection">
            <View style={styles.flex}>
              <Text variant="labelLarge">{bucketName(chosen, snapshot, language)}</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="reports-selection-figures">
                {t('reports.selection', { spent: money(chosen.expenseMinor), received: money(chosen.incomeMinor) })}
              </Text>
            </View>
            <Button compact mode="contained-tonal" icon="format-list-bulleted" testID="reports-selection-open" onPress={() => onOpen(chosen)}>
              {t('reports.seeEntries')}
            </Button>
          </View>
        ) : (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t(TAP_UNIT[snapshot.unit])}
          </Text>
        )}
      </Card.Content>
    </Card>
  );
}

function TypeToggle({ value, onChange, testID }: { value: TransactionType; onChange: (type: TransactionType) => void; testID: string }) {
  const { t } = useTranslation();
  return (
    <View style={styles.toggle}>
      {(['expense', 'income'] as const).map((type) => (
        <SelectChip
          key={type}
          compact
          mode={value === type ? 'flat' : 'outlined'}
          selected={value === type}
          accessibilityState={{ selected: value === type }}
          testID={`${testID}-${type}`}
          onPress={() => onChange(type)}>
          {t(type === 'expense' ? 'reports.spent' : 'reports.received')}
        </SelectChip>
      ))}
    </View>
  );
}

function trendLabel(range: DateRange, period: ReportPeriod, language: Language): string {
  switch (period) {
    case 'week':
      return formatDayOfMonth(range.from, language) + ' ' + formatMonthShort(range.from, language);
    case 'month':
      return formatMonthShort(range.from, language);
    case 'year':
      return formatYear(range.from, language);
    default: {
      const unknown: never = period;
      return String(unknown);
    }
  }
}

/** Spent and received over the last few periods; tap one to open it. */
function TrendCard({ snapshot, period, money, onOpenPeriod }: { snapshot: ReportSnapshot; period: ReportPeriod; money: Money; onOpenPeriod: (range: DateRange) => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const columns: ChartColumn[] = snapshot.trend.map((bucket) => ({
    key: bucket.range.from,
    values: [bucket.expenseMinor, bucket.incomeMinor],
    label: trendLabel(bucket.range, period, language),
    accessibilityLabel: t('reports.bar.label', {
      name: period === 'week' ? formatDateRange(bucket.range, language) : trendLabel(bucket.range, period, language),
      spent: money(bucket.expenseMinor),
      received: money(bucket.incomeMinor),
    }),
    mark: bucket.range.from === snapshot.range.from,
  }));
  const top = snapshot.trend.reduce((max, bucket) => Math.max(max, bucket.expenseMinor, bucket.incomeMinor), 0);
  return (
    <Card mode="contained" testID="reports-trend">
      <Card.Content style={styles.cardContent}>
        <Text variant="titleSmall" accessibilityRole="header">
          {t(`reports.trend.${period}`)}
        </Text>
        <ReportChart
          columns={columns}
          colors={[theme.colors.primary, theme.colors.secondary]}
          selected={null}
          onSelect={(key) => {
            const bucket = snapshot.trend.find((item) => item.range.from === key);
            if (bucket) onOpenPeriod(bucket.range);
          }}
          height={96}
          topLabel={top > 0 ? formatCompactAmount(top, moneyFormat) : undefined}
          testID="reports-trend-chart"
        />
        <View style={styles.legend} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <LegendDot color={theme.colors.primary} label={t('reports.spent')} />
          <LegendDot color={theme.colors.secondary} label={t('reports.received')} />
        </View>
      </Card.Content>
    </Card>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {label}
      </Text>
    </View>
  );
}

/** Every category of the period, largest first, with written amounts and shares. */
function CategoriesCard({
  breakdowns,
  groups,
  byGroup,
  onByGroup,
  onOpenGroup,
  type,
  onType,
  money,
  limits,
  onOpen,
}: {
  breakdowns: { readonly expense: CategoryBreakdown; readonly income: CategoryBreakdown };
  groups: readonly GroupTotal[];
  byGroup: boolean;
  onByGroup: (byGroup: boolean) => void;
  onOpenGroup: (group: GroupTotal) => void;
  type: TransactionType;
  onType: (type: TransactionType) => void;
  money: Money;
  /** Category id → limit for this period; ticks show only on expenses. */
  limits: ReadonlyMap<string, number>;
  onOpen: (categoryId: string) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const breakdown = breakdowns[type];
  const rows = [...breakdown.top];
  return (
    <Card mode="contained" testID="reports-categories">
      <Card.Content style={styles.cardContent}>
        <View style={styles.row}>
          <Text variant="titleSmall" accessibilityRole="header" style={styles.flex}>
            {t('reports.categories.title')}
          </Text>
          <TypeToggle value={type} onChange={onType} testID="reports-categories-type" />
        </View>
        {type === 'expense' && rows.length > 0 ? (
          <SegmentedButtons
            density="small"
            value={byGroup ? 'group' : 'category'}
            onValueChange={(value) => onByGroup(value === 'group')}
            buttons={[
              { value: 'category', label: t('reports.categories.byCategory'), testID: 'reports-view-category' },
              { value: 'group', label: t('reports.categories.byGroup'), testID: 'reports-view-group' },
            ]}
          />
        ) : null}
        {type === 'expense' && byGroup && rows.length > 0 ? (
          <GroupRows groups={groups} totalMinor={breakdown.totalMinor} money={money} onOpen={onOpenGroup} />
        ) : rows.length === 0 ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="reports-categories-empty">
            {t(type === 'expense' ? 'reports.categories.noExpenses' : 'reports.categories.noIncome')}
          </Text>
        ) : (
          rows.map((item) => {
            const label = categoryLabel({ id: item.categoryId, name: item.name, isDefault: item.isDefault }, t, t('transactions.uncategorized'));
            const color = item.color ?? theme.colors.outline;
            // Category colours are stored as #RRGGBB; Paper's theme colours are rgb() strings, which take no hex alpha.
            const iconBackground = HEX_COLOR.test(color) ? `${color}26` : theme.colors.surfaceVariant;
            const percent = sharePercent(item.totalMinor, breakdown.totalMinor);
            const share = t('home.categories.share', { percent: formatCount(percent, language) });
            const categoryId = item.categoryId;
            // The bar is a share of the period's total; the tick sits where the limit would be on that scale.
            const limitMinor = type === 'expense' && categoryId !== null ? limits.get(categoryId) : undefined;
            const tickPercent =
              limitMinor === undefined || breakdown.totalMinor <= 0 ? 0 : Math.min(100, Math.floor((limitMinor * 100) / breakdown.totalMinor));
            const content = (
              <View style={styles.categoryRow}>
                <View style={styles.row}>
                  <View style={[styles.categoryIcon, { backgroundColor: iconBackground }]}>
                    <Icon source={item.icon ?? 'help-circle-outline'} size={18} color={color} />
                  </View>
                  <Text variant="bodyMedium" numberOfLines={1} style={styles.flex}>
                    {label}
                  </Text>
                  <Text variant="bodyMedium" style={styles.tabular}>
                    {money(item.totalMinor)}
                  </Text>
                  <Text variant="labelMedium" style={[styles.share, { color: theme.colors.onSurfaceVariant }]}>
                    {share}
                  </Text>
                  {categoryId !== null ? <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} /> : null}
                </View>
                <View style={styles.barIndent}>
                  <AnimatedBar percent={Math.max(percent, 1)} color={color} track={theme.colors.surfaceVariant} />
                  {limitMinor !== undefined ? (
                    <>
                      <View
                        style={[styles.limitTick, { left: `${tickPercent}%`, backgroundColor: theme.colors.onSurface }]}
                        testID={`reports-limit-tick-${categoryId ?? 'none'}`}
                      />
                      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {t('limits.report.tick', { limit: money(limitMinor) })}
                      </Text>
                    </>
                  ) : null}
                </View>
              </View>
            );
            const spoken = `${label}, ${money(item.totalMinor)}, ${share}`;
            return categoryId === null ? (
              <View key="none" accessible accessibilityLabel={spoken} testID="reports-category-none">
                {content}
              </View>
            ) : (
              <TouchableRipple
                key={categoryId}
                borderless
                style={styles.categoryTap}
                accessibilityRole="button"
                accessibilityLabel={spoken}
                accessibilityHint={t('reports.openEntriesHint')}
                testID={`reports-category-${categoryId}`}
                onPress={() => onOpen(categoryId)}>
                {content}
              </TouchableRipple>
            );
          })
        )}
      </Card.Content>
    </Card>
  );
}

/** Expenses by parent group (D-107); a group opens the entries of all its categories. */
function GroupRows({ groups, totalMinor, money, onOpen }: { groups: readonly GroupTotal[]; totalMinor: number; money: Money; onOpen: (group: GroupTotal) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const names = useNameBook(groups);
  return (
    <View testID="reports-groups">
      {groups.map((group) => {
        const label = group.groupId === null ? t('reports.groups.none') : groupName(group.groupId, { t, names });
        const percent = sharePercent(group.totalMinor, totalMinor);
        const share = t('home.categories.share', { percent: formatCount(percent, language) });
        const content = (
          <View style={styles.categoryRow}>
            <View style={styles.row}>
              <View style={[styles.categoryIcon, { backgroundColor: theme.colors.secondaryContainer }]}>
                <Icon source={group.icon ?? 'folder-outline'} size={18} color={theme.colors.onSecondaryContainer} />
              </View>
              <Text variant="bodyMedium" numberOfLines={1} style={styles.flex}>
                {label}
              </Text>
              <Text variant="bodyMedium" style={styles.tabular}>
                {money(group.totalMinor)}
              </Text>
              <Text variant="labelMedium" style={[styles.share, { color: theme.colors.onSurfaceVariant }]}>
                {share}
              </Text>
              {group.categoryIds.length > 0 ? <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} /> : null}
            </View>
            <View style={styles.barIndent}>
              <AnimatedBar percent={Math.max(percent, 1)} color={theme.colors.secondary} track={theme.colors.surfaceVariant} />
            </View>
          </View>
        );
        const spoken = `${label}, ${money(group.totalMinor)}, ${share}`;
        return group.groupId === null || group.categoryIds.length === 0 ? (
          <View key={group.groupId ?? 'none'} accessible accessibilityLabel={spoken} testID={`reports-group-${group.groupId ?? 'none'}`}>
            {content}
          </View>
        ) : (
          <TouchableRipple
            key={group.groupId}
            borderless
            style={styles.categoryTap}
            accessibilityRole="button"
            accessibilityLabel={spoken}
            accessibilityHint={t('reports.openEntriesHint')}
            testID={`reports-group-${group.groupId}`}
            onPress={() => onOpen(group)}>
            {content}
          </TouchableRipple>
        );
      })}
    </View>
  );
}

/** The period's entries as a CSV, after the same warning as Settings: the file is not encrypted. */
function ExportCard({ range, count }: { range: DateRange; count: number }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const backup = useBackupService();
  const csv = useCsvExport(backup, range);
  const [shownFor, setShownFor] = useState(range.from);
  if (shownFor !== range.from) {
    setShownFor(range.from);
    csv.reset();
  }

  return (
    <>
      <Card mode="outlined" testID="reports-export">
        <Card.Content style={styles.cardContent}>
          <View style={styles.row}>
            <Icon source="file-delimited-outline" size={20} color={theme.colors.primary} />
            <Text variant="titleSmall" style={styles.flex} accessibilityRole="header">
              {t('reports.export.title')}
            </Text>
          </View>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t(count === 1 ? 'reports.export.body.one' : 'reports.export.body', { range: formatDateRange(range, language), n: formatCount(count, language) })}
          </Text>
          <ActionButton
            kind="job"
            mode="contained-tonal"
            icon="export-variant"
            label={t('reports.export.action')}
            busyLabel={t('action.exporting')}
            doneLabel={t('action.exported')}
            failedLabel={t('action.exportFailed')}
            status={csv.buttonStatus}
            disabled={count === 0}
            testID="reports-export-csv"
            onPress={csv.ask}
          />
          {csv.doneText !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.primary }} testID="reports-export-done">
              {csv.doneText}
            </Text>
          ) : null}
          {csv.errorText !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.error }} testID="reports-export-error">
              {csv.errorText}
            </Text>
          ) : null}
        </Card.Content>
      </Card>
      {/* Beside the card, not in it: Paper gives the content its bottom padding only as the last child. */}
      <CsvWarningDialog
        csv={csv}
        testID="reports-export-dialog"
        cancelTestID="reports-export-cancel"
        saveTestID="reports-export-save"
        confirmTestID="reports-export-confirm"
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  periods: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  progress: { height: 2, marginTop: -8 },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  section: { gap: 8 },
  navigator: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swipe: { gap: 16 },
  titleTap: { borderRadius: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 40, paddingLeft: 8 },
  shrink: { flexShrink: 1 },
  navigatorTitle: { flex: 1, alignItems: 'center', gap: 2 },
  todayChip: { alignSelf: 'center' },
  hero: { padding: 20, paddingTop: 16, borderRadius: 28, gap: 12 },
  heroTap: { borderRadius: 16, margin: -8, padding: 8 },
  heroValue: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  figures: { flexDirection: 'row', gap: 8 },
  figure: { flex: 1, gap: 2 },
  figureValue: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  cardContent: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toggle: { flexDirection: 'row', gap: 6 },
  selection: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 16 },
  legend: { flexDirection: 'row', gap: 16 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  categoryRow: { gap: 6, paddingVertical: 4 },
  categoryTap: { borderRadius: 12, marginHorizontal: -8, paddingHorizontal: 8 },
  categoryIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  barIndent: { marginLeft: 40 },
  limitTick: { position: 'absolute', top: -2, width: 2, height: 12, borderRadius: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  share: { minWidth: 40, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
