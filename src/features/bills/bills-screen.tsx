import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, FAB, Icon, List, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { Category } from '@/domain/category/category';
import { makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { IncomeCycle } from '@/domain/income/income-cycle';
import { formatAmount } from '@/domain/money/money';
import type { BillCandidate } from '@/domain/recurring/detection';
import { CategoryBadge } from '@/features/categories/category-badge';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BillsOverview, DueBill, TrackedBill } from '@/services/recurring-service';
import { useRecurringService, useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { AmountSheet } from './amount-sheet';
import { BillSnackbar } from './bill-snackbar';
import { frequencyLabel, perLabel, shortDate } from './bill-text';
import { candidateToParams } from './candidate-params';
import { DueBillCard } from './due-bill-card';
import { useBillActions } from './use-bill-actions';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly overview: BillsOverview; readonly categories: ReadonlyMap<string, Category> };

const LAYOUT = LinearTransition.duration(220).reduceMotion(ReduceMotion.System);
const enter = (index: number) => FadeInDown.duration(260).delay(Math.min(index, 6) * 40).reduceMotion(ReduceMotion.System);

/**
 * Bills and subscriptions (SRS §6.5, §9.3 C and D, §12, §23.3, §23.5.15): what is due, the next
 * income, suggestions found in the history, and every tracked bill. Observed history and
 * estimates are labelled apart.
 */
export function BillsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const service = useRecurringService();
  const handSet = useSettingsStore((state) => state.nextIncomeDate);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [amountFor, setAmountFor] = useState<DueBill | null>(null);
  const request = useRef(0);

  const load = useCallback(() => {
    const token = ++request.current;
    Promise.all([service.overview(handSet), service.expenseCategories()]).then(
      ([overview, categories]) => {
        if (token !== request.current) return;
        setState({ status: 'ready', overview, categories: new Map(categories.map((category) => [category.id, category])) });
        setRefreshing(false);
      },
      () => {
        if (token !== request.current) return;
        setState({ status: 'error' });
        setRefreshing(false);
      },
    );
  }, [service, handSet]);

  useFocusEffect(load);
  const actions = useBillActions(load);

  if (state.status === 'loading') return <StateView loading title={t('bills.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('bills.loadError')}
        testID="bills-load-error"
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  const { overview, categories } = state;
  const nameOf = (candidate: BillCandidate) => {
    if (candidate.merchant !== null) return candidate.merchant;
    const category = candidate.categoryId === null ? undefined : categories.get(candidate.categoryId);
    return category ? categoryLabel(category, t, category.name) : t('transactions.uncategorized');
  };
  let index = 0;

  return (
    <View style={styles.fill}>
      <ScrollView
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]}
        testID="bills-screen"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
          />
        }>
        <MotionView entering={enter(index++)}>
          <IncomeCard cycle={overview.income} today={overview.today} />
        </MotionView>

        {overview.due.length > 0 ? (
          <MotionView entering={enter(index++)} layout={LAYOUT} style={styles.section}>
            <Text variant="titleMedium" accessibilityRole="header">
              {t('bills.due.title')}
            </Text>
            {overview.due.map((due) => (
              <DueBillCard
                key={due.occurrenceId}
                due={due}
                today={overview.today}
                busy={actions.busyId === due.occurrenceId}
                onPaid={(item) => void actions.paid(item)}
                onPaidDifferent={setAmountFor}
                onSkip={(item) => void actions.skip(item)}
                onLink={(item) => void actions.link(item)}
                onOpen={(item) => router.push({ pathname: '/bills/edit', params: { id: item.bill.id } })}
              />
            ))}
          </MotionView>
        ) : null}

        {overview.candidates.length > 0 ? (
          <MotionView entering={enter(index++)} layout={LAYOUT} style={styles.section} testID="bills-suggestions">
            <Text variant="titleMedium" accessibilityRole="header">
              {t('bills.suggestions.title')}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('bills.suggestions.body')}
            </Text>
            {overview.candidates.map((candidate, position) => (
              <CandidateCard
                key={candidate.key}
                candidate={candidate}
                name={nameOf(candidate)}
                category={candidate.categoryId === null ? undefined : categories.get(candidate.categoryId)}
                today={overview.today}
                testID={`bills-suggestion-${position}`}
                onTrack={() =>
                  router.push({ pathname: '/bills/edit', params: { prefill: '1', ...candidateToParams(candidate, nameOf(candidate)) } })
                }
                onDismiss={async () => {
                  await service.dismissCandidate(candidate.key).catch(() => undefined);
                  load();
                }}
              />
            ))}
          </MotionView>
        ) : null}

        <MotionView entering={enter(index++)} layout={LAYOUT} style={styles.section}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('bills.tracked.title')}
          </Text>
          {overview.tracked.length === 0 ? (
            <Card mode="contained" testID="bills-empty">
              <Card.Content style={styles.empty}>
                <Icon source="calendar-sync-outline" size={36} color={theme.colors.primary} />
                <Text variant="bodyMedium" style={styles.center}>
                  {t('bills.tracked.empty')}
                </Text>
              </Card.Content>
            </Card>
          ) : (
            <Card mode="contained">
              {overview.tracked.map((item) => (
                <TrackedRow
                  key={item.bill.id}
                  item={item}
                  category={item.bill.categoryId === null ? undefined : categories.get(item.bill.categoryId)}
                  today={overview.today}
                  onOpen={() => router.push({ pathname: '/bills/edit', params: { id: item.bill.id } })}
                />
              ))}
            </Card>
          )}
        </MotionView>

        {overview.ended.length > 0 ? (
          <List.Accordion
            title={t('bills.ended.title', { n: overview.ended.length })}
            style={{ backgroundColor: theme.colors.background }}
            testID="bills-ended">
            <Text variant="bodySmall" style={[styles.endedBody, { color: theme.colors.onSurfaceVariant }]}>
              {t('bills.ended.body')}
            </Text>
            {overview.ended.map((bill) => (
              <List.Item
                key={bill.id}
                title={bill.name}
                onPress={() => router.push({ pathname: '/bills/edit', params: { id: bill.id } })}
                right={() => (
                  <Button
                    compact
                    testID={`bills-resume-${bill.id}`}
                    onPress={async () => {
                      await service.resumeBill(bill.id).catch(() => undefined);
                      load();
                    }}>
                    {t('bills.resume')}
                  </Button>
                )}
              />
            ))}
          </List.Accordion>
        ) : null}

        <View style={styles.offline}>
          <Icon source="shield-lock-outline" size={16} color={theme.colors.onSurfaceVariant} />
          <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('bills.editor.offline')}
          </Text>
        </View>
      </ScrollView>

      <FAB icon="plus" label={t('bills.add')} style={[styles.fab, { bottom: insets.bottom + 16 }]} testID="bills-add" onPress={() => router.push('/bills/edit')} />
      <BillSnackbar actions={actions} />
      <AmountSheet
        due={amountFor}
        onDismiss={() => setAmountFor(null)}
        onSave={(due, amountMinor) => {
          setAmountFor(null);
          void actions.paid(due, amountMinor);
        }}
      />
    </View>
  );
}

