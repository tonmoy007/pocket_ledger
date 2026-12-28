import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { FormDialogScroll } from '@/components/form-dialog';
import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import { RECENT_DAYS } from '@/domain/shopping/item-prices';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { shortDate } from '@/features/bills/bill-text';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { Joined, Shop, ShopItem } from '@/services/shop-service';
import { useShopService } from '@/services/use-services';
import { useReloadOnShoppingChange, useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { ItemPicture } from './item-picture';
import { NoteSheet, type NoteTarget } from './note-sheet';
import { noteText, priceHintText } from './shopping-text';
import { useItemImages } from './use-item-images';

/** One shop: what is cheapest there, what to buy elsewhere, the user's notes, and its other names (D-307 to D-309). */
export function ShopScreen() {
  const params = useLocalSearchParams<{ key: string }>();
  const key = typeof params.key === 'string' ? params.key : '';
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const service = useShopService();
  const images = useItemImages();
  const changed = useShoppingStore((state) => state.changed);
  const [noting, setNoting] = useState<NoteTarget | null>(null);
  const [joining, setJoining] = useState(false);
  const load = useCallback(async () => ({ view: await service.shop(key), shops: await service.shops() }), [service, key]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);

  if (state.status === 'loading') return <StateView loading skeleton="list" title={t('shopping.shop.title')} />;
  if (state.status === 'error') return <StateView tone="error" icon="alert-circle-outline" title={t('shopping.shop.gone')} />;
  const { view, shops } = state.value;
  const { shop, note, joined, today } = view;
  const muted = { color: theme.colors.onSurfaceVariant };
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });
  const done = (message: string, undo: () => Promise<unknown>) => {
    changed();
    useToastStore.getState().show({
      message,
      tone: 'neutral',
      testID: 'shopping-toast',
      action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void undo().then(changed, failed) },
    });
  };
  const join = (other: Shop) => {
    setJoining(false);
    service.join(other.key, shop.key).then((result: Joined) => done(t('shopping.shop.join.done', { other: other.name, shop: shop.name }), () => service.undoJoin(result)), failed);
  };
  const split = (other: { readonly key: string; readonly name: string }) => {
    service.undoJoin({ keys: [other.key], before: [] }).then(() => done(t('shopping.shop.split.done', { shop: other.name }), () => service.join(other.key, shop.key)), failed);
  };

  const row = ({ item, unit, priceMinor, date, note: itemNote, hint }: ShopItem) => {
    const name = itemDisplayName(item, language);
    return (
      <TouchableRipple
        key={item.id}
        borderless
        rippleColor={SUBTLE_RIPPLE}
        accessibilityRole="button"
        accessibilityHint={t(itemNote === null ? 'shopping.note.add' : 'shopping.note.edit')}
        style={[styles.touch, { borderColor: theme.colors.outlineVariant }]}
        testID={`shop-item-${item.id}`}
        onPress={() => setNoting({ itemId: item.id, itemName: name, shopKey: shop.key, shopName: shop.name, note: itemNote })}>
        <View style={styles.row}>
          <ItemPicture item={item} image={images.get(item.id)} />
          <View style={styles.flex}>
            <Text variant="bodyLarge">{name}</Text>
            <Text variant="bodySmall" style={itemNote === null ? { color: theme.colors.primary } : itemNote.rating === 'avoid' ? styles.avoid : muted}>
              {itemNote === null ? t('shopping.note.add') : noteText(itemNote, t)}
            </Text>
            {hint?.kind === 'elsewhere' ? (
              <Text variant="bodySmall" style={[styles.tabular, muted]}>
                {priceHintText({ price: hint, unit }, t, moneyFormat)}
              </Text>
            ) : null}
          </View>
          <View style={styles.figures}>
            <Text variant={priceMinor === null ? 'bodySmall' : 'titleMedium'} style={[styles.tabular, priceMinor === null ? muted : null]}>
              {priceMinor === null ? t('shopping.shop.noPrice') : formatAmount(priceMinor, moneyFormat)}
            </Text>
            <Text variant="bodySmall" style={[styles.tabular, muted]}>
              {[priceMinor === null || unit === null ? null : t(`shopping.report.per.${unit}`), date === null ? null : shortDate(date, language, today)].filter((part) => part !== null).join(' · ')}
            </Text>
          </View>
        </View>
      </TouchableRipple>
    );
  };
  const section = (title: string, items: readonly ShopItem[], testID: string) =>
    items.length === 0 ? null : (
      <View testID={testID}>
        <Text variant="titleMedium" accessibilityRole="header">
          {title}
        </Text>
        {items.map(row)}
      </View>
    );
  const others = shops.filter((other) => other.key !== shop.key);

  return (
    <>
      <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="shop-screen">
        <View style={styles.section}>
          <Text variant="titleLarge" accessibilityRole="header">
            {shop.name}
          </Text>
          <Text variant="bodySmall" style={[styles.tabular, muted]}>
            {t('shopping.shop.bought', { date: shortDate(shop.lastOn, language, today) })}
          </Text>
        </View>
        <View style={styles.section}>
          {view.compared === 0 ? (
            <Text variant="bodyMedium" style={muted}>
              {t('shopping.shop.none')}
            </Text>
          ) : (
            <>
              <Text variant="headlineSmall" style={styles.tabular} testID="shop-cheapest-of">
                {t('shopping.shop.cheapestOf', { n: formatCount(view.cheapestHere.length, language), total: formatCount(view.compared, language) })}
              </Text>
              <Text variant="bodySmall" style={[styles.tabular, muted]}>
                {t('shopping.shop.cheapestOf.body', { n: formatCount(RECENT_DAYS, language) })}
              </Text>
            </>
          )}
        </View>
        <TouchableRipple
          borderless
          rippleColor={SUBTLE_RIPPLE}
          accessibilityRole="button"
          style={[styles.card, { borderColor: theme.colors.outlineVariant }]}
          testID="shop-note"
          onPress={() => setNoting({ itemId: null, itemName: '', shopKey: shop.key, shopName: shop.name, note: note === null ? null : { rating: null, note } })}>
          <View>
            <Text variant="labelLarge" style={note === null ? { color: theme.colors.primary } : muted}>
              {t(note === null ? 'shopping.shop.note.add' : 'shopping.shop.note')}
            </Text>
            {note !== null ? <Text variant="bodyLarge">{note}</Text> : null}
          </View>
        </TouchableRipple>
        {section(t('shopping.shop.here'), view.cheapestHere, 'shop-here')}
        {section(t('shopping.shop.elsewhere'), view.elsewhere, 'shop-elsewhere')}
        {section(t('shopping.shop.rest'), view.rest, 'shop-rest')}
        <View>
          {joined.length > 0 ? (
            <Text variant="titleMedium" accessibilityRole="header">
              {t('shopping.shop.joined')}
            </Text>
          ) : null}
          {joined.map((other, index) => (
            <View key={other.key} style={styles.row}>
              <Text variant="bodyLarge" style={styles.flex}>
                {other.name}
              </Text>
              <Button compact testID={`shop-split-${index}`} accessibilityLabel={t('shopping.shop.split.name', { shop: other.name })} onPress={() => split(other)}>
                {t('shopping.shop.split')}
              </Button>
            </View>
          ))}
          <Button icon="call-merge" style={styles.join} testID="shop-join" onPress={() => setJoining(true)}>
            {t('shopping.shop.join')}
          </Button>
        </View>
      </ScrollView>
      <NoteSheet target={noting} onClose={() => setNoting(null)} />
      <BottomSheet visible={joining} onDismiss={() => setJoining(false)} testID="shop-join-sheet" accessibilityLabel={t('common.close')}>
        <Text variant="titleLarge" accessibilityRole="header">
          {t('shopping.shop.join')}
        </Text>
        <Text variant="bodyMedium" style={[styles.joinBody, muted]}>
          {others.length === 0 ? t('shopping.shop.join.none') : t('shopping.shop.join.body', { shop: shop.name })}
        </Text>
        <FormDialogScroll style={styles.scroll}>
          {others.map((other, index) => (
            <TouchableRipple key={other.key} rippleColor={SUBTLE_RIPPLE} accessibilityRole="button" testID={`shop-join-${index}`} onPress={() => join(other)}>
              <View style={styles.row}>
                <Text variant="bodyLarge" style={styles.flex}>
                  {other.name}
                </Text>
                <Text variant="bodySmall" style={[styles.tabular, muted]}>
                  {shortDate(other.lastOn, language, today)}
                </Text>
              </View>
            </TouchableRipple>
          ))}
        </FormDialogScroll>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 24 },
  section: { gap: 4 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12 },
  touch: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  figures: { alignItems: 'flex-end' },
  avoid: { fontWeight: '700' },
  join: { alignSelf: 'flex-start' },
  joinBody: { marginTop: 8 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
});
