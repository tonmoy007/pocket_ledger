import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { Button, Card, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StateView } from '@/components/state-view';
import { percentChange, resolveWeekStart, sharePercent, type CategoryBreakdown, type DashboardPeriod } from '@/domain/dashboard/dashboard';
import { pickContextualAction } from '@/domain/dashboard/next-action';
import { formatAmount } from '@/domain/money/money';
import { AmountSheet } from '@/features/bills/amount-sheet';
import { BillSnackbar } from '@/features/bills/bill-snackbar';
import { HomeBills } from '@/features/bills/home-bills';
import { useBillActions } from '@/features/bills/use-bill-actions';
import { HomeLoopCard } from '@/features/habit/home-loop-card';
import { TodayCard } from '@/features/habit/today-card';
import { HomeMemorySlot } from '@/features/insights/home-memory-slot';
import { HomeResumeCard, useResumeRun } from '@/features/insights/home-resume-card';
import { categoryLabel } from '@/features/receipt/category-label';
import { ReceiptSavedSnackbar } from '@/features/receipt/saved-snackbar';
import { HomeListCard, HomeShoppingCard, useHomeShopping } from '@/features/shopping/home-shopping-card';
import { useEntryActions } from '@/features/transactions/entry-actions';
import { openFilteredList } from '@/features/transactions/open-filtered';
import { TransactionRow } from '@/features/transactions/transactions-screen';
import { useUndone } from '@/features/transactions/undo-snackbar';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { DashboardSnapshot } from '@/services/dashboard-service';
import type { HabitHome } from '@/services/habit-service';
import type { DueBill } from '@/services/recurring-service';
import { useDashboardService, useHabitService } from '@/services/use-services';
import { useCaptureStore } from '@/stores/capture-store';
import { useSettingsStore } from '@/stores/settings-store';
import { withAlpha } from '@/theme/color';
import type { AppTheme } from '@/theme/theme';

import { HeroCard, HomeHeader, QuickActions, type HeroRange } from './home-hero';
import { HomeSkeleton } from './home-skeleton';
import { AnimatedBar, Reveal } from './motion';
import { useSettingsSwipe } from './use-settings-swipe';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: DashboardSnapshot };

type Money = (minor: number) => string;

/**
 * Home (SRS §6.1, §14.2). Built for a quick glance on a busy day: the balance and today's
 * spending first, the three ways to add an entry within thumb reach, then the period detail.
 */