function IncomeCard({ cycle, today }: { cycle: IncomeCycle; today: LocalDate }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const settings = useSettingsService();
  const [picking, setPicking] = useState(false);
  const date = (value: LocalDate) => shortDate(value, language, today);

  let title: string;
  let basis: string | null = null;
  if (cycle.kind === 'regular') {
    title = cycle.late
      ? t('bills.income.late', { date: date(cycle.nextDate) })
      : t(cycle.frequency === 'weekly' ? 'bills.income.regularWeekly' : 'bills.income.regular', { date: date(cycle.nextDate) });
    basis = t('bills.income.basis', { n: formatCount(cycle.basedOn, language) });
  } else if (cycle.kind === 'irregular') {
    title = cycle.late ? t('bills.income.late', { date: date(cycle.nextDate) }) : t('bills.income.irregular', { date: date(cycle.nextDate) });
    basis = t('bills.income.basisIrregular', { n: formatCount(cycle.basedOn, language), amount: formatAmount(cycle.usualAmountMinor, moneyFormat) });
  } else if (cycle.kind === 'hand_set') {
    title = t('bills.income.handSet', { date: date(cycle.nextDate) });
  } else {
    title = t('bills.income.none');
  }

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    setPicking(false);
    if (event.type !== 'set' || !picked) return;
    const value = makeLocalDate(picked.getFullYear(), picked.getMonth() + 1, picked.getDate());
    if (value !== null && value >= today) settings.setNextIncomeDate(value).catch(() => undefined);
  };

  return (
    <Card mode="contained" testID="bills-income">
      <Card.Content style={styles.incomeContent}>
        <View style={styles.row}>
          <Icon source="cash-plus" size={20} color={theme.colors.primary} />
          <Text variant="titleSmall" accessibilityRole="header" style={styles.flex}>
            {t('bills.income.title')}
          </Text>
        </View>
        <Text variant="bodyLarge" testID="bills-income-text">
          {title}
        </Text>
        {basis !== null ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {basis}
          </Text>
        ) : null}
        <View style={styles.row}>
          <Button compact mode="text" icon="calendar-edit" testID="bills-income-set" onPress={() => setPicking(true)}>
            {t(cycle.kind === 'not_enough_data' ? 'bills.income.set' : 'bills.income.change')}
          </Button>
          {cycle.kind === 'hand_set' ? (
            <Button compact mode="text" testID="bills-income-clear" onPress={() => settings.setNextIncomeDate(null).catch(() => undefined)}>
              {t('bills.income.clear')}
            </Button>
          ) : null}
        </View>
        {picking ? (
          <DateTimePicker
            value={new Date(`${cycle.kind === 'not_enough_data' ? today : cycle.nextDate < today ? today : cycle.nextDate}T12:00:00`)}
            minimumDate={new Date(`${today}T00:00:00`)}
            mode="date"
            onChange={onPick}
          />
        ) : null}
      </Card.Content>
    </Card>
  );
}

