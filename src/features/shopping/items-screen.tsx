import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import type { ItemReportPeriod } from '@/domain/shopping/item-report';
import { shortDate } from '@/features/bills/bill-text';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemView } from '@/services/shopping-service';
import { useReceiptMatchService, useShoppingService } from '@/services/use-services';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { ItemPicture } from './item-picture';
import { ReportPeriodButtons } from './report-period';
import { useMergeItems } from './use-merge-items';

/** Every item once, most expensive first (D-235), with at most one "Are these the same item?" on top (D-217). */
export function ItemsScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useShoppingService();
  const match = useReceiptMatchService();
  const merge = useMergeItems();
  const [period, setPeriod] = useState<ItemReportPeriod>('months3');
  const load = useCallback(async () => {
    const [view, images] = [await service.items(period), await service.images()];
    return { view, images, toMatch: await match.countOpen() };
  }, [service, match, period]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);

  if (state.status === 'loading') return <StateView loading skeleton="list" title={t('shopping.items.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('shopping.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { view, images, toMatch } = state.value;
  const { question, today, groceries } = view;
  const nameOf = (item: ItemView) => itemDisplayName(item, language);

  if (view.items.length === 0) {
    return (
      <StateView
        icon="basket-outline"
        title={t('shopping.items.empty.title')}
        body={toMatch > 0 ? t(toMatch === 1 ? 'shopping.match.banner.one' : 'shopping.match.banner', { n: formatCount(toMatch, language) }) : t('shopping.items.empty.body')}
        testID="shopping-items-empty"
        action={
          toMatch > 0 ? (
            <Button mode="contained" testID="shopping-match-open" onPress={() => router.push('/shopping/match')}>
              {t('shopping.match.open')}
            </Button>
          ) : (
            <Button mode="contained" onPress={() => router.dismissTo('/shopping')}>
              {t('shopping.items.empty.action')}
            </Button>
          )
        }
      />
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="shopping-items-screen">
      <FlashList
        data={view.items}
        extraData={state.value}
        keyExtractor={(entry) => entry.item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            {question === null && toMatch > 0 ? (
            <Surface mode="flat" elevation={0} style={[styles.question, { backgroundColor: theme.colors.secondaryContainer }]} testID="shopping-match-banner">
              <Text variant="titleMedium" style={{ color: theme.colors.onSecondaryContainer }}>
                {t(toMatch === 1 ? 'shopping.match.banner.one' : 'shopping.match.banner', { n: formatCount(toMatch, language) })}
              </Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSecondaryContainer }}>
                {t('shopping.match.banner.body')}
              </Text>
              <View style={styles.actions}>
                <Button compact mode="contained" testID="shopping-match-open" onPress={() => router.push('/shopping/match')}>
                  {t('shopping.match.open')}
                </Button>
              </View>
            </Surface>
          ) : question === null ? null : (
            <Surface mode="flat" elevation={0} style={[styles.question, { backgroundColor: theme.colors.secondaryContainer }]} testID="shopping-same-question">
              <Text variant="titleMedium" style={{ color: theme.colors.onSecondaryContainer }}>
                {t('shopping.same.title')}
              </Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSecondaryContainer }}>
                {t('shopping.same.body', { a: nameOf(question.keep), b: nameOf(question.other) })}
              </Text>
              <View style={styles.actions}>
                <Button
                  compact
                  testID="shopping-same-no"
                  onPress={() => {
                    service.keepApart(question.keep.id, question.other.id).then(reload, () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' }));
                  }}>
                  {t('shopping.same.no')}
                </Button>
                <Button compact mode="contained" testID="shopping-same-yes" onPress={() => merge(question.keep, question.other)}>
                  {t('shopping.same.yes', { name: nameOf(question.keep) })}
                </Button>
              </View>
            </Surface>
          )}
            <Button icon="chart-line" style={styles.prices} testID="shopping-prices-open" onPress={() => router.push('/shopping/prices')}>
              {t('shopping.prices.open')}
            </Button>
            <ReportPeriodButtons value={period} onChange={setPeriod} />
            {groceries.totalMinor > 0 ? (
              <View testID="shopping-items-groceries">
                <Text variant="titleMedium" style={styles.tabular}>
                  {t('shopping.items.groceries', { spent: formatAmount(groceries.explainedMinor, moneyFormat), total: formatAmount(groceries.totalMinor, moneyFormat) })}
                </Text>
                {groceries.explainedMinor < groceries.totalMinor ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {t('shopping.items.groceries.rest')}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item: entry }) => (
          <View style={[styles.row, { borderColor: theme.colors.outlineVariant }]}>
            <TouchableRipple
              rippleColor={SUBTLE_RIPPLE}
              style={styles.flex}
              accessibilityRole="button"
              testID={`shopping-item-${entry.item.id}`}
              onPress={() => router.push({ pathname: '/shopping/item/[id]', params: { id: entry.item.id } })}>
              <View style={styles.item}>
                <ItemPicture item={entry.item} image={images.get(entry.item.id)} />
                <View style={styles.flex}>
                  <Text variant="bodyLarge">{nameOf(entry.item)}</Text>
                  <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                    {entry.lastOn === null
                      ? t('shopping.items.never')
                      : entry.spentMinor !== null && entry.pricedTimes < entry.times
                        ? t('shopping.report.priced', { n: formatCount(entry.pricedTimes, language), total: formatCount(entry.times, language) })
                      : t(entry.times === 0 ? 'shopping.items.earlier' : entry.times === 1 ? 'shopping.items.bought.one' : 'shopping.items.bought', {
                          n: formatCount(entry.times, language),
                          date: shortDate(entry.lastOn, language, today),
                        })}
                  </Text>
                </View>
              </View>
            </TouchableRipple>
            {entry.spentMinor !== null ? (
              <TouchableRipple
                rippleColor={SUBTLE_RIPPLE}
                accessibilityRole="button"
                accessibilityHint={t('shopping.report.open')}
                testID={`shopping-item-spent-${entry.item.id}`}
                onPress={() => router.push({ pathname: '/shopping/report/[id]', params: { id: entry.item.id, period } })}>
                <View style={styles.spent}>
                  <Text variant="bodyLarge" style={styles.tabular}>
                    {formatAmount(entry.spentMinor, moneyFormat)}
                  </Text>
                  <Icon source="chart-line" size={18} color={theme.colors.primary} />
                </View>
              </TouchableRipple>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16 },
  question: { borderRadius: 16, padding: 16, gap: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  prices: { alignSelf: 'flex-start' },
  header: { gap: 12, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 8 },
  spent: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 62, paddingLeft: 8 },
  tabular: { fontVariant: ['tabular-nums'] },
});
