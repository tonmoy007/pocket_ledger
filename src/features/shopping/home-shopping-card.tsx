import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';

import { itemDisplayName } from '@/domain/shopping/item-list';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemView } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';

const NAMES_SHOWN = 3;

/** Items probably due, for Home. Empty when they cannot be read: suggestions never stop Home. */
export function useDueItems(version: number): readonly ItemView[] {
  const service = useShoppingService();
  const [items, setItems] = useState<readonly ItemView[]>([]);
  useEffect(() => {
    let cancelled = false;
    service.suggestions().then(
      ({ due }) => {
        if (!cancelled) setItems(due.map((entry) => entry.item));
      },
      () => {
        if (!cancelled) setItems([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [service, version]);
  return items;
}

/** Home's one next action when nothing more urgent is waiting (UX-021). */
export function HomeShoppingCard({ items }: { items: readonly ItemView[] }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const names = items.slice(0, NAMES_SHOWN).map((item) => itemDisplayName(item, language)).join(', ');
  const more = items.length - NAMES_SHOWN;
  return (
    <Card mode="outlined" testID="home-shopping-card">
      <Card.Content style={styles.content}>
        <View style={styles.row}>
          <Icon source="cart-outline" size={24} color={theme.colors.primary} />
          <View style={styles.flex}>
            <Text variant="titleMedium">{t('shopping.home.title')}</Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {more > 0 ? t('shopping.home.more', { names, n: formatCount(more, language) }) : names}
            </Text>
          </View>
        </View>
        <Button mode="contained-tonal" style={styles.button} testID="home-shopping-open" onPress={() => router.push('/shopping')}>
          {t('shopping.home.open')}
        </Button>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  button: { alignSelf: 'flex-end' },
});
