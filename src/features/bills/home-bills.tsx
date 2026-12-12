import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { daysBetween } from '@/domain/date/local-date';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BillsOverview, DueBill } from '@/services/recurring-service';
import { useRecurringService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { shortDate } from './bill-text';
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
}: {
  money: (minor: number) => string;
  /** Tells Home whether a bill card is showing: it then takes the one loop-card place (SRS §23.6). */
  onCardChange?: (showing: boolean) => void;
  actions: BillActions;
  /** Bumped after a bill action so the section reloads. */
  version: number;
  onPaidDifferent: (due: DueBill) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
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
  if (card === undefined && overview.tracked.length === 0 && found === 0) return null;

  return (
    <MotionView layout={LAYOUT} style={styles.section} testID="home-bills">
      {card !== undefined ? (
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

      <Card mode="contained" testID="home-bills-upcoming">
        <Card.Content style={styles.content}>
          <View style={styles.header}>
            <Text variant="titleSmall" accessibilityRole="header" style={styles.flex}>
              {t('bills.home.title')}
            </Text>
            <Button compact icon="chevron-right" contentStyle={styles.reverse} testID="home-bills-all" onPress={() => router.push('/bills')}>
              {cards.length > 1 ? t('bills.card.more', { n: formatCount(cards.length - 1, language) }) : t('bills.home.seeAll')}
            </Button>
          </View>
          {upcoming.length === 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('bills.home.none')}
            </Text>
          ) : (
            upcoming.map((item) => (
              <MotionView key={item.bill.id} entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.row}>
                <Icon source="calendar-blank-outline" size={18} color={theme.colors.onSurfaceVariant} />
                <Text variant="bodyMedium" numberOfLines={1} style={styles.flex}>
                  {item.bill.name}
                </Text>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {shortDate(item.nextDueDate, language, overview.today)}
                </Text>
                <Text variant="bodyMedium" style={styles.amount}>
                  {money(item.usual.amountMinor)}
                </Text>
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
    gap: 10,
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
    minWidth: 72,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  found: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
