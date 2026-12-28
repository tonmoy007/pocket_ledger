import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { useTranslation } from '@/localization/i18n';
import type { Shop } from '@/services/shop-service';

const MAX_SHOPS = 8;

/** Where the user is shopping, so the list can remind them about that shop (D-310). Never guessed. */
export function ShopChoice({ shops, chosen, onChoose }: { shops: readonly Shop[]; chosen: Shop | null; onChoose: (key: string | null) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const latest = shops.slice(0, MAX_SHOPS);
  const shown = chosen === null || latest.some((shop) => shop.key === chosen.key) ? latest : [...latest, chosen];
  return (
    <View testID="shopping-shop-choice">
      <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('shopping.shop.choose')}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
        <SelectChip mode="outlined" selected={chosen === null} testID="shopping-shop-any" onPress={() => onChoose(null)}>
          {t('shopping.shop.any')}
        </SelectChip>
        {shown.map((shop, index) => (
          <SelectChip key={shop.key} mode="outlined" selected={chosen?.key === shop.key} testID={`shopping-shop-${index}`} onPress={() => onChoose(shop.key)}>
            {shop.name}
          </SelectChip>
        ))}
      </ScrollView>
      {chosen !== null ? (
        <Button compact style={styles.about} testID="shopping-shop-about" onPress={() => router.push({ pathname: '/shopping/shop/[key]', params: { key: chosen.key } })}>
          {t('shopping.shop.open.name', { shop: chosen.name })}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { gap: 8, paddingVertical: 8 },
  about: { alignSelf: 'flex-start' },
});
