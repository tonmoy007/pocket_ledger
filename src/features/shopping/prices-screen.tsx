import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { shortDate } from '@/features/bills/bill-text';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { PricedItem } from '@/services/shop-service';
import { useShopService } from '@/services/use-services';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { ItemPicture } from './item-picture';
import { fromUsualText } from './shopping-text';
import { useItemImages } from './use-item-images';

const VIEWS = ['all', 'up', 'down'] as const;

/** What every item cost last, and what went up or down against its usual price (D-312). */
export function PricesScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useShopService();
  const images = useItemImages();
  const [shown, setShown] = useState<(typeof VIEWS)[number]>('all');
  const load = useCallback(() => service.prices(), [service]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);

  if (state.status === 'loading') return <StateView loading skeleton="list" title={t('shopping.prices.title')} />;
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
  const { today, few } = state.value;
  if (state.value.all.length === 0) return <StateView icon="chart-line" title={t('shopping.prices.empty')} body={t('shopping.prices.empty.body')} testID="shopping-prices-empty" />;
  const muted = { color: theme.colors.onSurfaceVariant };
  const rows = state.value[shown];

  const row = ({ item, prices, move }: PricedItem) => (
    <TouchableRipple
      rippleColor={SUBTLE_RIPPLE}
      accessibilityRole="button"
      accessibilityHint={t('shopping.report.open')}
      style={[styles.touch, { borderColor: theme.colors.outlineVariant }]}
      testID={`shopping-price-item-${item.id}`}
      onPress={() => router.push({ pathname: '/shopping/report/[id]', params: { id: item.id } })}>
      <View style={styles.row}>
        <ItemPicture item={item} image={images.get(item.id)} />
        <View style={styles.flex}>
          <Text variant="bodyLarge">{itemDisplayName(item, language)}</Text>
          <Text variant="bodySmall" style={[styles.tabular, muted]}>
            {prices.cheapest?.kind === 'cheapest' ? t('shopping.prices.cheapest', { shop: prices.cheapest.merchant }) : t('shopping.prices.last', { date: shortDate(prices.last.date, language, today) })}
          </Text>
        </View>
        <View style={styles.figures}>
          <Text variant="titleMedium" style={styles.tabular}>
            {formatAmount(prices.last.priceMinor, moneyFormat)}
            <Text variant="bodySmall" style={muted}>{` ${t(`shopping.report.per.${prices.unit}`)}`}</Text>
          </Text>
          {move === 'up' || move === 'down' ? (
            <View style={styles.move}>
              <Icon source={move === 'up' ? 'arrow-up' : 'arrow-down'} size={14} color={theme.colors.onSurface} />
              <Text variant="bodySmall" style={styles.tabular}>
                {fromUsualText(prices, t, moneyFormat)}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </TouchableRipple>
  );

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="shopping-prices-screen">
      <FlashList
        data={rows}
        extraData={[state.value, images]}
        keyExtractor={(entry) => entry.item.id}
        contentContainerStyle={styles.content}
        renderItem={({ item }) => row(item)}
        ListHeaderComponent={
          <View style={styles.chips}>
            {VIEWS.map((view) => (
              <SelectChip key={view} mode="outlined" selected={shown === view} testID={`shopping-prices-${view}`} onPress={() => setShown(view)}>
                {view === 'all' ? t('shopping.prices.all') : `${t(`shopping.prices.${view}`)} (${formatCount(state.value[view].length, language)})`}
              </SelectChip>
            ))}
          </View>
        }
        ListEmptyComponent={
          shown === 'all' ? null : (
            <Text variant="bodyMedium" style={muted} testID="shopping-prices-none">
              {t(`shopping.prices.none.${shown}`)}
            </Text>
          )
        }
        ListFooterComponent={
          few > 0 && shown === 'all' ? (
            <Text variant="bodySmall" style={[styles.footer, muted]}>
              {t(few === 1 ? 'shopping.prices.few.one' : 'shopping.prices.few', { n: formatCount(few, language) })}
            </Text>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  touch: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 },
  figures: { alignItems: 'flex-end' },
  move: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  footer: { marginTop: 16 },
  tabular: { fontVariant: ['tabular-nums'] },
});
