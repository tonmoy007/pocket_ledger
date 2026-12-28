import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { MoneyText } from '@/components/money-text';
import { useTranslation } from '@/localization/i18n';
import type { BillsOverview } from '@/services/recurring-service';
import { useRecurringService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import type { AppTheme } from '@/theme/theme';

import { frequencyLabel, shortDate } from './bill-text';

const ROWS = 3;

/**
 * "Bills and repeating" on the Plan tab (D-247): the next three bills by date and the way to the
 * full list. With no bills it says what belongs here. Bills never stop Plan: if they cannot be
 * read, only the way to the full list is shown, and that screen says what went wrong.
 */
export function PlanBills({ money }: { money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const service = useRecurringService();
  const handSet = useSettingsStore((state) => state.nextIncomeDate);
  const [overview, setOverview] = useState<BillsOverview | null>(null);
  const request = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const token = ++request.current;
      service.overview(handSet).then(
        (value) => {
          if (token === request.current) setOverview(value);
        },
        () => {
          if (token === request.current) setOverview(null);
        },
      );
    }, [service, handSet]),
  );

  const rows = overview === null ? [] : overview.tracked.slice(0, ROWS);
  return (
    <View style={styles.section} testID="plan-bills">
      <View style={styles.row}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          {t('plan.bills.title')}
        </Text>
        <Button compact icon="chevron-right" contentStyle={styles.reverse} testID="plan-bills-all" onPress={() => router.push('/bills')}>
          {t('bills.home.seeAll')}
        </Button>
      </View>
      {overview !== null ? (
        <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }}>
          {rows.length === 0 ? (
            <Card.Content style={styles.empty}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('plan.bills.empty')}
              </Text>
              <Button mode="contained-tonal" icon="plus" style={styles.start} testID="plan-bills-add" onPress={() => router.push('/bills/edit')}>
                {t('bills.add')}
              </Button>
            </Card.Content>
          ) : (
            <View style={styles.list}>
              {rows.map((item) => {
                const when = shortDate(item.nextDueDate, language, overview.today);
                const often = frequencyLabel(item.bill.frequency, item.bill.intervalDays, t, language);
                const amount = money(item.usual.amountMinor);
                return (
                  <TouchableRipple
                    key={item.bill.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${t(`bills.type.${item.bill.type}`)}, ${item.bill.name}, ${when}, ${often}, ${amount}`}
                    testID={`plan-bill-${item.bill.id}`}
                    onPress={() => router.push({ pathname: '/bills/edit', params: { id: item.bill.id } })}>
                    <View style={[styles.row, styles.item]}>
                      <View style={styles.flex}>
                        <Text variant="bodyLarge" numberOfLines={1}>
                          {item.bill.name}
                        </Text>
                        <Text variant="bodySmall" numberOfLines={1} style={[styles.when, { color: theme.colors.onSurfaceVariant }]}>
                          {`${when} · ${often}`}
                        </Text>
                      </View>
                      <MoneyText variant="bodyLarge" value={amount} style={item.bill.type === 'income' ? { color: theme.colors.income } : undefined} />
                    </View>
                  </TouchableRipple>
                );
              })}
            </View>
          )}
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  reverse: { flexDirection: 'row-reverse' },
  flex: { flex: 1 },
  list: { paddingVertical: 4 },
  item: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 },
  when: { fontVariant: ['tabular-nums'] },
  empty: { gap: 12 },
  start: { alignSelf: 'flex-start' },
});
