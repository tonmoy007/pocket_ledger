import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, IconButton, SegmentedButtons, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import {
  DASHBOARD_PERIODS,
  percentChange,
  resolveWeekStart,
  sharePercent,
  type CategoryBreakdown,
  type DashboardPeriod,
} from '@/domain/dashboard/dashboard';
import { formatAmount } from '@/domain/money/money';
import { AmountSheet } from '@/features/bills/amount-sheet';
import { BillSnackbar } from '@/features/bills/bill-snackbar';
import { HomeBills } from '@/features/bills/home-bills';
import { useBillActions } from '@/features/bills/use-bill-actions';
import { HomeLoopCard } from '@/features/habit/home-loop-card';
import { TodayCard } from '@/features/habit/today-card';
import { HomeMemorySlot } from '@/features/insights/home-memory-slot';
import { HomeResumeCard } from '@/features/insights/home-resume-card';
import { categoryLabel } from '@/features/receipt/category-label';
import { ReceiptSavedSnackbar } from '@/features/receipt/saved-snackbar';
import { openFilteredList } from '@/features/transactions/open-filtered';
import { TransactionRow } from '@/features/transactions/transactions-screen';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { DashboardSnapshot } from '@/services/dashboard-service';
import type { HabitHome } from '@/services/habit-service';
import type { DueBill } from '@/services/recurring-service';
import { useDashboardService, useHabitService } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useSettingsStore } from '@/stores/settings-store';
import { withAlpha } from '@/theme/color';

import { AnimatedBar, FadeSwap, PressableScale, Reveal } from './motion';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: DashboardSnapshot };

type Money = (minor: number) => string;

const HIDDEN_AMOUNT = '৳ ••••';

/**
 * Home (SRS §6.1, §14.2). Built for a quick glance on a busy day: the balance and today's
 * spending first, the three ways to add an entry within thumb reach, then the period detail.
 */
