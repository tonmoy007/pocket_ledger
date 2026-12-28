import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MoneyText } from '@/components/money-text';
import { MotionView } from '@/components/motion-view';
import { daysBetween } from '@/domain/date/local-date';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BillsOverview, DueBill } from '@/services/recurring-service';
import { useRecurringService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import type { AppTheme } from '@/theme/theme';

import { dayMonth, shortDate } from './bill-text';
import { DueBillCard } from './due-bill-card';
import type { BillActions } from './use-bill-actions';

/** Bills due within this many days are listed under Upcoming on Home. */
const UPCOMING_DAYS = 14;
const UPCOMING_ROWS = 3;
const LAYOUT = LinearTransition.duration(220).reduceMotion(ReduceMotion.System);

/**
 * Home's bill section (SRS §23.5.15, §23.6): at most one bill card (the most urgent due date in
 * its reminder window), then a short Upcoming list and a link to suggestions found in the history.
 * Shows nothing until the user has a bill or a suggestion, so a new ledger stays calm.
 */
export function HomeBills({
  money,
  actions,
  version,
  onPaidDifferent,
  onCardChange,
  showCard = true,
}: {
  money: (minor: number) => string;
  /** Tells Home whether a bill card is showing: it then takes the one loop-card place (SRS §23.6). */
  onCardChange?: (showing: boolean) => void;
  actions: BillActions;
  /** Bumped after a bill action so the section reloads. */
  version: number;
  onPaidDifferent: (due: DueBill) => void;
  /** False when Home's one contextual slot is taken by a higher-priority action (UX-021). */
  showCard?: boolean;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const service = useRecurringService();
  const handSet = useSettingsStore((state) => state.nextIncomeDate);
  const [overview, setOverview] = useState<BillsOverview | null>(null);
  const request = useRef(0);

  const load = useCallback(() => {
    const token = ++request.current;
    // Bills never stop Home: if they cannot be read, the section is simply left out.
    service.overview(handSet).then(
      (value) => {
        if (token === request.current) setOverview(value);
      },
      () => {
        if (token === request.current) setOverview(null);
      },
    );
  }, [service, handSet]);

  useFocusEffect(load);
  useEffect(() => {
    if (version > 0) load();
  }, [version, load]);

  const showing = overview !== null && overview.due.some((due) => due.showCard);
  useEffect(() => {
    onCardChange?.(showing);
  }, [showing, onCardChange]);

  if (overview === null) return null;
  const cards = overview.due.filter((due) => due.showCard);
  const card = cards[0];
  const cardBillId = card?.bill.id;
  const upcoming = overview.tracked
    .filter((item) => item.bill.id !== cardBillId && daysBetween(overview.today, item.nextDueDate) <= UPCOMING_DAYS)
    .slice(0, UPCOMING_ROWS);
  const found = overview.candidates.length;
  // Up next: the next bills, and the next income when the app can tell when it comes (an estimate).
  const rows = upcoming.map((item) => ({
    key: item.bill.id,
    date: item.nextDueDate,
    day: dayMonth(item.nextDueDate, language),
    when: shortDate(item.nextDueDate, language, overview.today),
    title: item.bill.name,
    sub: null as string | null,
    amount: money(item.usual.amountMinor),
    income: item.bill.type === 'income',
  }));
  const income = overview.income;
  if (income.kind === 'regular' && daysBetween(overview.today, income.nextDate) <= UPCOMING_DAYS && daysBetween(overview.today, income.nextDate) >= 0) {
    rows.push({
      key: 'income',
      date: income.nextDate,
      day: dayMonth(income.nextDate, language),
      when: shortDate(income.nextDate, language, overview.today),
      title: t('bills.home.income'),
      sub: t('bills.home.income.sub'),
      amount: money(income.usualAmountMinor),
      income: true,
    });
    rows.sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0));
  }
  if (card === undefined && overview.tracked.length === 0 && found === 0) return null;

  return (
    <MotionView layout={LAYOUT} style={styles.section} testID="home-bills">
      {card !== undefined && showCard ? (
        <DueBillCard
          key={card.occurrenceId}
          due={card}
          today={overview.today}
          money={money}
          busy={actions.busyId === card.occurrenceId}
          onPaid={(due) => void actions.paid(due)}
          onPaidDifferent={onPaidDifferent}
          onSkip={(due) => void actions.skip(due)}
          onLink={(due) => void actions.link(due)}
          onOpen={() => router.push('/bills')}
        />
      ) : null}

      <Card mode="outlined" testID="home-bills-upcoming">
        <Card.Content style={styles.content}>
          <View style={styles.header}>
            <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
              {t('bills.home.title')}
            </Text>
            <Button compact icon="chevron-right" style={styles.all} contentStyle={styles.reverse} testID="home-bills-all" onPress={() => router.push('/bills')}>
              {cards.length > 1 ? t('bills.card.more', { n: formatCount(cards.length - 1, language) }) : t('bills.home.seeAll')}
            </Button>
          </View>
          {rows.length === 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('bills.home.none')}
            </Text>
          ) : (
            rows.map((row, index) => (
              <MotionView
                key={row.key}
                entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)}
                style={[styles.timeline, index > 0 ? { borderTopColor: theme.colors.outlineVariant, borderTopWidth: StyleSheet.hairlineWidth } : null]}
                accessible
                accessibilityLabel={`${row.title}, ${row.when}, ${row.amount}`}>
                <Text variant="bodySmall" numberOfLines={1} style={[styles.when, language === 'bn' ? styles.whenBangla : null, { color: theme.colors.onSurfaceVariant }]}>
                  {row.day}
                </Text>
                <View style={[styles.dot, { backgroundColor: row.income ? theme.colors.income : theme.colors.expense }]} />
                <View style={styles.flex}>
                  <Text variant="bodyMedium" numberOfLines={1}>
                    {row.title}
                  </Text>
                  {row.sub !== null ? (
                    <Text variant="bodySmall" numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>
                      {row.sub}
                    </Text>
                  ) : null}
                </View>
                <MoneyText variant="bodyMedium" value={row.amount} style={[styles.amount, { color: row.income ? theme.colors.income : theme.colors.expense }]} />
              </MotionView>
            ))
          )}
          {found > 0 ? (
            <TouchableRipple
              borderless
              style={[styles.found, { backgroundColor: theme.colors.secondaryContainer }]}
              accessibilityRole="button"
              testID="home-bills-found"
              onPress={() => router.push('/bills')}>
              <View style={styles.row}>
                <Icon source="lightbulb-on-outline" size={18} color={theme.colors.onSecondaryContainer} />
                <Text variant="labelLarge" style={[styles.flex, { color: theme.colors.onSecondaryContainer }]}>
                  {found === 1 ? t('bills.home.foundOne') : t('bills.home.found', { n: formatCount(found, language) })}
                </Text>
                <Text variant="labelLarge" style={{ color: theme.colors.onSecondaryContainer }}>
                  {t('bills.home.review')}
                </Text>
              </View>
            </TouchableRipple>
          ) : null}
        </Card.Content>
      </Card>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 12,
  },
  content: {
    paddingTop: 6,
    paddingBottom: 8,
  },
  // The chevron ends where the amounts end.
  all: {
    marginRight: -8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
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
  amount: {
    textAlign: 'right',
    fontWeight: '600',
  },
  timeline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 40,
    paddingVertical: 4,
  },
  when: {
    width: 48,
    fontVariant: ['tabular-nums'],
  },
  // Month names are written out in Bangla.
  whenBangla: {
    width: 72,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  found: {
    marginTop: 6,
    marginBottom: 4,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
