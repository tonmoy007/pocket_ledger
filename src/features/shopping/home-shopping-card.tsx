import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { basketEstimate, type BasketEstimate } from '@/domain/shopping/basket';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemView, RowView } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';
import { useReloadOnShoppingChange, useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { amountText } from './shopping-text';

const NAMES_SHOWN = 3;

export interface HomeShopping {
  readonly open: readonly RowView[];
  /** Something is on the list: still to buy, or ticked and not finished yet. */
  readonly hasList: boolean;
  /** What the open rows may cost. */
  readonly estimate: BasketEstimate;
  /** Probably due and not on the list. */
  readonly due: readonly ItemView[];
}

const NOTHING: HomeShopping = { open: [], hasList: false, estimate: { aboutMinor: 0, priced: 0, total: 0 }, due: [] };

/** The list and what is probably due, for Home. Empty when they cannot be read: shopping never stops Home. */
export function useHomeShopping(version: number): HomeShopping {
  const service = useShoppingService();
  const [value, setValue] = useState<HomeShopping>(NOTHING);
  const request = useRef(0);
  const load = useCallback(() => {
    const token = ++request.current;
    const read = async (): Promise<HomeShopping> => {
      const [basket, { due }] = [await service.basket(), await service.suggestions()];
      const open = basket.lines.filter((line) => line.row.state === 'open');
      return { open: open.map((line) => line.row), hasList: basket.lines.length > 0, estimate: basketEstimate(open.map((line) => line.price)), due: due.map((entry) => entry.item) };
    };
    read().then(
      (next) => {
        if (token === request.current) setValue(next);
      },
      () => {
        if (token === request.current) setValue(NOTHING);
      },
    );
  }, [service]);
  useEffect(load, [load, version]);
  useReloadOnShoppingChange(load);
  return value;
}

/**
 * The shopping list on Home whenever something is on it (D-259): the first three items, ticked right
 * here. A tick is the same as on the list itself, so Undo takes it back.
 */
export function HomeListCard({ shopping, money }: { shopping: HomeShopping; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useShoppingService();
  const changed = useShoppingStore((state) => state.changed);
  // Gone at once on a tap; what is stored decides again after the reload.
  const [ticking, setTicking] = useState<ReadonlySet<string>>(new Set());
  const [seen, setSeen] = useState(shopping);
  if (seen !== shopping) {
    // Once the reload shows it ticked it is forgotten here, so it comes back if it is opened again.
    setSeen(shopping);
    setTicking(new Set([...ticking].filter((id) => shopping.open.some((row) => row.id === id))));
  }
  const { estimate, due } = shopping;
  const open = shopping.open.filter((row) => !ticking.has(row.id));
  const count = (value: number) => formatCount(value, language);
  const names = (items: readonly ItemView[]) => items.slice(0, NAMES_SHOWN).map((item) => itemDisplayName(item, language)).join(', ');
  const openList = () => router.push('/shopping');
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });
  const settled = (id: string) => setTicking((current) => new Set([...current].filter((other) => other !== id)));

  const tick = (row: RowView) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setTicking((current) => new Set(current).add(row.id));
    service.tick(row.id).then(
      () => {
        changed();
        useToastStore.getState().show({
          message: t('shopping.home.ticked', { name: itemDisplayName(row.item, language) }),
          tone: 'neutral',
          testID: 'home-shopping-toast',
          action: {
            label: t('common.undo'),
            testID: 'home-shopping-undo',
            onPress: () =>
              void service.untick(row.id).then(() => {
                settled(row.id);
                changed();
              }, failed),
          },
        });
      },
      () => {
        settled(row.id);
        failed();
      },
    );
  };

  const about =
    open.length === 0 || estimate.priced === 0
      ? null
      : t(estimate.priced < estimate.total ? 'shopping.basket.about' : estimate.total === 1 ? 'shopping.basket.about.one' : 'shopping.basket.about.all', {
          amount: money(estimate.aboutMinor),
          n: count(estimate.priced),
          total: count(estimate.total),
        });
  const muted = { color: theme.colors.onSurfaceVariant };
  return (
    <Card mode="outlined" testID="home-shopping-list">
      <Card.Content style={styles.list}>
        <TouchableRipple rippleColor={SUBTLE_RIPPLE} borderless style={styles.header} accessibilityRole="button" accessibilityHint={t('shopping.home.open')} testID="home-shopping-list-open" onPress={openList}>
          <View style={styles.headerRow}>
            <Icon source="cart-outline" size={24} color={theme.colors.primary} />
            <View style={styles.flex}>
              <Text variant="titleMedium">{t('shopping.home.list')}</Text>
              <Text variant="bodySmall" style={[styles.tabular, muted]} testID="home-shopping-list-count">
                {open.length === 0 ? t('shopping.home.allTicked') : t('shopping.count', { n: count(open.length) })}
              </Text>
              {about === null ? null : (
                <Text variant="bodySmall" style={[styles.tabular, muted]} testID="home-shopping-list-about">
                  {about}
                </Text>
              )}
            </View>
            <Icon source="chevron-right" size={22} color={theme.colors.onSurfaceVariant} />
          </View>
        </TouchableRipple>
        {open.slice(0, NAMES_SHOWN).map((row) => {
          const name = itemDisplayName(row.item, language);
          const amount = row.amount === null ? null : amountText(row.amount, t, language);
          return (
            <TouchableRipple
              key={row.id}
              rippleColor={SUBTLE_RIPPLE}
              borderless
              style={styles.header}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: false }}
              accessibilityLabel={amount === null ? name : `${name}, ${amount}`}
              testID={`home-shopping-tick-${row.id}`}
              onPress={() => tick(row)}>
              <View style={styles.item}>
                <Icon source="checkbox-blank-outline" size={24} color={theme.colors.onSurfaceVariant} />
                <Text variant="bodyLarge" numberOfLines={1} style={styles.flex}>
                  {name}
                </Text>
                {amount === null ? null : (
                  <Text variant="bodyMedium" style={[styles.tabular, muted]}>
                    {amount}
                  </Text>
                )}
              </View>
            </TouchableRipple>
          );
        })}
        {due.length > 0 && open.length > 0 ? (
          <Text variant="bodySmall" style={[styles.maybe, muted]} testID="home-shopping-maybe">
            {t('shopping.home.maybe', { names: names(due) })}
          </Text>
        ) : null}
        {open.length === 0 ? (
          <Button mode="contained-tonal" style={styles.button} testID="home-shopping-finish" onPress={openList}>
            {t('shopping.finish')}
          </Button>
        ) : open.length > NAMES_SHOWN ? (
          <Button compact style={styles.button} testID="home-shopping-rest" onPress={openList}>
            {t('shopping.home.rest', { n: count(open.length - NAMES_SHOWN) })}
          </Button>
        ) : null}
      </Card.Content>
    </Card>
  );
}

/** Home's one next action when nothing more urgent is waiting and the list is empty (UX-021). */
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
  list: { gap: 2 },
  header: { borderRadius: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingBottom: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  maybe: { paddingLeft: 36, paddingTop: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
});