export function DashboardScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const dashboard = useDashboardService();
  const openingBalance = useSettingsStore((state) => state.openingBalance);
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const handSetIncomeDate = useSettingsStore((state) => state.nextIncomeDate);
  const pocketCheckDay = useSettingsStore((state) => state.pocketCheckDay);
  const storyDay = useSettingsStore((state) => state.storyDay);
  const worthItCard = useSettingsStore((state) => state.worthItCard);
  const habitService = useHabitService();
  const [habit, setHabit] = useState<HabitHome | null>(null);
  const [billCardShowing, setBillCardShowing] = useState(false);
  const habitRequest = useRef(0);
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const [hidden, setHidden] = useState(false);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);

  // The habit loop never stops Home: if its figures cannot be read, its cards are left out.
  const loadHabit = useCallback(() => {
    const token = ++habitRequest.current;
    const loop = { weekStart: resolveWeekStart(weekStartSetting, getDeviceFirstWeekday()), storyDay, worthItCard };
    habitService.home({ handSetIncomeDate, openingBalance, pocketCheckDay, loop }).then(
      (value) => {
        if (token === habitRequest.current) setHabit(value);
      },
      () => {
        if (token === habitRequest.current) setHabit(null);
      },
    );
  }, [habitService, handSetIncomeDate, openingBalance, pocketCheckDay, weekStartSetting, storyDay, worthItCard]);

  const [limitVersion, setLimitVersion] = useState(0);
  const load = useCallback(() => {
    loadHabit();
    setLimitVersion((value) => value + 1);
    const token = ++request.current;
    const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
    dashboard.load({ period, openingBalance, weekStart }).then(
      (snapshot) => {
        if (token !== request.current) return;
        setState({ status: 'ready', snapshot });
        setRefreshing(false);
      },
      () => {
        if (token !== request.current) return;
        setState({ status: 'error' });
        setRefreshing(false);
      },
    );
  }, [dashboard, period, openingBalance, weekStartSetting, loadHabit]);

  // Reload when Home is shown (an entry or the opening balance may have changed) and when inputs change.
  useFocusEffect(load);

  // A bill paid from its card changes the balance too, so both reload.
  const [billsVersion, setBillsVersion] = useState(0);
  const [amountFor, setAmountFor] = useState<DueBill | null>(null);
  const afterBillAction = useCallback(() => {
    setBillsVersion((value) => value + 1);
    load();
  }, [load]);
  const billActions = useBillActions(afterBillAction);

  const money: Money = (minor) => (hidden ? HIDDEN_AMOUNT : formatAmount(minor, language, { alwaysShowFraction: true }));

  let body;
  if (state.status === 'loading') {
    body = <StateView loading title={t('tabs.home')} />;
  } else if (state.status === 'error') {
    body = (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('home.loadError')}
        testID="home-load-error"
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    const { snapshot } = state;
    body = (
      <>
        {habit !== null ? (
          <Reveal index={0}>
            <TodayCard number={habit.todayNumber} today={habit.today} money={money} onChanged={loadHabit} />
          </Reveal>
        ) : null}
        <Reveal index={0}>
          <BalanceCard
            snapshot={snapshot}
            money={money}
            hidden={hidden}
            onToggleHidden={() => setHidden((value) => !value)}
            onOpenSettings={() => router.push('/settings')}
          />
        </Reveal>
        <Reveal index={1}>
          <QuickActions />
        </Reveal>
        <HomeBills money={money} actions={billActions} version={billsVersion} onPaidDifferent={setAmountFor} onCardChange={setBillCardShowing} />
        {habit !== null && !billCardShowing ? (
          <HomeLoopCard
            home={habit}
            money={money}
            onDismiss={(key) => {
              habitService.dismissCard(key).then(loadHabit, () => undefined);
            }}
            onChanged={load}
          />
        ) : null}
        <HomeResumeCard version={limitVersion} />
        <HomeMemorySlot version={limitVersion} money={money} />
        <Reveal index={2} style={styles.section}>
          <SegmentedButtons
            value={period}
            onValueChange={(value) => {
              const next = DASHBOARD_PERIODS.find((option) => option === value);
              if (next !== undefined) setPeriod(next);
            }}
            buttons={DASHBOARD_PERIODS.map((option) => ({
              value: option,
              label: t(`home.period.${option}`),
              testID: `home-period-${option}`,
            }))}
          />
          <PeriodCard snapshot={snapshot} period={period} money={money} />
        </Reveal>
        {snapshot.hasTransactions ? (
          <>
            <Reveal index={3}>
              <ComparisonCard snapshot={snapshot} period={period} money={money} />
            </Reveal>
            <Reveal index={4}>
              <CategoryCard
                breakdown={snapshot.categories}
                money={money}
                onOpen={(categoryId) =>
                  openFilteredList(router, { type: 'expense', categoryId, from: snapshot.period.range.from, to: snapshot.period.range.to })
                }
              />
            </Reveal>
            <Reveal index={5} style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text variant="titleMedium" accessibilityRole="header">
                  {t('home.recent.title')}
                </Text>
                <Button compact icon="chevron-right" contentStyle={styles.reverse} testID="home-see-all" onPress={() => router.navigate('/transactions')}>
                  {t('home.recent.seeAll')}
                </Button>
              </View>
              <View testID="home-recent">
                {snapshot.recent.map((item, index) => (
                  <TransactionRow
                    key={item.id}
                    item={item}
                    first={index === 0}
                    last={index === snapshot.recent.length - 1}
                    money={money}
                    onOpen={() => router.push({ pathname: '/transaction/[id]', params: { id: item.id } })}
                  />
                ))}
              </View>
            </Reveal>
          </>
        ) : (
          <Reveal index={3}>
            <Card mode="contained" testID="home-empty">
              <Card.Content style={styles.empty}>
                <Icon source="wallet-outline" size={40} color={theme.colors.primary} />
                <Text variant="titleMedium">{t('home.empty.title')}</Text>
                <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
                  {t('home.empty.body')}
                </Text>
              </Card.Content>
            </Card>
          </Reveal>
        )}
      </>
    );
  }

  return (
    <View style={styles.fill}>
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      testID="home-screen"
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
      <View style={styles.offline}>
        <Icon source="shield-lock-outline" size={16} color={theme.colors.onSurfaceVariant} />
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('app.offlineNotice')}
        </Text>
      </View>
    </ScrollView>
    {/* A receipt scanned from the Scan tile closes back onto Home. */}
    <ReceiptSavedSnackbar onChanged={load} />
    <BillSnackbar actions={billActions} />
    <AmountSheet
      due={amountFor}
      onDismiss={() => setAmountFor(null)}
      onSave={(due, amountMinor) => {
        setAmountFor(null);
        void billActions.paid(due, amountMinor);
      }}
    />
    </View>
  );
}

