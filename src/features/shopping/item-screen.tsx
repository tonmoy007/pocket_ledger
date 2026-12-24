import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Switch, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { StateView } from '@/components/state-view';
import { formatAmount, toAsciiDigits } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { ITEM_NAME_MAX, itemNameKey } from '@/domain/shopping/item-name';
import type { Rhythm } from '@/domain/shopping/rhythm';
import { shortDate } from '@/features/bills/bill-text';
import { PressableScale } from '@/features/dashboard/motion';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { MAX_EVERY_DAYS, ShoppingError, type ItemView } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';
import { useReloadOnShoppingChange, useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { IconSheet } from './icon-sheet';
import { ItemPicture } from './item-picture';
import { amountText } from './shopping-text';
import { useMergeItems } from './use-merge-items';

const NAMES_SHOWN = 3;

/** One item: its picture, its names and the days it was bought. */
export function ItemScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useShoppingService();
  const merge = useMergeItems();
  const changed = useShoppingStore((state) => state.changed);
  const load = useCallback(() => service.item(id), [service, id]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);
  const [sheet, setSheet] = useState<'icon' | 'rename' | 'merge' | 'every' | null>(null);
  const close = useCallback(() => setSheet(null), []);

  if (state.status === 'loading') return <StateView loading title={t('shopping.item.title')} />;
  if (state.status === 'error') return <StateView tone="error" icon="alert-circle-outline" title={t('shopping.item.gone')} />;
  const { item, image, otherNames, purchases, rhythm, today } = state.value;
  const name = itemDisplayName(item, language);
  const nameKey = itemNameKey(name);
  const also = otherNames.filter((other) => itemNameKey(other) !== nameKey).slice(0, NAMES_SHOWN);
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });

  const addToList = () => {
    service.addOffer({ itemId: item.id, builtinKey: null }, '').then((result) => {
      changed();
      useToastStore.getState().show({ message: t(result.status === 'added' ? 'shopping.item.added' : 'shopping.onList', { name }), tone: 'neutral', testID: 'shopping-toast' });
    }, failed);
  };
  const remove = () => {
    service.removeItem(item.id).then(({ undoGroupId }) => {
      router.back();
      changed();
      useToastStore.getState().show({
        message: t('shopping.item.removed', { name }),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.undo(undoGroupId).then(changed, failed) },
      });
    }, failed);
  };

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="shopping-item-screen">
      <View style={styles.header}>
        <View style={styles.picture}>
          <PressableScale accessibilityRole="button" accessibilityLabel={t('shopping.icon.change')} testID="shopping-item-picture" onPress={() => setSheet('icon')}>
            <ItemPicture item={item} image={image} size={56} />
          </PressableScale>
        </View>
        <View style={styles.flex}>
          <Text variant="headlineSmall" accessibilityRole="header" testID="shopping-item-name">
            {name}
          </Text>
          {also.length > 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('shopping.item.also', { names: also.join(', ') })}
            </Text>
          ) : null}
        </View>
      </View>

      <Button mode="contained" icon="cart-plus" testID="shopping-item-add" onPress={addToList}>
        {t('shopping.item.add')}
      </Button>

      <View>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('shopping.item.history')}
        </Text>
        {purchases.length === 0 ? (
          <Text variant="bodyMedium" style={[styles.emptyHistory, { color: theme.colors.onSurfaceVariant }]}>
            {t('shopping.item.history.empty')}
          </Text>
        ) : null}
        {purchases.map((purchase) => {
          const { receiptId } = purchase;
          const date = shortDate(purchase.boughtOn, language, today);
          const gap = purchase.gapDays === null ? null : t(purchase.gapDays === 1 ? 'shopping.item.gap.one' : 'shopping.item.gap', { n: formatCount(purchase.gapDays, language) });
          const details = [purchase.merchant, gap].filter((part) => part !== null).join(' · ');
          const amount = purchase.amount === null ? null : amountText(purchase.amount, t, language);
          const paid = purchase.paidMinor === null ? null : formatAmount(purchase.paidMinor, moneyFormat);
          return (
            <TouchableRipple
              key={purchase.id}
              rippleColor={SUBTLE_RIPPLE}
              disabled={receiptId === null}
              accessibilityRole={receiptId === null ? undefined : 'button'}
              accessibilityHint={receiptId === null ? undefined : t('shopping.item.openReceipt', { date })}
              testID={`shopping-purchase-${purchase.id}`}
              onPress={receiptId === null ? undefined : () => router.push({ pathname: '/receipt/[id]', params: { id: receiptId } })}>
              <View style={[styles.purchase, { borderColor: theme.colors.outlineVariant }]}>
                <View style={styles.flex}>
                  <Text variant="bodyLarge" style={styles.tabular}>
                    {date}
                  </Text>
                  {details.length > 0 ? (
                    <Text variant="bodySmall" numberOfLines={1} style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                      {details}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.figures}>
                  {paid !== null || amount !== null ? (
                    <Text variant="bodyLarge" style={styles.tabular}>
                      {paid ?? amount}
                    </Text>
                  ) : null}
                  {paid !== null && amount !== null ? (
                    <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                      {amount}
                    </Text>
                  ) : null}
                </View>
              </View>
            </TouchableRipple>
          );
        })}
      </View>

      <SuggestSection item={item} rhythm={rhythm} onSet={() => setSheet('every')} onToggle={(suggest) => void service.setSuggesting(item.id, { suggest, buyEveryDays: item.buyEveryDays }).then(reload, failed)} />

      <View style={styles.manage}>
        <Button icon="pencil-outline" testID="shopping-item-rename" onPress={() => setSheet('rename')}>
          {t('shopping.item.rename')}
        </Button>
        <Button icon="call-merge" testID="shopping-item-merge" onPress={() => setSheet('merge')}>
          {t('shopping.item.merge')}
        </Button>
        <Button icon="delete-outline" textColor={theme.colors.error} testID="shopping-item-remove" onPress={remove}>
          {t('shopping.item.remove')}
        </Button>
      </View>

      <IconSheet item={item} image={image} visible={sheet === 'icon'} onClose={close} onChanged={reload} />
      <MergeSheet
        item={item}
        visible={sheet === 'merge'}
        onClose={close}
        onPick={(other) => {
          close();
          merge(item, other);
        }}
      />
      <Portal>
        {sheet === 'rename' ? (
          <RenameDialog
            item={item}
            name={name}
            onClose={close}
            onSaved={() => {
              close();
              reload();
            }}
          />
        ) : null}
        {sheet === 'every' ? (
          <EveryDialog
            item={item}
            suggested={rhythm?.everyDays ?? null}
            onClose={close}
            onSaved={() => {
              close();
              reload();
            }}
          />
        ) : null}
      </Portal>
    </ScrollView>
  );
}

