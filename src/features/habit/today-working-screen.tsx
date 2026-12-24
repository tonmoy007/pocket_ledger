import { scaleStep } from '@/domain/money/currency';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Divider, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import type { LocalDate } from '@/domain/date/local-date';
import { ROUND_TO_MINOR, type TodayNumber } from '@/domain/habit/today-number';
import { formatAmount } from '@/domain/money/money';
import { shortDate } from '@/features/bills/bill-text';
import { Reveal } from '@/features/dashboard/motion';
import { openFilteredList } from '@/features/transactions/open-filtered';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { HabitHome } from '@/services/habit-service';
import { useHabitService, useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { NextIncomeButton } from './next-income-picker';
import { TodayCard } from './today-card';

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; home: HabitHome };

/**
 * The working behind today's number (SRS §23.5.1 "Explain"): each term, where it comes from, and
 * the assumed next income date, which the user can change. Every row opens its records.
 */
export function TodayWorkingScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useHabitService();
  const settings = useSettingsService();
  const openingBalance = useSettingsStore((state) => state.openingBalance);
  const handSetIncomeDate = useSettingsStore((state) => state.nextIncomeDate);
  const pocketCheckDay = useSettingsStore((state) => state.pocketCheckDay);
  const [state, setState] = useState<State>({ status: 'loading' });
  const request = useRef(0);
  const money = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: false });

  const load = useCallback(() => {
    const token = ++request.current;
    service.home({ handSetIncomeDate, openingBalance, pocketCheckDay }).then(
      (home) => {
        if (token === request.current) setState({ status: 'ready', home });
      },
      () => {
        if (token === request.current) setState({ status: 'error' });
      },
    );
  }, [service, handSetIncomeDate, openingBalance, pocketCheckDay]);
  useFocusEffect(load);

  if (state.status === 'loading') return <StateView loading title={t('today.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('today.loadError')}
        testID="today-load-error"
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  const { home } = state;
  const number = home.todayNumber;
  const date = (value: LocalDate) => shortDate(value, language, home.today);

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="today-working-screen">
      <Reveal index={0}>
        <TodayCard number={number} today={home.today} money={money} onChanged={load} />
      </Reveal>
      {number.kind === 'ready' ? (
        <Reveal index={1}>
          <Card mode="contained">
            <Card.Content style={styles.card}>
              <Text variant="titleMedium" accessibilityRole="header">
                {t('today.working.title')}
              </Text>
              <OnHandRows number={number} money={money} date={date} onOpen={(from) => openFilteredList(router, { from, to: home.today })} />
              <Divider />
              <Row
                icon="lock-outline"
                label={t('today.working.reserved')}
                value={`− ${money(number.reservedMinor)}`}
                testID="today-working-reserved"
              />
              {number.reserved.length === 0 ? (
                <Text variant="bodySmall" style={[styles.indent, { color: theme.colors.onSurfaceVariant }]}>
                  {t('today.working.nothingReserved')}
                </Text>
              ) : (
                number.reserved.map((line) => (
                  <TouchableRipple
                    key={line.kind === 'pot' ? `pot-${line.potId}` : `bill-${line.billId}-${line.dueDate}`}
                    accessibilityRole="button"
                    onPress={() =>
                      line.kind === 'pot' ? router.navigate('/plan') : router.push({ pathname: '/bills/edit', params: { id: line.billId } })
                    }>
                    <View style={[styles.row, styles.indent]}>
                      <Text variant="bodyMedium" style={styles.flex} numberOfLines={2}>
                        {line.kind === 'pot'
                          ? t(line.basis === 'unspent' ? 'today.working.potUnspent' : 'today.working.potBills', { name: line.name })
                          : t('today.working.bill', { name: line.name, date: date(line.dueDate) })}
                      </Text>
                      <Text variant="bodyMedium" style={styles.amount}>
                        {money(line.amountMinor)}
                      </Text>
                    </View>
                  </TouchableRipple>
                ))
              )}
              <Divider />
              <Row
                icon="calendar-arrow-right"
                label={t(`today.working.days.${number.incomeSource}`, { date: date(number.nextIncomeDate) })}
                value={`÷ ${formatCount(number.days, language)}`}
                testID="today-working-days"
              />
              <View style={styles.indent}>
                <NextIncomeButton today={home.today} current={number.nextIncomeDate} testID="today-working-income" onChanged={load} />
                {handSetIncomeDate !== null ? (
                  <Button compact testID="today-working-estimate" onPress={() => settings.setNextIncomeDate(null).then(load, () => undefined)}>
                    {t('today.working.useEstimate')}
                  </Button>
                ) : null}
              </View>
              <Row icon="equal" label={t('today.working.allowance')} value={money(number.allowanceMinor)} testID="today-working-allowance" />
              <Text variant="bodySmall" style={[styles.indent, { color: theme.colors.onSurfaceVariant }]}>
                {t('today.working.rounded', { amount: money(scaleStep(ROUND_TO_MINOR, moneyFormat.currency)) })}
              </Text>
              <Row
                icon="cart-outline"
                label={t('today.working.spentToday')}
                value={`− ${money(number.spentTodayMinor)}`}
                testID="today-working-spent"
                onPress={() => openFilteredList(router, { type: 'expense', from: home.today, to: home.today })}
              />
              <Text variant="bodySmall" style={[styles.indent, { color: theme.colors.onSurfaceVariant }]}>
                {t('today.working.spentRule')}
              </Text>
              <Divider />
              <Row icon="weather-sunset-up" label={t('today.working.result')} value={money(number.todayMinor)} strong testID="today-working-result" />
              {number.pace !== null ? (
                <Text variant="bodyMedium" testID="today-working-pace">
                  {number.pace.lowDays === number.pace.highDays
                    ? t('today.working.paceOne', { n: formatCount(number.pace.lowDays, language) })
                    : t('today.working.pace', { low: formatCount(number.pace.lowDays, language), high: formatCount(number.pace.highDays, language) })}
                </Text>
              ) : null}
            </Card.Content>
          </Card>
        </Reveal>
      ) : null}
      <Reveal index={2}>
        <Text variant="bodySmall" style={[styles.note, { color: theme.colors.onSurfaceVariant }]}>
          {t('today.working.note')}
        </Text>
      </Reveal>
    </ScrollView>
  );
}

