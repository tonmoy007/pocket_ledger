import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, IconButton, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';

import type { LocalDate } from '@/domain/date/local-date';
import { MIN_HISTORY_DAYS, type TodayNumber } from '@/domain/habit/today-number';
import { shortDate } from '@/features/bills/bill-text';
import { FadeSwap } from '@/features/dashboard/motion';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';

import { NextIncomeButton } from './next-income-picker';

/**
 * Aaj Koto? on Home (SRS §23.5.1): one number for today, always called an estimate and never a
 * balance. Calm colours only: a low or zero result is never shown in red (SRS §23.2 rule 4).
 */
export function TodayCard({
  number,
  today,
  money,
  onChanged,
}: {
  number: TodayNumber;
  today: LocalDate;
  money: (minor: number) => string;
  onChanged: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const date = (value: LocalDate) => shortDate(value, language, today);
  const open = () => router.push('/today');
  const fg = theme.colors.onSecondaryContainer;
  const muted = { color: fg, opacity: 0.8 };

  let body;
  if (number.kind === 'ready') {
    const top = number.reserved[0];
    if (number.nothingSpare) {
      body = (
        <>
          <Text variant="titleMedium" style={{ color: fg }} testID="today-covered">
            {t('today.covered', { date: date(number.nextIncomeDate) })}
          </Text>
          <View style={styles.actions}>
            <Button compact mode="contained-tonal" icon="chart-donut" testID="today-review-pots" onPress={() => router.navigate('/plan')}>
              {t('today.reviewPots')}
            </Button>
          </View>
        </>
      );
    } else {
      const left = number.todayMinor > 0;
      const value = money(left ? number.todayMinor : number.allowanceMinor);
      body = (
        <>
          <Text variant="labelLarge" style={muted}>
            {t(left ? 'today.upTo' : 'today.usedUp')}
          </Text>
          <FadeSwap swapKey={value}>
            <Text
              variant="displaySmall"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.value, { color: fg }]}
              accessibilityLabel={`${t(left ? 'today.upTo' : 'today.usedUp')} ${value}. ${t('today.estimate')}`}
              testID="today-value">
              {value}
            </Text>
          </FadeSwap>
          <Text variant="bodySmall" style={muted} testID="today-until">
            {t('today.until', { date: date(number.nextIncomeDate), n: formatCount(number.days, language) })}
          </Text>
          {top !== undefined ? (
            <Text variant="bodySmall" numberOfLines={1} style={muted} testID="today-reserved">
              {number.reserved.length > 1
                ? t('today.reservedMore', { name: top.name, amount: money(top.amountMinor), n: formatCount(number.reserved.length - 1, language) })
                : t('today.reservedOne', { name: top.name, amount: money(top.amountMinor) })}
            </Text>
          ) : null}
        </>
      );
    }
  } else if (number.kind === 'income_late') {
    body = (
      <>
        <Text variant="titleMedium" style={{ color: fg }} testID="today-late">
          {t('today.late', { date: date(number.expectedDate) })}
        </Text>
        <View style={styles.actions}>
          <NextIncomeButton today={today} current={null} mode="contained-tonal" testID="today-set-income" onChanged={onChanged} />
        </View>
      </>
    );
  } else {
    const needs: TranslationKey[] = number.needs.map((need) =>
      need === 'history' ? 'today.needs.history' : need === 'income_date' ? 'today.needs.income' : 'today.needs.count',
    );
    body = (
      <>
        <Text variant="titleMedium" style={{ color: fg }} testID="today-not-enough">
          {t('today.notEnough')}
        </Text>
        {needs.map((key) => (
          <View key={key} style={styles.need}>
            <Icon source="circle-small" size={18} color={fg} />
            <Text variant="bodySmall" style={[styles.flex, muted]}>
              {t(key, { n: formatCount(Math.max(1, MIN_HISTORY_DAYS - number.historyDays), language) })}
            </Text>
          </View>
        ))}
        <View style={styles.actions}>
          {number.needs.includes('money_on_hand') ? (
            <Button compact mode="contained-tonal" icon="wallet-outline" testID="today-start-count" onPress={() => router.push('/pocket-check')}>
              {t('today.startCount')}
            </Button>
          ) : null}
          {number.needs.includes('income_date') ? (
            <NextIncomeButton today={today} current={null} testID="today-set-income" onChanged={onChanged} />
          ) : null}
        </View>
      </>
    );
  }

  return (
    <Surface mode="flat" elevation={0} style={[styles.card, { backgroundColor: theme.colors.secondaryContainer }]} testID="today-card">
      <TouchableRipple borderless style={styles.ripple} accessibilityRole="button" accessibilityHint={t('today.openHint')} onPress={open}>
        <View style={styles.inner}>
          <View style={styles.header}>
            <Icon source="weather-sunset-up" size={18} color={fg} />
            <Text variant="labelLarge" style={[styles.flex, { color: fg }]} accessibilityRole="header">
              {t('today.title')}
            </Text>
            <View style={[styles.badge, { borderColor: fg }]}>
              <Text variant="labelSmall" style={{ color: fg }}>
                {t('today.estimate')}
              </Text>
            </View>
            <IconButton
              hitSlop={8}
              icon="chart-donut"
              size={18}
              iconColor={fg}
              style={styles.plan}
              accessibilityLabel={t('plan.title')}
              testID="today-open-plan"
              onPress={() => router.navigate('/plan')}
            />
          </View>
          {body}
        </View>
      </TouchableRipple>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    overflow: 'hidden',
  },
  ripple: {
    borderRadius: 24,
  },
  inner: {
    padding: 16,
    gap: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  badge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  plan: {
    margin: -6,
  },
  value: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  need: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  flex: {
    flex: 1,
  },
});