/** Whether and when the item is suggested, and the user's own days. */
function SuggestSection({ item, rhythm, onSet, onToggle }: { item: ItemView; rhythm: Rhythm | null; onSet: () => void; onToggle: (suggest: boolean) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const days = item.buyEveryDays ?? rhythm?.everyDays ?? null;
  return (
    <View>
      <Text variant="titleMedium" accessibilityRole="header">
        {t('shopping.suggest.item.title')}
      </Text>
      <Text variant="bodyMedium" style={[styles.tabular, styles.emptyHistory, { color: theme.colors.onSurfaceVariant }]} testID="shopping-item-rhythm">
        {days === null ? t('shopping.suggest.item.none') : t(item.buyEveryDays !== null ? 'shopping.suggest.item.own' : 'shopping.suggest.item.found', { n: formatCount(days, language) })}
      </Text>
      <View style={styles.switchRow}>
        <Text variant="bodyLarge" style={styles.flex}>
          {t('shopping.suggest.item.switch')}
        </Text>
        <Switch value={item.suggest} accessibilityLabel={t('shopping.suggest.item.switch')} testID="shopping-item-suggest" onValueChange={onToggle} />
      </View>
      {item.suggest ? (
        <Button icon="calendar-refresh-outline" style={styles.start} testID="shopping-item-every" onPress={onSet}>
          {t(item.buyEveryDays === null ? 'shopping.suggest.item.set' : 'shopping.suggest.item.change')}
        </Button>
      ) : null}
    </View>
  );
}

function EveryDialog({ item, suggested, onClose, onSaved }: { item: ItemView; suggested: number | null; onClose: () => void; onSaved: () => void }) {
  const { t, language } = useTranslation();
  const service = useShoppingService();
  const [text, setText] = useState(suggested === null ? '' : String(suggested));
  const [failed, setFailed] = useState(false);
  const digits = toAsciiDigits(text).trim();
  const days = /^\d{1,3}$/.test(digits) ? Number(digits) : 0;
  const valid = days >= 1 && days <= MAX_EVERY_DAYS;
  const save = (buyEveryDays: number | null) => {
    service.setSuggesting(item.id, { suggest: true, buyEveryDays }).then(onSaved, () => setFailed(true));
  };
  return (
    <Dialog visible onDismiss={onClose} testID="shopping-every-dialog">
      <Dialog.Title>{t('shopping.suggest.item.set')}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          mode="outlined"
          label={t('shopping.suggest.every.label')}
          value={text}
          autoFocus
          keyboardType="number-pad"
          maxLength={3}
          testID="shopping-every-input"
          onChangeText={(value) => {
            setText(value);
            setFailed(false);
          }}
        />
        <HelperText type={failed ? 'error' : 'info'}>{failed ? t('shopping.error.save') : t('shopping.suggest.every.help', { max: formatCount(MAX_EVERY_DAYS, language) })}</HelperText>
        {item.buyEveryDays !== null ? (
          <Button style={styles.start} testID="shopping-every-detect" onPress={() => save(null)}>
            {t('shopping.suggest.every.detect')}
          </Button>
        ) : null}
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button mode="contained" disabled={!valid} testID="shopping-every-save" onPress={() => save(days)}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

function RenameDialog({ item, name, onClose, onSaved }: { item: ItemView; name: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const service = useShoppingService();
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const valid = itemNameKey(text) !== null;
  const save = () => {
    if (!valid) return;
    service.rename(item.id, text).then(onSaved, (error: unknown) => setProblem(error instanceof ShoppingError && error.code === 'NAME_TAKEN' ? 'shopping.item.rename.taken' : 'shopping.error.save'));
  };
  return (
    <Dialog visible onDismiss={onClose} testID="shopping-rename-dialog">
      <Dialog.Title>{t('shopping.item.rename')}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          mode="outlined"
          label={t('shopping.item.rename.label')}
          value={text}
          autoFocus
          maxLength={ITEM_NAME_MAX}
          testID="shopping-rename-input"
          onChangeText={(value) => {
            setText(value);
            setProblem(null);
          }}
          onSubmitEditing={save}
        />
        <HelperText type={problem === null ? 'info' : 'error'}>{t(problem ?? 'shopping.item.rename.help')}</HelperText>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button mode="contained" disabled={!valid} testID="shopping-rename-save" onPress={save}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

/** Picks the item that is really this one. Its names and purchases move here. */
function MergeSheet({ item, visible, onClose, onPick }: { item: ItemView; visible: boolean; onClose: () => void; onPick: (other: ItemView) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  return (
    <BottomSheet visible={visible} onDismiss={onClose} testID="shopping-merge-sheet" accessibilityLabel={t('common.close')}>
      <Text variant="titleLarge" accessibilityRole="header">
        {t('shopping.merge.title', { name: itemDisplayName(item, language) })}
      </Text>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('shopping.merge.body')}
      </Text>
      <MergeChoices itemId={item.id} onPick={onPick} />
    </BottomSheet>
  );
}

function MergeChoices({ itemId, onPick }: { itemId: string; onPick: (other: ItemView) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useShoppingService();
  const load = useCallback(() => service.items(), [service]);
  const { state } = useLoaded(load);
  if (state.status !== 'ready') return <View style={styles.choices} />;
  const others = state.value.items.filter((entry) => entry.item.id !== itemId);
  return (
    <ScrollView style={styles.choices}>
      {others.length === 0 ? <Text variant="bodyMedium">{t('shopping.merge.none')}</Text> : null}
      {others.map(({ item }) => (
        <TouchableRipple key={item.id} rippleColor={SUBTLE_RIPPLE} accessibilityRole="button" testID={`shopping-merge-${item.id}`} onPress={() => onPick(item)}>
          <View style={[styles.choice, { borderColor: theme.colors.outlineVariant }]}>
            <ItemPicture item={item} />
            <Text variant="bodyLarge" style={styles.flex}>
              {itemDisplayName(item, language)}
            </Text>
          </View>
        </TouchableRipple>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  /** `PressableScale` fills its parent, so this gives it its size. */
  picture: { width: 56, height: 56 },
  emptyHistory: { marginTop: 8 },
  purchase: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  figures: { alignItems: 'flex-end' },
  tabular: { fontVariant: ['tabular-nums'] },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  start: { alignSelf: 'flex-start' },
  manage: { alignItems: 'flex-start' },
  choices: { marginTop: 12, minHeight: 120, maxHeight: 380, flexGrow: 0 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
});
