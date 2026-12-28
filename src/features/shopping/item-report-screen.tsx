import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import type { ItemReportPeriod } from '@/domain/shopping/item-report';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useShoppingService } from '@/services/use-services';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';

import { ItemPicture } from './item-picture';
import { PriceSection } from './price-section';
import { PurchaseRows } from './purchase-rows';
import { ReportPeriodButtons } from './report-period';
import { boughtText, coverageText, reasonText } from './shopping-text';

/** What one item costs and where it is cheapest, then what was spent on it and how often it is bought (D-232 to D-235, D-301 to D-303). */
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
  const { item, image, prices, shopNotes, report, rhythm, purchases, today } = state.value;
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
      {prices !== null ? <PriceSection itemId={item.id} name={itemDisplayName(item, language)} prices={prices} notes={shopNotes} today={today} /> : null}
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
                <Text variant="headlineSmall" style={styles.tabular} testID="shopping-report-spent">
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  section: { gap: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
});