function CandidateCard({
  candidate,
  name,
  category,
  today,
  testID,
  onTrack,
  onDismiss,
}: {
  candidate: BillCandidate;
  name: string;
  category: Category | undefined;
  today: LocalDate;
  testID: string;
  onTrack: () => void;
  onDismiss: () => void;
}) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const summary =
    candidate.frequency === 'weekly'
      ? t('bills.suggestion.summaryWeekly', { amount: money(candidate.typicalAmountMinor) })
      : t('bills.suggestion.summary', {
          amount: money(candidate.typicalAmountMinor),
          frequency: perLabel(candidate.frequency, null, t, language),
          day: t('bills.dayOfMonth', { day: formatCount(candidate.usualDay ?? 1, language) }),
        });
  return (
    <Card mode="outlined" testID={testID}>
      <Card.Content style={styles.candidate}>
        <View style={styles.row}>
          <CategoryBadge icon={category?.icon ?? 'calendar-sync-outline'} color={category?.color ?? theme.colors.primary} size={36} />
          <View style={styles.flex}>
            <Text variant="titleMedium" numberOfLines={1}>
              {name}
            </Text>
            <Text variant="bodyMedium">{summary}</Text>
          </View>
          <Chip compact style={{ backgroundColor: theme.colors.secondaryContainer }} textStyle={{ color: theme.colors.onSecondaryContainer }}>
            {t(`bills.suggestion.confidence.${candidate.confidence}`)}
          </Chip>
        </View>
        {/* Observed history and the estimate are labelled apart (SRS §12). */}
        <View style={styles.facts}>
          <View style={styles.row}>
            <Icon source="history" size={16} color={theme.colors.onSurfaceVariant} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('bills.suggestion.observed', {
                n: formatCount(candidate.occurrences, language),
                date: shortDate(candidate.lastSeen, language, today),
              })}
            </Text>
          </View>
          <View style={styles.row}>
            <Icon source="crystal-ball" size={16} color={theme.colors.onSurfaceVariant} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('bills.suggestion.next', { date: shortDate(candidate.nextEstimated, language, today) })}
            </Text>
          </View>
          {candidate.isVariable ? (
            <View style={styles.row}>
              <Icon source="chart-bell-curve" size={16} color={theme.colors.onSurfaceVariant} />
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('bills.suggestion.range', { min: money(candidate.minAmountMinor), max: money(candidate.maxAmountMinor) })}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.actions}>
          <Button mode="text" testID={`${testID}-dismiss`} onPress={onDismiss}>
            {t('bills.suggestion.dismiss')}
          </Button>
          <Button mode="contained-tonal" icon="bell-plus-outline" testID={`${testID}-track`} onPress={onTrack}>
            {t('bills.suggestion.track')}
          </Button>
        </View>
      </Card.Content>
    </Card>
  );
}

function TrackedRow({ item, category, today, onOpen }: { item: TrackedBill; category: Category | undefined; today: LocalDate; onOpen: () => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const { bill, usual } = item;
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const details = [
    frequencyLabel(bill.frequency, bill.intervalDays, t, language),
    t('bills.row.next', { date: shortDate(item.nextDueDate, language, today) }),
    usual.isVariable ? t('bills.row.variable') : t('bills.row.yearly', { amount: money(item.yearlyMinor) }),
  ];
  return (
    <TouchableRipple
      accessibilityRole="button"
      accessibilityHint={t('bills.row.openHint')}
      testID={`bills-row-${bill.id}`}
      onPress={onOpen}>
      <View style={styles.trackedRow}>
        <CategoryBadge icon={category?.icon ?? 'calendar-sync-outline'} color={category?.color ?? theme.colors.primary} size={36} />
        <View style={styles.flex}>
          <Text variant="bodyLarge" numberOfLines={1}>
            {bill.name}
          </Text>
          <Text variant="bodySmall" numberOfLines={2} style={{ color: theme.colors.onSurfaceVariant }}>
            {details.join(' · ')}
          </Text>
        </View>
        <Text variant="titleSmall" style={styles.tabular}>
          {money(usual.amountMinor)}
        </Text>
        <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 16,
  },
  section: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  incomeContent: {
    gap: 6,
  },
  candidate: {
    gap: 10,
  },
  facts: {
    gap: 4,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  trackedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 16,
  },
  center: {
    textAlign: 'center',
  },
  endedBody: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  fab: {
    position: 'absolute',
    right: 16,
  },
});