function signed(minor: number, money: Money): string {
  const text = money(minor);
  return minor > 0 && text !== HIDDEN_AMOUNT ? `+${text}` : text;
}

/** "Balance" only with an opening balance; otherwise "Net", never "Balance" (SRS §6.1). */
function BalanceCard({
  snapshot,
  money,
  hidden,
  onToggleHidden,
  onOpenSettings,
}: {
  snapshot: DashboardSnapshot;
  money: Money;
  hidden: boolean;
  onToggleHidden: () => void;
  onOpenSettings: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const { balance, todayTotals } = snapshot;
  const label = t(balance.kind === 'balance' ? 'home.balance' : 'home.net');
  const value = balance.kind === 'balance' ? money(balance.amountMinor) : signed(balance.amountMinor, money);
  const spoken = hidden ? t('home.amounts.hidden') : value;
  const onCard = theme.colors.onPrimary;
  return (
    <Surface mode="flat" elevation={2} style={[styles.balance, { backgroundColor: theme.colors.primary }]} testID="home-balance-card">
      <View style={styles.balanceTop}>
        <Text variant="labelLarge" style={[styles.flex, { color: onCard }]} testID={`home-balance-label-${balance.kind}`}>
          {label}
        </Text>
        <IconButton
          icon={hidden ? 'eye-off-outline' : 'eye-outline'}
          size={20}
          iconColor={onCard}
          style={styles.eye}
          accessibilityLabel={t(hidden ? 'home.amounts.show' : 'home.amounts.hide')}
          testID="home-toggle-amounts"
          onPress={onToggleHidden}
        />
      </View>
      <FadeSwap swapKey={value}>
        <Text
          variant="displaySmall"
          numberOfLines={1}
          adjustsFontSizeToFit
          accessibilityLabel={`${label}, ${spoken}`}
          style={[styles.balanceValue, { color: onCard }]}
          testID="home-balance-value">
          {value}
        </Text>
      </FadeSwap>
      <Text variant="bodySmall" style={{ color: onCard, opacity: 0.85 }}>
        {balance.kind === 'balance'
          ? t('home.balance.since', { date: formatDate(balance.since, language) })
          : t('home.net.body')}
      </Text>
      <View style={styles.balanceBottom}>
        <View style={[styles.pill, { backgroundColor: withAlpha(theme.colors.onPrimary, 0.15) }]} testID="home-today">
          <Icon source="calendar-today" size={16} color={onCard} />
          <Text variant="labelLarge" style={{ color: onCard }}>
            {todayTotals.expenseMinor > 0 ? t('home.today.spent', { amount: money(todayTotals.expenseMinor) }) : t('home.today.none')}
          </Text>
        </View>
        {balance.kind === 'balance' ? (
          <IconButton
            icon="pencil-outline"
            size={20}
            iconColor={onCard}
            style={styles.eye}
            accessibilityLabel={t('home.balance.edit')}
            testID="home-opening-balance"
            onPress={onOpenSettings}
          />
        ) : (
          <Button
            mode="contained"
            compact
            buttonColor={theme.colors.onPrimary}
            textColor={theme.colors.primary}
            icon="wallet-plus-outline"
            testID="home-opening-balance"
            onPress={onOpenSettings}>
            {t('home.net.action')}
          </Button>
        )}
      </View>
    </Surface>
  );
}

/** Big, thumb-sized tiles: adding an entry is the most common thing done on Home. */
function QuickActions() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const actions = [
    { key: 'add', icon: 'plus', label: t('home.action.add'), primary: true, go: () => router.push('/transaction/new') },
    { key: 'voice', icon: 'microphone', label: t('home.action.voice'), primary: false, go: () => router.navigate('/voice') },
    { key: 'scan', icon: 'line-scan', label: t('home.action.scan'), primary: false, go: () => {
        useReceiptScanStore.getState().setTarget(null);
        router.push('/receipt/capture');
      } },
  ] as const;
  return (
    <View style={styles.actions} accessibilityLabel={t('home.quickActions')} testID="home-quick-actions">
      {actions.map((action) => {
        const background = action.primary ? theme.colors.secondaryContainer : theme.colors.surfaceVariant;
        const foreground = action.primary ? theme.colors.onSecondaryContainer : theme.colors.onSurfaceVariant;
        return (
          <PressableScale
            key={action.key}
            style={[styles.tile, { backgroundColor: background }]}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            testID={`home-${action.key}`}
            onPress={action.go}>
            <View style={[styles.tileIcon, { backgroundColor: action.primary ? theme.colors.primary : theme.colors.surface }]}>
              <Icon source={action.icon} size={24} color={action.primary ? theme.colors.onPrimary : theme.colors.primary} />
            </View>
            <Text variant="labelLarge" style={{ color: foreground }} numberOfLines={1}>
              {action.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** Income, expenses and net for the whole selected week or month, labelled with the period. */
function PeriodCard({ snapshot, period, money }: { snapshot: DashboardSnapshot; period: DashboardPeriod; money: Money }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const { range, totals } = snapshot.period;
  const net = totals.incomeMinor - totals.expenseMinor;
  const figures = [
    { key: 'income', icon: 'arrow-down-circle-outline', label: t('home.income'), value: `+${money(totals.incomeMinor)}`, color: theme.colors.primary },
    { key: 'expense', icon: 'arrow-up-circle-outline', label: t('home.expenses'), value: `−${money(totals.expenseMinor)}`, color: theme.colors.error },
    { key: 'net', icon: 'scale-balance', label: t('home.period.net'), value: signed(net, money), color: theme.colors.onSurface },
  ];
  // How much of the period's income has gone out; a plain visual next to the written figures.
  const spentShare = totals.incomeMinor > 0 ? Math.min(100, sharePercent(totals.expenseMinor, totals.incomeMinor)) : totals.expenseMinor > 0 ? 100 : 0;
  return (
    <Card mode="contained" testID="home-period-card">
      <Card.Content style={styles.cardContent}>
        <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }} testID="home-period-range">
          {t('home.period.range', { from: formatDate(range.from, language), to: formatDate(range.to, language) })}
        </Text>
        <View style={styles.figures}>
          {figures.map((figure) => (
            <View key={figure.key} style={styles.figure} accessible accessibilityLabel={`${figure.label}, ${figure.value}`}>
              <View style={styles.row}>
                <Icon source={figure.icon} size={16} color={figure.color} />
                <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {figure.label}
                </Text>
              </View>
              <FadeSwap swapKey={`${period}-${figure.value}`}>
                <Text
                  variant="titleMedium"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[styles.figureValue, { color: figure.color }]}
                  testID={`home-period-${figure.key}`}>
                  {figure.value}
                </Text>
              </FadeSwap>
            </View>
          ))}
        </View>
        <AnimatedBar percent={spentShare} color={theme.colors.error} track={withAlpha(theme.colors.primary, 0.25)} />
      </Card.Content>
    </Card>
  );
}

/** Spending from the start of the period to today, against the same days of the previous one. */
function ComparisonCard({ snapshot, period, money }: { snapshot: DashboardSnapshot; period: DashboardPeriod; money: Money }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const { ranges, current, previous } = snapshot.comparison;
  const change = percentChange(current.expenseMinor, previous.expenseMinor);
  let verdict: string;
  let icon: string;
  let tint = theme.colors.onSurfaceVariant;
  if (change === null) {
    verdict = t('home.compare.none');
    icon = 'minus';
  } else if (change === 0) {
    verdict = t('home.compare.same');
    icon = 'equal';
  } else {
    verdict = t(change > 0 ? 'home.compare.more' : 'home.compare.less', { percent: formatCount(Math.abs(change), language) });
    icon = change > 0 ? 'trending-up' : 'trending-down';
    tint = change > 0 ? theme.colors.error : theme.colors.primary;
  }
  return (
    <Card mode="contained" testID="home-comparison">
      <Card.Content style={styles.cardContent}>
        <View style={styles.compareHeader}>
          <Text variant="titleSmall" accessibilityRole="header" style={styles.compareTitle}>
            {t('home.compare.title')}
          </Text>
          <View style={[styles.verdict, { backgroundColor: withAlpha(tint, 0.12) }]}>
            <Icon source={icon} size={16} color={tint} />
            <Text variant="labelMedium" style={{ color: tint, flexShrink: 1 }} testID="home-comparison-verdict">
              {verdict}
            </Text>
          </View>
        </View>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="home-comparison-body">
          {t(period === 'week' ? 'home.compare.week' : 'home.compare.month', {
            amount: money(current.expenseMinor),
            from: formatDate(ranges.current.from, language),
            previous: money(previous.expenseMinor),
          })}
        </Text>
      </Card.Content>
    </Card>
  );
}

/** Expenses of the period by category, largest first; percentages are written out, not only drawn. */
function CategoryCard({
  breakdown,
  money,
  onOpen,
}: {
  breakdown: CategoryBreakdown;
  money: Money;
  /** Opens the period's entries in one category; not offered for "Other" or uncategorized entries. */
  onOpen: (categoryId: string) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const rows = breakdown.top.map((item) => ({
    key: item.categoryId ?? 'none',
    categoryId: item.categoryId,
    label: categoryLabel({ id: item.categoryId, name: item.name, isDefault: item.isDefault }, t, t('transactions.uncategorized')),
    icon: item.icon ?? 'help-circle-outline',
    color: item.color ?? theme.colors.outline,
    totalMinor: item.totalMinor,
  }));
  if (breakdown.otherMinor > 0) {
    rows.push({
      key: 'other',
      categoryId: null,
      label: t('home.categories.other'),
      icon: 'dots-horizontal',
      color: theme.colors.outline,
      totalMinor: breakdown.otherMinor,
    });
  }
  return (
    <Card mode="contained" testID="home-categories">
      <Card.Content style={styles.cardContent}>
        <Text variant="titleSmall" accessibilityRole="header">
          {t('home.categories.title')}
        </Text>
        {rows.length === 0 ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="home-categories-empty">
            {t('home.categories.empty')}
          </Text>
        ) : (
          rows.map((row) => {
            const percent = sharePercent(row.totalMinor, breakdown.totalMinor);
            const share = t('home.categories.share', { percent: formatCount(percent, language) });
            const categoryId = row.categoryId;
            const content = (
              <>
                <View style={styles.row}>
                  <View style={[styles.categoryIcon, { backgroundColor: withAlpha(row.color, 0.15) }]}>
                    <Icon source={row.icon} size={18} color={row.color} />
                  </View>
                  <Text variant="bodyMedium" numberOfLines={1} style={styles.flex}>
                    {row.label}
                  </Text>
                  <Text variant="bodyMedium" style={styles.tabular}>
                    {money(row.totalMinor)}
                  </Text>
                  <Text variant="labelMedium" style={[styles.share, { color: theme.colors.onSurfaceVariant }]}>
                    {share}
                  </Text>
                  {categoryId !== null ? <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} /> : null}
                </View>
                <View style={styles.barIndent}>
                  <AnimatedBar percent={Math.max(percent, 1)} color={row.color} track={theme.colors.surfaceVariant} />
                </View>
              </>
            );
            const label = `${row.label}, ${money(row.totalMinor)}, ${share}`;
            return categoryId === null ? (
              <View key={row.key} style={styles.categoryRow} accessible accessibilityLabel={label} testID={`home-category-${row.key}`}>
                {content}
              </View>
            ) : (
              <TouchableRipple
                key={row.key}
                borderless
                style={[styles.categoryRow, styles.categoryTap]}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityHint={t('home.categories.openHint')}
                testID={`home-category-${row.key}`}
                onPress={() => onOpen(categoryId)}>
                <View style={styles.categoryRow}>{content}</View>
              </TouchableRipple>
            );
          })
        )}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  balance: {
    padding: 20,
    paddingTop: 12,
    borderRadius: 28,
    gap: 6,
  },
  balanceTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eye: {
    margin: 0,
    marginRight: -8,
  },
  balanceValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  balanceBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  tile: {
    flex: 1,
    minHeight: 96,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  tileIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardContent: {
    gap: 12,
  },
  figures: {
    flexDirection: 'row',
    gap: 8,
  },
  figure: {
    flex: 1,
    gap: 4,
  },
  figureValue: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reverse: {
    flexDirection: 'row-reverse',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  // The verdict can be long (and longer in Bangla): it moves under the title instead of squeezing it.
  compareHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  compareTitle: {
    flexShrink: 0,
  },
  verdict: {
    maxWidth: '100%',
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  categoryRow: {
    gap: 6,
  },
  categoryTap: {
    borderRadius: 12,
    marginHorizontal: -8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  categoryIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barIndent: {
    marginLeft: 40,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  share: {
    minWidth: 40,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 24,
  },
  center: {
    textAlign: 'center',
  },
});
