import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { FormDialog } from '@/components/form-dialog';
import type { LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { RECENT_DAYS, type ItemPrices, type OddPrice } from '@/domain/shopping/item-prices';
import type { ShopNote } from '@/domain/shopping/shops';
import { cleanItemName, ITEM_NAME_MAX, itemNameKey } from '@/domain/shopping/item-name';
import { shortDate } from '@/features/bills/bill-text';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ShoppingError } from '@/services/shopping-service';
import { useReceiptMatchService, useShoppingService } from '@/services/use-services';
import { useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { PriceLine } from './price-line';
import { NoteSheet, type NoteTarget } from './note-sheet';
import { fromUsualText, noteText } from './shopping-text';

/** The last price against the usual one, the prices over time, and the shops by their latest price (D-301 to D-303). */
export function PriceSection({ itemId, name, prices, notes, today }: { itemId: string; name: string; prices: ItemPrices; notes: ReadonlyMap<string, ShopNote>; today: LocalDate }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const [picked, setPicked] = useState<number | null>(null);
  const [shopKey, setShopKey] = useState<string | null>(null);
  const [noting, setNoting] = useState<NoteTarget | null>(null);
  const router = useRouter();
  const { points, last, usualMinor, shops, cheapest, unit, odd } = prices;
  const muted = { color: theme.colors.onSurfaceVariant };
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const day = (date: LocalDate) => shortDate(date, language, today);
  const per = t(`shopping.report.per.${unit}`);
  const usual = fromUsualText(prices, t, moneyFormat);
  const amounts = points.map((point) => point.priceMinor);
  const first = points[0] ?? last;
  const shown = picked === null ? undefined : points[picked];
  const names = shown?.printed.join(', ') ?? '';

  return (
    <>
      <View style={styles.section}>
        <Text variant="labelLarge" style={[styles.tabular, muted]}>
          {t('shopping.price.last', { date: day(last.date) })}
        </Text>
        <Text variant="displaySmall" style={styles.tabular} testID="shopping-report-price">
          {money(last.priceMinor)}
          <Text variant="bodyLarge" style={muted}>{`  ${per}`}</Text>
        </Text>
        <Text variant="bodyLarge" style={[styles.tabular, usual === null ? muted : null]} testID="shopping-report-change">
          {usual ?? t('shopping.price.few')}
        </Text>
        {prices.rough ? (
          <Text variant="bodySmall" style={muted}>
            {t('shopping.report.price.rough')}
          </Text>
        ) : null}
      </View>

      {usualMinor !== null ? (
        <View style={styles.section}>
          <PriceLine
            points={points}
            selected={picked ?? points.length - 1}
            shopKey={shopKey}
            usual={{ priceMinor: usualMinor, label: t('shopping.price.usual', { amount: money(usualMinor) }) }}
            onSelect={(index) => {
              setPicked(index);
              setShopKey(null);
            }}
            highest={money(Math.max(...amounts))}
            lowest={money(Math.min(...amounts))}
            from={day(first.date)}
            to={day(last.date)}
            accessibilityLabel={`${t('shopping.price.last', { date: day(last.date) })}: ${money(last.priceMinor)} ${per}. ${usual ?? ''}`}
          />
          <Text variant="bodyMedium" style={[styles.tabular, shown === undefined ? muted : null]} testID="shopping-report-point">
            {shown === undefined
              ? t('shopping.price.hint')
              : t('shopping.price.point', { date: day(shown.date), shop: shown.merchant ?? t('shopping.report.shop.unknown'), amount: money(shown.priceMinor) })}
          </Text>
          {names.length > 0 ? (
            <Text variant="bodySmall" numberOfLines={2} style={muted}>
              {names}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.shops}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('shopping.price.shops')}
        </Text>
        {shops.length > 1 && !prices.rough && cheapest?.kind !== 'cheapest' ? (
          <Text variant="bodyMedium" style={muted} testID="shopping-report-shops-note">
            {cheapest !== null ? t('shopping.price.shopsSame') : shops.filter((shop) => shop.recent && shop.merchantKey !== null).length < 2 ? t('shopping.price.shopsOld', { n: formatCount(RECENT_DAYS, language) }) : null}
          </Text>
        ) : null}
        {shops.map((shop, index) => {
          const selected = shopKey !== null && shop.merchantKey === shopKey;
          const best = cheapest?.kind === 'cheapest' && shop.merchantKey === cheapest.merchantKey;
          const more = cheapest?.kind === 'cheapest' && !best && shop.recent && shop.merchantKey !== null ? shop.priceMinor - cheapest.priceMinor : 0;
          const { merchant, merchantKey } = shop;
          const note = merchantKey === null ? undefined : notes.get(merchantKey);
          return (
            <View key={merchantKey ?? index} style={[styles.shop, { borderColor: selected ? theme.colors.primary : theme.colors.outlineVariant }]}>
              <TouchableRipple
                borderless
                rippleColor={SUBTLE_RIPPLE}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                disabled={shop.merchantKey === null || usualMinor === null}
                style={styles.shopTouch}
                testID={`shopping-report-shop-${index}`}
                onPress={() => {
                  setPicked(null);
                  setShopKey(selected ? null : shop.merchantKey);
                }}>
                <View style={styles.shopRow}>
                  <View style={styles.flex}>
                    <Text variant="bodyLarge">{shop.merchant ?? t('shopping.report.shop.unknown')}</Text>
                    <Text variant="bodySmall" style={[styles.tabular, muted]}>
                      {t(shop.times === 1 ? 'shopping.price.times.one' : 'shopping.price.times', { date: day(shop.date), n: formatCount(shop.times, language) })}
                    </Text>
                    {best ? (
                      <Text variant="labelLarge" style={{ color: theme.colors.primary }} testID="shopping-report-cheapest">
                        {t('shopping.price.cheapest')}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.figures}>
                    <Text variant="titleMedium" style={styles.tabular}>
                      {money(shop.priceMinor)}
                    </Text>
                    <Text variant="bodySmall" style={[styles.tabular, muted]}>
                      {more > 0 ? t('shopping.price.more', { amount: money(more) }) : per}
                    </Text>
                  </View>
                </View>
              </TouchableRipple>
              {merchant !== null && merchantKey !== null ? (
                <>
                  {note !== undefined ? (
                    <Text variant="bodyMedium" style={[styles.note, note.rating === 'avoid' ? styles.avoid : null]} testID={`shopping-report-note-${index}`}>
                      {noteText(note, t)}
                    </Text>
                  ) : null}
                  <View style={styles.actions}>
                    <Button compact testID={`shopping-report-open-shop-${index}`} accessibilityLabel={t('shopping.shop.open.name', { shop: merchant })} onPress={() => router.push({ pathname: '/shopping/shop/[key]', params: { key: merchantKey } })}>
                      {t('shopping.shop.open')}
                    </Button>
                    <Button
                      compact
                      testID={`shopping-report-add-note-${index}`}
                      accessibilityLabel={t(note === undefined ? 'shopping.note.add.name' : 'shopping.note.edit.name', { shop: merchant })}
                      onPress={() => setNoting({ itemId, itemName: name, shopKey: merchantKey, shopName: merchant, note: note ?? null })}>
                      {t(note === undefined ? 'shopping.note.add' : 'shopping.note.edit')}
                    </Button>
                  </View>
                </>
              ) : null}
            </View>
          );
        })}
      </View>
      <NoteSheet target={noting} onClose={() => setNoting(null)} />

      {odd.length > 0 ? <OddPrices name={name} odd={odd} per={per} today={today} /> : null}
    </>
  );
}

/** Prices more than twice the usual one or less than half of it, with what they may be. */
function OddPrices({ name, odd, per, today }: { name: string; odd: readonly OddPrice[]; per: string; today: LocalDate }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const service = useShoppingService();
  const changed = useShoppingStore((state) => state.changed);
  const [naming, setNaming] = useState<OddPrice | null>(null);
  const muted = { color: theme.colors.onSurfaceVariant };
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });
  const sameKind = (price: OddPrice) => {
    service.setPriceChecked(price.purchaseId, true).then(() => {
      changed();
      useToastStore.getState().show({
        message: t('shopping.price.odd.sameDone'),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.setPriceChecked(price.purchaseId, false).then(changed, failed) },
      });
    }, failed);
  };
  return (
    <View style={styles.shops} testID="shopping-report-odd">
      <View>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('shopping.price.odd')}
        </Text>
        <Text variant="bodyMedium" style={muted}>
          {t('shopping.price.odd.body')}
        </Text>
      </View>
      {odd.map((price, index) => (
        <View key={price.purchaseId} style={[styles.odd, { borderColor: theme.colors.outlineVariant }]}>
          <View style={styles.shopRow}>
            <View style={styles.flex}>
              <Text variant="bodyLarge">{price.printed ?? name}</Text>
              <Text variant="bodySmall" style={[styles.tabular, muted]}>
                {[shortDate(price.date, language, today), price.merchant].filter((part) => part !== null).join(' · ')}
              </Text>
            </View>
            <View style={styles.figures}>
              <Text variant="titleMedium" style={styles.tabular}>
                {formatAmount(price.priceMinor, moneyFormat)}
              </Text>
              <Text variant="bodySmall" style={muted}>
                {per}
              </Text>
            </View>
          </View>
          <View style={styles.actions}>
            <Button testID={`shopping-odd-same-${index}`} onPress={() => sameKind(price)}>
              {t('shopping.price.odd.same')}
            </Button>
            {price.lineId !== null ? (
              <Button testID={`shopping-odd-own-${index}`} onPress={() => setNaming(price)}>
                {t('shopping.price.odd.own')}
              </Button>
            ) : null}
          </View>
        </View>
      ))}
      <Portal>{naming !== null && naming.lineId !== null ? <OwnItemDialog name={name} price={naming} lineId={naming.lineId} onClose={() => setNaming(null)} /> : null}</Portal>
    </View>
  );
}