function OnHandRows({
  number,
  money,
  date,
  onOpen,
}: {
  number: Extract<TodayNumber, { kind: 'ready' }>;
  money: (minor: number) => string;
  date: (value: LocalDate) => string;
  onOpen: (from: LocalDate) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { onHand } = number;
  const terms = onHand.terms;
  const startLabel =
    onHand.kind === 'counted'
      ? t('today.working.counted', { date: date(onHand.anchor.asOfDate) })
      : t('today.working.opening', { date: date(onHand.since) });
  const start = onHand.kind === 'counted' ? onHand.anchor.totalMinor : onHand.openingMinor;
  const from = onHand.kind === 'counted' ? onHand.anchor.asOfDate : onHand.since;
  const extras = [
    { key: 'borrowed', value: terms.borrowedMinor + terms.repaidToMeMinor + terms.shopCreditMinor },
    { key: 'lent', value: terms.lentMinor + terms.repaidByMeMinor },
  ] as const;
  return (
    <>
      <Row icon="wallet-outline" label={startLabel} value={money(start)} testID="today-working-start" />
      <Row icon="arrow-down" label={t('today.working.income')} value={money(terms.incomeMinor)} onPress={() => onOpen(from)} />
      <Row icon="arrow-up" label={t('today.working.expenses')} value={money(terms.expenseMinor)} onPress={() => onOpen(from)} />
      {extras.map((extra) =>
        extra.value > 0 ? (
          <Row key={extra.key} icon="account-cash-outline" label={t(`today.working.${extra.key}`)} value={money(extra.value)} />
        ) : null,
      )}
      <Row icon="equal" label={t('today.working.onHand')} value={money(onHand.amountMinor)} strong testID="today-working-onhand" />
      {onHand.kind === 'opening_balance' ? (
        <Text variant="bodySmall" style={[styles.indent, { color: theme.colors.onSurfaceVariant }]}>
          {t('today.working.openingNote')}
        </Text>
      ) : null}
      {number.spentTodayMinor > 0 ? (
        <Row icon="plus" label={t('today.working.addBack')} value={`+ ${money(number.spentTodayMinor)}`} />
      ) : null}
    </>
  );
}

function Row({
  icon,
  label,
  value,
  strong = false,
  testID,
  onPress,
}: {
  icon: string;
  label: string;
  value: string;
  strong?: boolean;
  testID?: string;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const content = (
    <View style={styles.row} accessible accessibilityLabel={`${label}, ${value}`} testID={testID}>
      <Icon source={icon} size={18} color={theme.colors.onSurfaceVariant} />
      <Text variant={strong ? 'titleSmall' : 'bodyMedium'} style={styles.flex}>
        {label}
      </Text>
      <Text variant={strong ? 'titleSmall' : 'bodyMedium'} style={styles.amount}>
        {value}
      </Text>
      {onPress !== undefined ? <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} /> : null}
    </View>
  );
  if (onPress === undefined) return content;
  return (
    <TouchableRipple accessibilityRole="button" onPress={onPress}>
      {content}
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  card: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 32,
  },
  indent: {
    marginLeft: 28,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  amount: {
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  flex: {
    flex: 1,
  },
  note: {
    textAlign: 'center',
  },
});
