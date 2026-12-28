import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Icon, Portal, Switch, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { FormDialog } from '@/components/form-dialog';
import { BottomSheet } from '@/components/bottom-sheet';
import { StateView } from '@/components/state-view';
import { daysBetween, type LocalDate } from '@/domain/date/local-date';
import { formatAmount, toAsciiDigits } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { ITEM_NAME_MAX, itemNameKey } from '@/domain/shopping/item-name';
import type { Quiet, Rhythm } from '@/domain/shopping/rhythm';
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
import { NamesSheet } from './names-sheet';
import { PurchaseRows } from './purchase-rows';
import { boughtText, coverageText, fromUsualText } from './shopping-text';
import { useItemImages } from './use-item-images';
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
  const [sheet, setSheet] = useState<'icon' | 'names' | 'rename' | 'merge' | 'every' | null>(null);
  const close = useCallback(() => setSheet(null), []);

  if (state.status === 'loading') return <StateView loading title={t('shopping.item.title')} />;
  if (state.status === 'error') return <StateView tone="error" icon="alert-circle-outline" title={t('shopping.item.gone')} />;
  const { item, image, otherNames, prices, purchases, quiet, recent, rhythm, today } = state.value;
  const name = itemDisplayName(item, language);
  const usual = prices === null ? null : fromUsualText(prices, t, moneyFormat);
  const nameKey = itemNameKey(name);
  // The user's own names first: the bundled ones are only spellings.
  const others = otherNames.filter((other) => other.key !== nameKey).sort((a, b) => Number(b.own) - Number(a.own));
  const also = others.slice(0, NAMES_SHOWN).map((other) => other.label).join(', ');
  const hidden = others.length - NAMES_SHOWN;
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
          <TouchableRipple
            borderless
            rippleColor={SUBTLE_RIPPLE}
            style={styles.also}
            accessibilityRole="button"
            accessibilityHint={others.length > 0 ? t('shopping.names.change') : undefined}
            testID="shopping-item-names"
            onPress={() => setSheet('names')}>
            <View style={styles.alsoRow}>
              <Text variant="bodyMedium" style={[styles.alsoText, { color: others.length > 0 ? theme.colors.onSurfaceVariant : theme.colors.primary }]}>
                {others.length === 0
                  ? t('shopping.names.none')
                  : t('shopping.item.also', { names: hidden > 0 ? t('shopping.names.more', { names: also, n: formatCount(hidden, language) }) : also })}
              </Text>
              <Icon source={others.length > 0 ? 'pencil-outline' : 'plus'} size={16} color={theme.colors.primary} />
            </View>
          </TouchableRipple>
        </View>
      </View>

      <Button mode="contained" icon="cart-plus" testID="shopping-item-add" onPress={addToList}>
        {t('shopping.item.add')}
      </Button>

      {recent.times > 0 ? (
        <TouchableRipple
          rippleColor={SUBTLE_RIPPLE}
          accessibilityRole="button"
          accessibilityHint={t('shopping.report.open')}
          style={[styles.report, { borderColor: theme.colors.outlineVariant }]}
          borderless
          testID="shopping-item-report"
          onPress={() => router.push({ pathname: '/shopping/report/[id]', params: { id: item.id } })}>
          <View style={styles.reportRow}>
            <View style={styles.flex}>
              {prices !== null ? (
                <View style={styles.price} testID="shopping-item-price">
                  <Text variant="labelLarge" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                    {t('shopping.price.last', { date: shortDate(prices.last.date, language, today) })}
                  </Text>
                  <Text variant="titleLarge" style={styles.tabular}>
                    {`${formatAmount(prices.last.priceMinor, moneyFormat)} ${t(`shopping.report.per.${prices.unit}`)}`}
                  </Text>
                  {usual !== null ? (
                    <Text variant="bodyMedium" style={styles.tabular}>
                      {usual}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('shopping.report.period.months3')}
              </Text>
              <Text variant={prices === null ? 'titleLarge' : 'titleMedium'} style={styles.tabular}>
                {recent.spentMinor > 0 ? formatAmount(recent.spentMinor, moneyFormat) : boughtText(recent, t, language)}
              </Text>
              <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                {recent.spentMinor > 0 ? `${boughtText(recent, t, language)} · ${coverageText(recent, t, language)}` : coverageText(recent, t, language)}
              </Text>
            </View>
            <Icon source="chevron-right" size={22} color={theme.colors.onSurfaceVariant} />
          </View>
        </TouchableRipple>
      ) : purchases.length > 0 ? (
        <Button icon="chart-line" testID="shopping-item-report" style={styles.start} onPress={() => router.push({ pathname: '/shopping/report/[id]', params: { id: item.id, period: 'year' } })}>
          {t('shopping.report.open')}
        </Button>
      ) : null}

      <View>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('shopping.item.history')}
        </Text>
        {purchases.length === 0 ? (
          <Text variant="bodyMedium" style={[styles.emptyHistory, { color: theme.colors.onSurfaceVariant }]}>
            {t('shopping.item.history.empty')}
          </Text>
        ) : null}
        <PurchaseRows purchases={purchases} today={today} />
      </View>

      <SuggestSection item={item} rhythm={rhythm} quiet={quiet} today={today} onSet={() => setSheet('every')} onToggle={(suggest) => void service.setSuggesting(item.id, { suggest, buyEveryDays: item.buyEveryDays }).then(reload, failed)} />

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
      <NamesSheet
        itemId={item.id}
        name={name}
        others={others}
        visible={sheet === 'names'}
        onClose={close}
        onChanged={() => {
          reload();
          changed();
        }}
        onMerge={() => setSheet('merge')}
      />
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
function SuggestSection({ item, rhythm, quiet, today, onSet, onToggle }: { item: ItemView; rhythm: Rhythm | null; quiet: Quiet | null; today: LocalDate; onSet: () => void; onToggle: (suggest: boolean) => void }) {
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
      {item.suggest && quiet !== null && rhythm !== null ? (
        <Text variant="bodyMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID="shopping-item-quiet">
          {quiet.why === 'stopped'
            ? t('shopping.suggest.item.stopped', { ago: formatCount(daysBetween(rhythm.lastOn, today), language) })
            : quiet.until === null
              ? t('shopping.suggest.item.hiddenUntilBought')
              : t('shopping.suggest.item.hidden', { date: shortDate(quiet.until, language, today) })}
        </Text>
      ) : null}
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
    <FormDialog visible onDismiss={onClose} testID="shopping-every-dialog">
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
    </FormDialog>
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
    <FormDialog visible onDismiss={onClose} testID="shopping-rename-dialog">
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
    </FormDialog>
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
  const images = useItemImages();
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
            <ItemPicture item={item} image={images.get(item.id)} />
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
  also: { alignSelf: 'flex-start', borderRadius: 8, minHeight: 44, justifyContent: 'center' },
  alsoRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  alsoText: { flexShrink: 1 },
  /** `PressableScale` fills its parent, so this gives it its size. */
  picture: { width: 56, height: 56 },
  emptyHistory: { marginTop: 8 },
  price: { marginBottom: 12 },
  report: { borderRadius: 16, borderWidth: 1 },
  reportRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  tabular: { fontVariant: ['tabular-nums'] },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  start: { alignSelf: 'flex-start' },
  manage: { alignItems: 'flex-start' },
  choices: { marginTop: 12, minHeight: 120, maxHeight: 380, flexGrow: 0 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
});