export function DashboardScreen() {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const settingsSwipe = useSettingsSwipe();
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
  const [heroRange, setHeroRange] = useState<HeroRange>('today');
  const ledgerVersion = useCaptureStore((store) => store.ledgerVersion);
  const openQuickAdd = useCaptureStore((store) => store.openQuickAdd);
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
  // UX-021: one contextual action on Home. The receipt scan, due bill and habit card all report
  // here; pickContextualAction keeps at most one of them on screen.
  const { run: resumeRun, clear: clearResume } = useResumeRun(limitVersion);
  const shopping = useHomeShopping(limitVersion);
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
  // The quick-add keypad saves over Home without leaving it.
  const seenVersion = useRef(ledgerVersion);
  useEffect(() => {
    if (seenVersion.current === ledgerVersion) return;
    seenVersion.current = ledgerVersion;
    load();
  }, [ledgerVersion, load]);

  // A bill paid from its card changes the balance too, so both reload.
  const [billsVersion, setBillsVersion] = useState(0);
  const [amountFor, setAmountFor] = useState<DueBill | null>(null);
  const afterBillAction = useCallback(() => {
    setBillsVersion((value) => value + 1);
    load();
  }, [load]);
  const billActions = useBillActions(afterBillAction);

  const money: Money = (minor) => (hidden ? `${moneyFormat.symbol} ••••` : formatAmount(minor, moneyFormat, { alwaysShowFraction: true }));
  // The long-tap menu only: a left swipe on Home opens Settings on iPhone (D-255). A deleted
  // entry may have paid a bill, so the bills reload too.
  const entries = useEntryActions({ onChanged: afterBillAction, onRemoved: afterBillAction, money });
  useUndone(afterBillAction);

  let body;
  if (state.status === 'loading') {
    body = <HomeSkeleton />;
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
    const action = pickContextualAction({
      receipt: resumeRun !== null,
      bill: billCardShowing,
      salarySplit: habit?.card?.kind === 'split',
      pocketCheck: habit?.card != null,
      // With a list on Home, what may be due is one quiet line on that card instead.
      shopping: !shopping.hasList && shopping.due.length > 0,
    });
    body = (
      <>
        <Reveal index={0}>
          <HeroCard
            snapshot={snapshot}
            range={heroRange}
            onRangeChange={(range) => {
              setHeroRange(range);
              if (range !== 'today') setPeriod(range);
            }}
            money={money}
            hidden={hidden}
            onToggleHidden={() => setHidden((value) => !value)}
            onOpenSettings={() => router.push('/settings')}
          />
        </Reveal>
        <Reveal index={1}>
          <QuickActions />
        </Reveal>
        {habit !== null ? (
          <Reveal index={2}>
            <TodayCard number={habit.todayNumber} today={habit.today} money={money} onChanged={loadHabit} />
          </Reveal>
        ) : null}
        <HomeBills
          money={money}
          actions={billActions}
          version={billsVersion}
          onPaidDifferent={setAmountFor}
          onCardChange={setBillCardShowing}
          showCard={action === 'bill'}
        />
        {habit !== null && (action === 'salary-split' || action === 'pocket-check' || (action === null && habit.planLink !== null)) ? (
          <HomeLoopCard
            home={habit}
            money={money}
            onDismiss={(key) => {
              habitService.dismissCard(key).then(loadHabit, () => undefined);
            }}
            onChanged={load}
          />
        ) : null}
        {action === 'receipt' && resumeRun !== null ? <HomeResumeCard run={resumeRun} onDone={clearResume} /> : null}
        {shopping.hasList ? <HomeListCard shopping={shopping} money={money} /> : null}
        {action === 'shopping' ? <HomeShoppingCard items={shopping.due} /> : null}
        <HomeMemorySlot version={limitVersion} money={money} />
        {snapshot.hasTransactions ? (
          <>
            {/* With nothing spent before, there is nothing to compare with (D-261). */}
            {snapshot.comparison.previous.expenseMinor > 0 ? (
              <Reveal index={3}>
                <ComparisonCard snapshot={snapshot} period={period} money={money} />
              </Reveal>
            ) : null}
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
                    flush
                    money={money}
                    onOpen={() => router.push({ pathname: '/transaction/[id]', params: { id: item.id } })}
                    menuItems={() => entries.itemsFor(item)}
                    onMenu={() => entries.open(item)}
                  />
                ))}
              </View>
            </Reveal>
          </>
        ) : (
          <Reveal index={3}>
            <Card mode="outlined" testID="home-empty">
              <Card.Content style={styles.empty}>
                <Icon source="wallet-outline" size={40} color={theme.colors.primary} />
                <Text variant="titleMedium">{t('home.empty.title')}</Text>
                <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
                  {t('home.empty.body')}
                </Text>
                <Button mode="contained" icon="plus" testID="home-empty-add" onPress={() => openQuickAdd('expense')}>
                  {t('home.empty.action')}
                </Button>
              </Card.Content>
            </Card>
          </Reveal>
        )}
      </>
    );
  }

  return (
    <GestureDetector gesture={settingsSwipe}>
    <View style={[styles.fill, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="never"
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
      <HomeHeader onOpenSettings={() => router.push('/settings')} />
      {body}
      <View style={styles.offline}>
        <Icon source="shield-lock-outline" size={16} color={theme.colors.onSurfaceVariant} />
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('app.offlineNotice')}
        </Text>
      </View>
    </ScrollView>
    {/* A receipt scanned from the Scan tile closes back onto Home. */}
    {entries.sheets}
    <ReceiptSavedSnackbar onChanged={load} />
    <BillSnackbar actions={billActions} />
    <AmountSheet
      due={amountFor}
      onDismiss={() => setAmountFor(null)}
      onSave={(due, amountMinor, moneyPlaceId) => {
        setAmountFor(null);
        void billActions.paid(due, amountMinor, moneyPlaceId);
      }}
    />
    </View>
    </GestureDetector>
  );
}

/** Spending from the start of the period to today, against the same days of the previous one. */
function ComparisonCard({ snapshot, period, money }: { snapshot: DashboardSnapshot; period: DashboardPeriod; money: Money }) {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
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
    tint = change > 0 ? theme.colors.expense : theme.colors.income;
  }
  return (
    <Card mode="outlined" testID="home-comparison">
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
    <Card mode="outlined" testID="home-categories">
      <Card.Content style={styles.categories}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.categoriesTitle}>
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
                    <Icon source={row.icon} size={16} color={row.color} />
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
                  {categoryId !== null ? <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} /> : <View style={styles.noChevron} />}
                </View>
                <View style={styles.barIndent}>
                  <AnimatedBar thin percent={Math.max(percent, 1)} color={row.color} track={theme.colors.surfaceVariant} />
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
                <View>{content}</View>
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
    paddingTop: 4,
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
  // Rows of 48 with no gap: as close as they can be and still be easy to tap (D-282).
  categories: {
    paddingVertical: 10,
  },
  categoriesTitle: {
    marginBottom: 4,
  },
  categoryRow: {
    minHeight: 48,
    justifyContent: 'center',
  },
  categoryTap: {
    borderRadius: 12,
    marginHorizontal: -8,
    paddingHorizontal: 8,
  },
  // Keeps the amounts in one column when a row opens nothing.
  noChevron: {
    width: 18,
  },
  categoryIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barIndent: {
    marginTop: 2,
    marginLeft: 36,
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