function OwnItemDialog({ name, price, lineId, onClose }: { name: string; price: OddPrice; lineId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const match = useReceiptMatchService();
  const changed = useShoppingStore((state) => state.changed);
  const [text, setText] = useState(() => cleanItemName(price.printed ?? '').slice(0, ITEM_NAME_MAX));
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = itemNameKey(text) !== null;
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });
  const save = () => {
    if (!valid || busy) return;
    setBusy(true);
    match.separate({ lineId, name: text, wholeName: price.ownName }).then(
      (done) => {
        onClose();
        changed();
        useToastStore.getState().show({
          message: t('shopping.price.own.done', { name: cleanItemName(text) }),
          tone: 'neutral',
          testID: 'shopping-toast',
          action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void match.undoConfirm(done).then(changed, failed) },
        });
      },
      (error: unknown) => {
        setBusy(false);
        setProblem(error instanceof ShoppingError && error.code === 'NAME_TAKEN' ? 'shopping.price.own.taken' : 'shopping.error.save');
      },
    );
  };
  return (
    <FormDialog visible onDismiss={onClose} testID="shopping-own-dialog">
      <Dialog.Title>{t('shopping.price.own.title')}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          mode="outlined"
          label={t('shopping.price.own.label')}
          value={text}
          autoFocus
          maxLength={ITEM_NAME_MAX}
          testID="shopping-own-input"
          onChangeText={(value) => {
            setText(value);
            setProblem(null);
          }}
          onSubmitEditing={save}
        />
        <HelperText type={problem === null ? 'info' : 'error'}>{problem === null ? t('shopping.price.own.help', { name }) : t(problem)}</HelperText>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button mode="contained" disabled={!valid || busy} testID="shopping-own-save" onPress={save}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: 4 },
  shops: { gap: 8 },
  shop: { borderWidth: 1, borderRadius: 12 },
  shopTouch: { borderRadius: 12 },
  note: { paddingHorizontal: 12, paddingBottom: 4 },
  avoid: { fontWeight: '700' },
  shopRow: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 64, paddingHorizontal: 12, paddingVertical: 8 },
  odd: { borderWidth: 1, borderRadius: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', paddingHorizontal: 4, paddingBottom: 4 },
  figures: { alignItems: 'flex-end' },
  tabular: { fontVariant: ['tabular-nums'] },
});
