import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, TextInput as NativeTextInput, View } from 'react-native';
import { Button, Chip, Icon, Surface, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { KeyboardScreen } from '@/components/keyboard-screen';
import { MotionView } from '@/components/motion-view';
import { RowMenu, rowActionProps, type RowMenuItem } from '@/components/row-menu';
import { StateView } from '@/components/state-view';
import { SwipeRow } from '@/components/swipe-row';
import { formatAmount } from '@/domain/money/money';
import type { ItemAmount } from '@/domain/shopping/amount';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { groupRows } from '@/domain/shopping/list-groups';
import { parseItemInput, splitItems } from '@/domain/shopping/parse-input';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { AddResult, ItemOffer, ItemView, RowView, ShoppingTrip } from '@/services/shopping-service';
import { useLedgerService, useShoppingService, useShopService, useTransactionServices } from '@/services/use-services';
import { useCaptureStore } from '@/stores/capture-store';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useReloadOnShoppingChange, useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { DURATION, SUBTLE_RIPPLE } from '@/theme/motion';

import { BasketLine, BasketSheet } from './basket';
import { FinishSheet } from './finish-sheet';
import { ItemPicture } from './item-picture';
import { RowSheet } from './row-sheet';
import { AfterShoppingCard } from './after-shopping-card';
import { ShopChoice } from './shop-choice';
import { amountText, noteText, priceHintText } from './shopping-text';
import { Suggestions } from './suggestions';

const LAYOUT = LinearTransition.duration(DURATION.list).reduceMotion(ReduceMotion.System);
const ENTER = FadeIn.duration(DURATION.list).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(DURATION.list).reduceMotion(ReduceMotion.System);
/** Several items with their amounts, typed or pasted in one go. */
const INPUT_MAX = 600;

/**
 * The shopping list (P5 step 1). One row per item however it is typed; a tap anywhere on the left of a
 * row ticks it, which records that it was bought today. No entry is written from here except by "Add
 * expense" in the finish sheet.
 */
export function ShoppingListScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useShoppingService();
  const ledger = useLedgerService();
  const { transactions } = useTransactionServices();
  const ledgerChanged = useCaptureStore((state) => state.ledgerChanged);
  const changed = useShoppingStore((state) => state.changed);
  const shops = useShopService();
  const shopKey = useShoppingStore((state) => state.shopKey);
  const setShop = useShoppingStore((state) => state.setShop);
  const load = useCallback(async () => {
    const [list, images, suggestions, basket] = [await service.list(), await service.images(), await service.suggestions(), await service.basket()];
    const [places, hints] = [await shops.shops(), shopKey === null ? null : await shops.hints(shopKey, list.open.map((entry) => entry.item.id))];
    return { list, images, suggestions, basket, places, hints };
  }, [service, shops, shopKey]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);

  const input = useRef<ComponentRef<typeof NativeTextInput>>(null);
  const [text, setText] = useState('');
  const [offers, setOffers] = useState<readonly ItemOffer[]>([]);
  const [onList, setOnList] = useState<{ readonly row: RowView; readonly more: ItemAmount | null } | null>(null);
  const [editing, setEditing] = useState<RowView | null>(null);
  const [menuFor, setMenuFor] = useState<RowView | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [pricing, setPricing] = useState(false);
  const adding = useRef(false);
  // While several are typed, names are offered for the last one.
  const parts = splitItems(text);
  const typing = /[,،;]\s*$/.test(text) ? '' : (parts.at(-1) ?? '');
  const earlier = typing.length === 0 ? parts : parts.slice(0, -1);

  useEffect(() => {
    let cancelled = false;
    service.offers(typing).then(
      (found) => {
        if (!cancelled) setOffers(found);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [service, typing]);

  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });
  const tapped = () => void Haptics.selectionAsync().catch(() => undefined);
  /** Saves, then shows what is stored now. */
  const save = (work: Promise<unknown>) => work.then(reload, failed);

  const take = (work: Promise<AddResult>) => {
    if (adding.current) return;
    adding.current = true;
    work
      .then((result) => {
        tapped();
        setText('');
        setOnList(result.status === 'on_list' ? { row: result.row, more: result.more } : null);
        reload();
      }, failed)
      .finally(() => {
        adding.current = false;
        input.current?.focus();
      });
  };
  const addMany = () => {
    if (adding.current) return;
    adding.current = true;
    service
      .addMany(text)
      .then(({ addedRowIds, alreadyOnList }) => {
        tapped();
        setText('');
        setOnList(null);
        reload();
        const added = t(addedRowIds.length === 1 ? 'shopping.addedMany.one' : 'shopping.addedMany', { n: formatCount(addedRowIds.length, language) });
        const known = t('shopping.addedMany.known', { names: alreadyOnList.map((item) => itemDisplayName(item, language)).join(', ') });
        useToastStore.getState().show({
          message: alreadyOnList.length === 0 ? added : addedRowIds.length === 0 ? known : `${added}. ${known}`,
          tone: 'neutral',
          testID: 'shopping-toast',
          ...(addedRowIds.length === 0
            ? {}
            : { action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.removeMany(addedRowIds).then(changed, failed) } }),
        });
      }, failed)
      .finally(() => {
        adding.current = false;
        input.current?.focus();
      });
  };
  const add = () => {
    const [only] = parts;
    if (parts.length > 1) addMany();
    else if (only !== undefined) take(service.add(only));
  };
  /** Alone, an offered name goes on the list at once. After other items it completes what is being typed. */
  const takeOffer = (offer: ItemOffer) => {
    if (earlier.length === 0) {
      take(service.addOffer(offer, typing));
      return;
    }
    const { amount } = parseItemInput(typing);
    const name = [itemDisplayName(offer, language), ...(amount === null ? [] : [amount.number, amount.unit ?? ''])].join(' ').trim();
    setText(`${[...earlier, name].join(', ')}, `);
    input.current?.focus();
  };

  const remove = (row: RowView): Promise<boolean> => {
    setEditing(null);
    return service.remove(row.id).then(() => {
      reload();
      useToastStore.getState().show({
        message: t('shopping.removed', { name: itemDisplayName(row.item, language) }),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.restore(row.id).then(changed, failed) },
      });
      return true;
    }, () => {
      failed();
      return false;
    });
  };
  const openItem = (row: RowView) => router.push({ pathname: '/shopping/item/[id]', params: { id: row.item.id } });
  const menuItems = (row: RowView): readonly RowMenuItem[] => [
    { key: 'edit', icon: 'pencil', label: t('shopping.menu.edit'), onPress: () => setEditing(row) },
    { key: 'item', icon: 'tag-outline', label: t('shopping.row.item'), onPress: () => openItem(row) },
    ...(row.state === 'open' ? [{ key: 'remove', icon: 'delete-outline', label: t('shopping.row.remove'), danger: true, onPress: () => void remove(row) }] : []),
  ];

  const addItem = (item: ItemView) => {
    tapped();
    void save(service.addOffer({ itemId: item.id, builtinKey: null }, ''));
  };

  const notNow = (item: ItemView) => {
    service.notNow(item.id).then(({ before, untilBought }) => {
      reload();
      useToastStore.getState().show({
        message: t(untilBought ? 'shopping.suggest.hiddenUntilBought' : 'shopping.suggest.hidden', { name: itemDisplayName(item, language) }),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.undoNotNow(item.id, before).then(changed, failed) },
      });
    }, failed);
  };

  if (state.status === 'loading') return <StateView loading skeleton="list" title={t('shopping.title')} />;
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
  const { list, images, suggestions, basket, places, hints } = state.value;
  const at = places.find((shop) => shop.key === shopKey) ?? null;
  const { open, ticked } = list;
  const groups = groupRows(open, (entry) => entry.item.itemKind);
  const count = (value: number) => formatCount(value, language);

  /** Clears the ticked rows, with one Undo that also takes back the entry if there is one. */
  const finish = (entry: { readonly id: string; readonly amountMinor: number } | null, trip?: ShoppingTrip, then?: () => void) => {
    setFinishing(false);
    service.finish(trip).then((cleared) => {
      setShop(null);
      reload();
      if (entry !== null) ledgerChanged();
      then?.();
      const undo = async () => {
        if (entry !== null) {
          const saved = await ledger.getTransaction(entry.id);
          if (saved !== null) await transactions.delete(entry.id, saved.updatedAt);
          ledgerChanged();
        }
        await service.unfinish(cleared);
        changed();
      };
      useToastStore.getState().show({
        message: entry === null ? t('shopping.finished') : t('shopping.finished.expense', { amount: formatAmount(entry.amountMinor, moneyFormat) }),
        tone: entry === null ? 'neutral' : 'expense',
        testID: 'shopping-toast',
        action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void undo().catch(failed) },
      });
    }, failed);
  };

  const row = (entry: RowView) => {
    const done = entry.state === 'ticked';
    const name = itemDisplayName(entry.item, language);
    const amount = entry.amount === null ? null : amountText(entry.amount, t, language);
    const hint = done || at === null ? undefined : hints?.get(entry.item.id);
    const priceLine = hint === undefined ? null : priceHintText(hint, t, moneyFormat);
    const note = hint?.note == null ? null : noteText(hint.note, t);
    return (
      <MotionView key={entry.id} entering={ENTER} exiting={EXIT} layout={LAYOUT}>
        <SwipeRow
          rowKey={entry.id}
          action={done ? null : { icon: 'delete-outline', label: t('common.remove'), tone: 'danger', run: () => remove(entry) }}
          testID={`shopping-swipe-${entry.id}`}
          style={{ backgroundColor: theme.colors.background }}>
          <View style={[styles.row, { borderColor: theme.colors.outlineVariant }]}>
            <TouchableRipple
              style={styles.flex}
              rippleColor={SUBTLE_RIPPLE}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              accessibilityLabel={[name, amount, note, priceLine].filter((part) => part !== null).join(', ')}
              testID={`shopping-row-${entry.id}`}
              {...rowActionProps(() => menuItems(entry), () => setMenuFor(entry))}
              onPress={() => {
                tapped();
                void save(done ? service.untick(entry.id) : service.tick(entry.id));
              }}>
              <View style={styles.main}>
                <Icon source={done ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={done ? theme.colors.primary : theme.colors.onSurfaceVariant} />
                <ItemPicture item={entry.item} image={images.get(entry.item.id)} />
                <View style={styles.flex}>
                  <Text variant="bodyLarge" style={done ? [styles.done, { color: theme.colors.onSurfaceVariant }] : undefined}>
                    {name}
                  </Text>
                  {entry.brand !== null ? (
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {entry.brand}
                    </Text>
                  ) : null}
                  {note !== null ? (
                    <Text variant="bodySmall" style={hint?.note?.rating === 'avoid' ? styles.avoid : undefined} testID={`shopping-hint-note-${entry.id}`}>
                      {note}
                    </Text>
                  ) : null}
                  {priceLine !== null ? (
                    <Text variant="bodySmall" style={[styles.tabular, { color: hint?.price?.kind === 'cheapest' ? theme.colors.primary : theme.colors.onSurfaceVariant }]} testID={`shopping-hint-price-${entry.id}`}>
                      {priceLine}
                    </Text>
                  ) : null}
                </View>
              </View>
            </TouchableRipple>
            <TouchableRipple
              style={styles.amount}
              rippleColor={SUBTLE_RIPPLE}
              accessibilityRole="button"
              accessibilityLabel={t('shopping.row.edit', { name })}
              testID={`shopping-edit-${entry.id}`}
              onPress={() => setEditing(entry)}>
              {amount === null ? (
                <Icon source="pencil-outline" size={20} color={theme.colors.onSurfaceVariant} />
              ) : (
                <Text variant="bodyMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                  {amount}
                </Text>
              )}
            </TouchableRipple>
          </View>
        </SwipeRow>
      </MotionView>
    );
  };

  const heading = (title: string) => (
    <Text variant="labelLarge" accessibilityRole="header" style={[styles.group, { color: theme.colors.onSurfaceVariant }]}>
      {title}
    </Text>
  );

  return (
    <KeyboardScreen style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <View style={styles.top}>
        <View style={styles.header}>
          <Text variant="titleMedium" style={[styles.flex, styles.tabular]} testID="shopping-count">
            {open.length === 0 ? t('shopping.count.none') : t('shopping.count', { n: count(open.length) })}
          </Text>
          <Button compact testID="shopping-all-items" onPress={() => router.push('/shopping/items')}>
            {t('shopping.items.title')}
          </Button>
        </View>
        <TextInput
          ref={input}
          mode="outlined"
          label={t('shopping.add.label')}
          placeholder={t('shopping.add.placeholder')}
          value={text}
          maxLength={INPUT_MAX}
          returnKeyType="done"
          submitBehavior="submit"
          autoCorrect={false}
          right={<TextInput.Icon icon="plus" disabled={text.trim().length === 0} accessibilityLabel={t('shopping.add.action')} testID="shopping-add" onPress={add} />}
          testID="shopping-input"
          onChangeText={(value) => {
            setText(value);
            setOnList(null);
          }}
          onSubmitEditing={add}
        />
        {typing.length > 0 && offers.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.offers} testID="shopping-offers">
            {offers.map((offer) => (
              <Chip key={offer.key} mode="outlined" testID={`shopping-offer-${offer.builtinKey ?? offer.key}`} onPress={() => takeOffer(offer)}>
                {itemDisplayName(offer, language)}
              </Chip>
            ))}
          </ScrollView>
        ) : null}
        {text.trim().length === 0 && onList === null && suggestions.usual.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.offers}
            accessibilityLabel={t('shopping.usual')}
            testID="shopping-usual">
            {suggestions.usual.map((item) => {
              const name = itemDisplayName(item, language);
              return (
                <Chip key={item.id} mode="outlined" icon="plus" accessibilityLabel={t('shopping.suggest.add', { name })} testID={`shopping-usual-${item.id}`} onPress={() => addItem(item)}>
                  {name}
                </Chip>
              );
            })}
          </ScrollView>
        ) : null}
        {onList !== null ? (
          <Surface mode="flat" elevation={0} style={[styles.notice, { backgroundColor: theme.colors.secondaryContainer }]} accessibilityLiveRegion="polite" testID="shopping-on-list">
            <Text variant="bodyMedium" style={{ color: theme.colors.onSecondaryContainer }}>
              {onList.row.amount === null
                ? t('shopping.onList', { name: itemDisplayName(onList.row.item, language) })
                : t('shopping.onList.amount', { name: itemDisplayName(onList.row.item, language), amount: amountText(onList.row.amount, t, language) })}
            </Text>
            <View style={styles.noticeActions}>
              <Button compact testID="shopping-on-list-close" onPress={() => setOnList(null)}>
                {t('common.close')}
              </Button>
              <Button
                compact
                mode="contained"
                testID="shopping-on-list-action"
                onPress={() => {
                  const { row: existing, more } = onList;
                  setOnList(null);
                  if (more === null) setEditing(existing);
                  else void save(service.raise(existing.id, more));
                }}>
                {onList.more === null ? t('shopping.onList.edit') : t('shopping.onList.add', { amount: amountText(onList.more, t, language) })}
              </Button>
            </View>
          </Surface>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="shopping-screen">
        {open.length + ticked.length === 0 ? (
          <View style={styles.empty}>
            <StateView icon="cart-outline" title={t('shopping.empty.title')} body={t('shopping.empty.body')} testID="shopping-empty" />
          </View>
        ) : null}
        {/* Someone still shopping sees the list first. */}
        {open.length === 0 ? <AfterShoppingCard style={styles.ask} /> : null}
        {open.length > 0 && places.length > 0 ? <ShopChoice shops={places} chosen={at} onChoose={setShop} /> : null}
        {basket.estimate.priced > 0 ? <BasketLine estimate={basket.estimate} onPress={() => setPricing(true)} /> : null}
        {groups.map(({ group, rows }) => (
          <View key={group}>
            {/* One kind of thing needs no heading. */}
            {groups.length > 1 || ticked.length > 0 ? heading(t(`shopping.group.${group}`)) : null}
            {rows.map(row)}
          </View>
        ))}
        {ticked.length > 0 ? heading(t('shopping.group.ticked')) : null}
        {ticked.map(row)}
        {open.length > 0 ? <AfterShoppingCard style={styles.ask} /> : null}
        <Suggestions
          view={suggestions}
          images={images}
          onAdd={addItem}
          onNotNow={notNow}
          onOpen={(item) => router.push({ pathname: '/shopping/item/[id]', params: { id: item.id } })}
        />
      </ScrollView>

      {ticked.length > 0 ? (
        <View style={[styles.footer, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}>
          <Button mode="contained" testID="shopping-finish" onPress={() => setFinishing(true)}>
            {t('shopping.finish')}
          </Button>
        </View>
      ) : null}

      <RowSheet
        row={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
        onRemove={(entry) => void remove(entry)}
        onOpenItem={(entry) => {
          setEditing(null);
          openItem(entry);
        }}
      />
      <RowMenu
        testID="shopping-menu"
        menu={
          menuFor === null
            ? null
            : {
                title: itemDisplayName(menuFor.item, language),
                ...(menuFor.amount === null ? {} : { detail: amountText(menuFor.amount, t, language) }),
                items: menuItems(menuFor),
              }
        }
        onDismiss={() => setMenuFor(null)}
      />
      <BasketSheet basket={basket} visible={pricing} onClose={() => setPricing(false)} />
      <FinishSheet
        visible={finishing}
        lines={basket.lines.filter((line) => line.row.state === 'ticked')}
        at={at?.name ?? null}
        onClose={() => setFinishing(false)}
        onSaved={(id, amountMinor, trip) => finish({ id, amountMinor }, trip)}
        onScan={() =>
          finish(null, undefined, () => {
            useReceiptScanStore.getState().setTarget(null);
            router.navigate('/scan');
          })
        }
        onSkip={(trip) => finish(null, trip)}
      />
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center' },
  offers: { gap: 8, paddingVertical: 2 },
  notice: { borderRadius: 16, padding: 14, gap: 6 },
  noticeActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  empty: { paddingTop: 48 },
  group: { marginTop: 18, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 8 },
  amount: { minHeight: 48, minWidth: 56, justifyContent: 'center', alignItems: 'flex-end', paddingLeft: 12 },
  done: { textDecorationLine: 'line-through' },
  ask: { marginTop: 16 },
  avoid: { fontWeight: '700' },
  tabular: { fontVariant: ['tabular-nums'] },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
