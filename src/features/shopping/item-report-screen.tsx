import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import type { LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import type { ItemReport, ItemReportPeriod } from '@/domain/shopping/item-report';
import { shortDate } from '@/features/bills/bill-text';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useShoppingService } from '@/services/use-services';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';

import { ItemPicture } from './item-picture';
import { PriceLine } from './price-line';
import { PurchaseRows } from './purchase-rows';
import { ReportPeriodButtons } from './report-period';
import { boughtText, coverageText, reasonText } from './shopping-text';

/** What one item cost, how often it is bought and whether its price is rising (D-232 to D-235). */
export function ItemReportScreen() {
  const params = useLocalSearchParams<{ id: string; period?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const [period, setPeriod] = useState<ItemReportPeriod>(params.period === 'year' ? 'year' : 'months3');
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const service = useShoppingService();
  const load = useCallback(() => service.report(id, period), [service, id, period]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);

  if (state.status === 'loading') return <StateView loading title={t('shopping.report.title')} />;
  if (state.status === 'error') return <StateView tone="error" icon="alert-circle-outline" title={t('shopping.item.gone')} />;
  const { item, image, report, rhythm, purchases, today } = state.value;
  const muted = { color: theme.colors.onSurfaceVariant };
  const measured = report.measuredTimes < report.times && report.amounts.length > 0;

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="shopping-report-screen">
      <View style={styles.header}>
        <ItemPicture item={item} image={image} />
        <Text variant="titleLarge" accessibilityRole="header" style={styles.flex}>
          {itemDisplayName(item, language)}
        </Text>
      </View>
      <ReportPeriodButtons value={period} onChange={setPeriod} />

      {report.times === 0 ? (
        <Text variant="bodyMedium" style={muted} testID="shopping-report-empty">
          {t('shopping.report.empty')}
        </Text>
      ) : (
        <>
          <View>
            {report.pricedTimes > 0 || report.spentMinor > 0 ? (
              <>
                <Text variant="labelLarge" style={muted}>
                  {t('shopping.report.spent')}
                </Text>
                <Text variant="displaySmall" style={styles.tabular} testID="shopping-report-spent">
                  {formatAmount(report.spentMinor, moneyFormat)}
                </Text>
              </>
            ) : null}
            <Text variant="bodyMedium" style={[styles.tabular, muted]} testID="shopping-report-coverage">
              {coverageText(report, t, language)}
            </Text>
          </View>

          <View style={styles.section}>
            <Text variant="titleMedium" style={styles.tabular} testID="shopping-report-bought">
              {boughtText(report, t, language)}
            </Text>
            {measured ? (
              <Text variant="bodyMedium" style={[styles.tabular, muted]}>
                {t('shopping.report.measured', { n: formatCount(report.measuredTimes, language), total: formatCount(report.times, language) })}
              </Text>
            ) : null}
            {rhythm !== null ? (
              <Text variant="bodyMedium" style={[styles.tabular, muted]}>
                {reasonText(rhythm, today, t, language)}
              </Text>
            ) : null}
          </View>

          {report.prices !== null ? <PriceSection key={period} prices={report.prices} today={today} /> : null}

          <View>
            <Text variant="titleMedium" accessibilityRole="header">
              {t('shopping.item.history')}
            </Text>
            <PurchaseRows purchases={purchases} today={today} />
          </View>
        </>
      )}
    </ScrollView>
  );
}

function PriceSection({ prices, today }: { prices: NonNullable<ItemReport['prices']>; today: LocalDate }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const [picked, setPicked] = useState<number | null>(null);
  const { days, unit, changeMinor, shops } = prices;
  const selected = picked !== null && picked < days.length ? picked : days.length - 1;
  const [shown, first, last] = [days[selected], days[0], days.at(-1)];
  if (shown === undefined || first === undefined || last === undefined) return null;
  const muted = { color: theme.colors.onSurfaceVariant };
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const per = t(`shopping.report.per.${unit}`);
  const amounts = days.map((day) => day.priceMinor);
  const change =
    changeMinor === null
      ? t('shopping.report.price.few')
      : t(changeMinor > 0 ? 'shopping.report.price.up' : changeMinor < 0 ? 'shopping.report.price.down' : 'shopping.report.price.same', {
          amount: money(Math.abs(changeMinor)),
          date: shortDate(first.date, language, today),
        });
  return (
    <>
      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('shopping.report.price', { per })}
        </Text>
        <Text variant="headlineSmall" style={styles.tabular} testID="shopping-report-price">
          {money(shown.priceMinor)}
          <Text variant="bodyMedium" style={muted}>
            {`  ${shortDate(shown.date, language, today)}`}
          </Text>
        </Text>
        <Text variant="bodyMedium" style={[styles.tabular, changeMinor === null ? muted : null]} testID="shopping-report-change">
          {change}
        </Text>
        {changeMinor !== null ? (
          <PriceLine
            days={days}
            selected={selected}
            onSelect={setPicked}
            highest={money(Math.max(...amounts))}
            lowest={money(Math.min(...amounts))}
            from={shortDate(first.date, language, today)}
            to={shortDate(last.date, language, today)}
            accessibilityLabel={`${t('shopping.report.price', { per })}: ${money(last.priceMinor)}. ${change}`}
          />
        ) : null}
        {prices.rough ? (
          <Text variant="bodySmall" style={muted}>
            {t('shopping.report.price.rough')}
          </Text>
        ) : null}
      </View>

      <View>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('shopping.report.shops', { per })}
        </Text>
        {shops.map((shop, index) => (
          <View key={index} style={[styles.shop, { borderColor: theme.colors.outlineVariant }]} testID={`shopping-report-shop-${index}`}>
            <View style={styles.flex}>
              <Text variant="bodyLarge" numberOfLines={1}>
                {shop.merchant ?? t('shopping.report.shop.unknown')}
              </Text>
              <Text variant="bodySmall" style={[styles.tabular, muted]}>
                {t(shop.times === 1 ? 'shopping.report.shop.times.one' : 'shopping.report.shop.times', { n: formatCount(shop.times, language) })}
              </Text>
            </View>
            <Text variant="bodyLarge" style={styles.tabular}>
              {money(shop.priceMinor)}
            </Text>
          </View>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  section: { gap: 4 },
  shop: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  tabular: { fontVariant: ['tabular-nums'] },
});
