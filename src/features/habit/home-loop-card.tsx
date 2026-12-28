import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import type { LocalDate } from '@/domain/date/local-date';
import { shortDate } from '@/features/bills/bill-text';
import { LoopCard } from '@/features/loop/loop-card';
import { useTranslation } from '@/localization/i18n';
import type { HabitHome } from '@/services/habit-service';
import type { AppTheme } from '@/theme/theme';

const ENTER = FadeIn.duration(240).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(160).reduceMotion(ReduceMotion.System);

/**
 * The one loop card under the quick actions (SRS §23.6): Beton Din 60, then Pocket Check. A bill
 * card, when one is due, takes this place instead. "Not now" hides it for the day and changes no
 * ledger data (AGENTS.md invariant 11).
 */
export function HomeLoopCard({
  home,
  money,
  onDismiss,
  onChanged,
}: {
  home: HabitHome;
  money: (minor: number) => string;
  onDismiss: (key: string) => void;
  /** An H2 or H3 card was answered: Home loads the next one. */
  onChanged: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const { card, planLink, today } = home;
  const date = (value: LocalDate) => shortDate(value, language, today);

  if (card === null) {
    if (planLink === null) return null;
    return (
      <MotionView entering={ENTER} exiting={EXIT}>
        <TouchableRipple
          borderless
          style={[styles.link, { backgroundColor: theme.colors.surfaceVariant }]}
          accessibilityRole="button"
          testID="home-plan-link"
          onPress={() => router.push({ pathname: '/plan/split', params: { incomeId: planLink.incomeId } })}>
          <View style={styles.row}>
            <Icon source="chart-donut" size={18} color={theme.colors.onSurfaceVariant} />
            <Text variant="labelLarge" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
              {t('split.link', { amount: money(planLink.amountMinor) })}
            </Text>
            <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} />
          </View>
        </TouchableRipple>
      </MotionView>
    );
  }

  if (card.kind === 'extra') return <LoopCard card={card.card} today={today} money={money} onDone={onChanged} />;

  const split = card.kind === 'split';
  const key = split ? (card.stale ? `split-stale:${card.incomeId}:${card.amountMinor}` : `split:${card.incomeId}`) : `pocket_check:${today}`;
  const title = split
    ? card.stale
      ? t('split.card.staleTitle')
      : t('split.card.title', { amount: money(card.amountMinor) })
    : t('pocket.card.title');
  const body = split
    ? card.stale
      ? t('split.card.staleBody', { amount: money(card.amountMinor), date: date(card.date) })
      : t('split.card.body')
    : card.lastCheckDate === null
      ? t('pocket.card.first')
      : t('pocket.card.body', { date: date(card.lastCheckDate) });

  const splitColors = split
    ? { backgroundColor: theme.colors.incomeContainer, ink: theme.colors.onIncomeContainer }
    : { backgroundColor: theme.colors.tertiaryContainer, ink: theme.colors.onTertiaryContainer };
  return (
    <MotionView key={key} entering={ENTER} exiting={EXIT}>
      <Card mode="contained" style={{ backgroundColor: splitColors.backgroundColor }} testID={split ? 'home-split-card' : 'home-pocket-card'}>
        <Card.Content style={styles.content}>
          <View style={styles.row}>
            <Icon source={split ? 'chart-donut' : 'wallet-outline'} size={20} color={splitColors.ink} />
            <Text variant="titleSmall" style={[styles.flex, { color: splitColors.ink }]}>
              {title}
            </Text>
          </View>
          <Text variant="bodySmall" style={{ color: splitColors.ink }}>
            {body}
          </Text>
          <View style={styles.actions}>
            <Button compact labelStyle={styles.actionLabel} testID={split ? 'home-split-later' : 'home-pocket-skip'} textColor={splitColors.ink} onPress={() => onDismiss(key)}>
              {t(split ? 'common.notNow' : 'pocket.card.skip')}
            </Button>
            <Button
              compact
              labelStyle={styles.actionLabel}
              mode="contained"
              icon={split ? 'chart-donut' : 'calculator-variant-outline'}
              testID={split ? 'home-split-open' : 'home-pocket-open'}
              onPress={() =>
                split ? router.push({ pathname: '/plan/split', params: { incomeId: card.incomeId } }) : router.push('/pocket-check')
              }>
              {t(split ? 'split.card.action' : 'pocket.card.action')}
            </Button>
          </View>
        </Card.Content>
      </Card>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 4,
    paddingVertical: 10,
  },
  actionLabel: {
    marginVertical: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  link: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
