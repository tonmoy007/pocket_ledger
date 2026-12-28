import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { ActionButton, type ActionStatus } from '@/components/action-button';
import { BottomSheet } from '@/components/bottom-sheet';
import { DatePicker } from '@/components/date-picker';
import { FormDialogScroll } from '@/components/form-dialog';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { SelectChip } from '@/components/select-chip';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { formatAmountForInput, MAX_AMOUNT_MINOR, parseAmountToMinor } from '@/domain/money/money';
import { basketEstimate } from '@/domain/shopping/basket';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { ENTRY_TEXT_LIMITS } from '@/domain/transaction/manual-entry';
import { PayeeOffers } from '@/features/suggest/text-offers';
import { useEntryTexts } from '@/features/suggest/use-entry-texts';
import { usualWallet } from '@/domain/transaction/past-texts';
import { useWalletChoice } from '@/features/wallets/use-wallet-choice';
import { WalletPicker } from '@/features/wallets/wallet-picker';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BasketView, ShoppingTrip } from '@/services/shopping-service';
import { TransactionSaveError } from '@/services/transaction-service';
import { useShoppingService, useTransactionServices } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

import { amountText, tripSummary } from './shopping-text';

interface Defaults {
  readonly boughtOn: LocalDate;
  readonly shops: readonly string[];
}

/** Where a shopping trip's total goes: the first of these the user has not hidden. */
const CATEGORY_IDS = ['cat_groceries', 'cat_other'] as const;

/**
 * After shopping (D-221, D-260): the total as an expense with its shop, day and what was bought, a
 * receipt scan, or neither. The list itself never writes an entry; this one is saved only by "Add
 * expense", through the normal entry service.
 */
export function FinishSheet({
  visible,
  lines,
  at,
  onClose,
  onSaved,
  onScan,
  onSkip,
}: {
  visible: boolean;
  /** The ticked rows with their prices. */
  lines: BasketView['lines'];
  /** The shop chosen on the list; it can still be changed. */
  at: string | null;
  onClose: () => void;
  onSaved: (transactionId: string, amountMinor: number, trip: ShoppingTrip) => void;
  onScan: () => void;
  onSkip: (trip: ShoppingTrip) => void;
}) {
  const { t } = useTranslation();
  const service = useShoppingService();
  const [defaults, setDefaults] = useState<Defaults>(() => ({ boughtOn: toLocalDate(systemClock()), shops: [] }));
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    service.finishDefaults().then(
      (found) => {
        if (!cancelled) setDefaults(found);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      setPicked(null);
    };
  }, [service, visible]);
  const date = picked ?? defaults.boughtOn;
  return (
    <>
      <BottomSheet visible={visible} onDismiss={onClose} testID="shopping-finish-sheet" accessibilityLabel={t('common.close')}>
        <FinishForm lines={lines} at={at} date={date} datePicked={picked !== null} shops={defaults.shops} onPickDate={() => setPicking(true)} onSaved={onSaved} onScan={onScan} onSkip={onSkip} />
      </BottomSheet>
      <DatePicker
        visible={picking}
        value={date}
        max={toLocalDate(systemClock())}
        onPick={(day) => {
          setPicked(day);
          setPicking(false);
        }}
        onDismiss={() => setPicking(false)}
      />
    </>
  );
}

/** What was paid, when every item has a price; empty otherwise, because a part of it would mislead. */
function knownTotal(lines: BasketView['lines']): string {
  if (lines.length === 0 || lines.some((line) => line.price === null)) return '';
  const exact = lines.every((line) => line.price?.source !== 'last');
  const total = exact ? lines.reduce((sum, line) => sum + (line.price?.totalMinor ?? 0), 0) : basketEstimate(lines.map((line) => line.price)).aboutMinor;
  return total > 0 && total <= MAX_AMOUNT_MINOR ? formatAmountForInput(total) : '';
}

function FinishForm({
  lines,
  at,
  date,
  datePicked,
  shops,
  onPickDate,
  onSaved,
  onScan,
  onSkip,
}: {
  lines: BasketView['lines'];
  at: string | null;
  date: LocalDate;
  datePicked: boolean;
  shops: readonly string[];
  onPickDate: () => void;
  onSaved: (transactionId: string, amountMinor: number, trip: ShoppingTrip) => void;
  onScan: () => void;
  onSkip: (trip: ShoppingTrip) => void;
}) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const { transactions } = useTransactionServices();
  const pastTexts = useEntryTexts('expense');
  const [id] = useState(randomUUID);
  // What was bought when the sheet opened: saving clears the list underneath.
  const [bought] = useState(lines);
  const [suggested] = useState(() => knownTotal(lines));
  // Null until the user types a total: then the prices no longer change it.
  const [typed, setTyped] = useState<string | null>(null);
  const [pricing, setPricing] = useState(false);
  const [paid, setPaid] = useState<Readonly<Record<string, string>>>({});
  const [shop, setShop] = useState(at ?? '');
  const wallets = useWalletChoice('expense', { usualId: usualWallet(pastTexts.entries, shop) });
  const [status, setStatus] = useState<ActionStatus>('idle');
  // The date and amount the warning was about; another date or amount is checked again.
  const [warned, setWarned] = useState<string | null>(null);
  // A row that is on a receipt already has its price from there.
  const unpriced = bought.filter((line) => line.price?.source !== 'paid');
  const read = unpriced.map((line) => ({ rowId: line.row.id, text: (paid[line.row.id] ?? '').trim() })).map((row) => ({ ...row, paidMinor: row.text.length === 0 ? null : parseAmountToMinor(row.text) }));
  const wrong = new Set(read.flatMap((row) => (row.text.length > 0 && (row.paidMinor === null || row.paidMinor <= 0) ? [row.rowId] : [])));
  const prices = read.flatMap(({ rowId, paidMinor }) => (paidMinor !== null && paidMinor > 0 ? [{ rowId, paidMinor }] : []));
  const allPriced = unpriced.length > 0 && prices.length === unpriced.length;
  const priceTotal = bought.reduce((sum, line) => sum + (line.price?.source === 'paid' ? line.price.totalMinor : 0), 0) + prices.reduce((sum, price) => sum + price.paidMinor, 0);
  const text = typed ?? (allPriced && priceTotal <= MAX_AMOUNT_MINOR ? formatAmountForInput(priceTotal) : suggested);
  const amountMinor = parseAmountToMinor(text);
  const valid = amountMinor !== null && amountMinor > 0 && wrong.size === 0;
  const checked = `${date} ${amountMinor ?? ''}`;
  const duplicate = warned === checked;
  const merchant = shop.trim().length === 0 ? null : shop.trim();
  const trip: ShoppingTrip = { boughtOn: datePicked ? date : null, merchant, prices };

  const save = async () => {
    if (amountMinor === null || amountMinor <= 0) return;
    setStatus('busy');
    try {
      if (!duplicate && (await transactions.findPossibleDuplicates(date, amountMinor, 'expense')).length > 0) {
        setWarned(checked);
        setStatus('idle');
        return;
      }
      const description = tripSummary(bought.map((line) => itemDisplayName(line.row.item, language)), t, language);
      const addTo = (categoryId: string) => transactions.addManual({ id, type: 'expense', amountMinor, categoryId, transactionDate: date, merchant, description, notes: null, moneyPlaceId: wallets.value });
      const [first, second] = CATEGORY_IDS;
      await addTo(first).catch((error: unknown) => {
        if (error instanceof TransactionSaveError && error.code === 'CATEGORY_NOT_FOUND') return addTo(second);
        throw error;
      });
      onSaved(id, amountMinor, trip);
    } catch {
      setStatus('failed');
    }
  };

  return (
    <KeyboardScreen style={styles.body}>
      {/* On a small phone the keyboard leaves little room: the fields scroll, the button stays. */}
      <FormDialogScroll style={styles.scroll} contentContainerStyle={styles.fields} keyboardShouldPersistTaps="handled">
        <Text variant="titleLarge" accessibilityRole="header">
          {bought.length === 1 ? t('shopping.finish.title.one') : t('shopping.finish.title', { n: formatCount(bought.length, language) })}
        </Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('shopping.finish.body')}
        </Text>
        <TextInput
          mode="outlined"
          label={t('shopping.finish.amount')}
          value={text}
          keyboardType="decimal-pad"
          left={<TextInput.Affix text={moneyFormat.symbol} />}
          testID="shopping-finish-amount"
          onChangeText={(value) => {
            setTyped(value);
            setStatus('idle');
          }}
        />
        {duplicate ? (
          <HelperText type="info" visible testID="shopping-finish-duplicate">
            {t('shopping.finish.duplicate')}
          </HelperText>
        ) : typed === null && text.length > 0 && !allPriced ? (
          <HelperText type="info" visible testID="shopping-finish-guess">
            {t('shopping.finish.amount.guess')}
          </HelperText>
        ) : null}
        <TextInput mode="outlined" dense label={t('shopping.finish.shop')} value={shop} maxLength={ENTRY_TEXT_LIMITS.merchant} testID="shopping-finish-shop" onChangeText={setShop} />
        {/* While another shop is typed, the ones that fit it; otherwise the latest, to tap on and off. */}
        {merchant !== null && !shops.includes(merchant) ? (
          <PayeeOffers history={pastTexts} text={shop} categoryId={CATEGORY_IDS[0]} testID="shopping-finish-offers" onPick={setShop} />
        ) : shops.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.shops} contentContainerStyle={styles.chips}>
            {shops.map((name, index) => (
              <SelectChip key={name} mode={name === merchant ? 'flat' : 'outlined'} selected={name === merchant} showSelectedCheck={false} testID={`shopping-finish-shop-${index}`} onPress={() => setShop(name === merchant ? '' : name)}>
                {name}
              </SelectChip>
            ))}
          </ScrollView>
        ) : null}
        {unpriced.length > 0 ? (
          <Button icon={pricing ? 'chevron-up' : 'chevron-down'} contentStyle={styles.date} accessibilityState={{ expanded: pricing }} testID="shopping-finish-prices" onPress={() => setPricing(!pricing)}>
            {t('shopping.finish.prices')}
          </Button>
        ) : null}
        {pricing ? (
          <View style={styles.prices}>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('shopping.finish.prices.help')}
            </Text>
            {unpriced.map(({ row }) => {
              const name = itemDisplayName(row.item, language);
              return (
                <View key={row.id} style={styles.price}>
                  <View style={styles.flex}>
                    <Text variant="bodyLarge" numberOfLines={2}>
                      {name}
                    </Text>
                    {row.amount !== null ? (
                      <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                        {amountText(row.amount, t, language)}
                      </Text>
                    ) : null}
                  </View>
                  <TextInput
                    mode="outlined"
                    dense
                    style={styles.priceInput}
                    accessibilityLabel={t('shopping.finish.prices.paid', { name })}
                    value={paid[row.id] ?? ''}
                    error={wrong.has(row.id)}
                    keyboardType="decimal-pad"
                    maxLength={16}
                    left={<TextInput.Affix text={moneyFormat.symbol} />}
                    testID={`shopping-finish-price-${row.id}`}
                    onChangeText={(value) => {
                      setPaid((before) => ({ ...before, [row.id]: value }));
                      setStatus('idle');
                    }}
                  />
                </View>
              );
            })}
          </View>
        ) : null}
        <WalletPicker line label={t('wallet.paidFrom')} wallets={wallets} testID="shopping-finish-wallet" />
        <Button mode="outlined" icon="calendar" contentStyle={styles.date} testID="shopping-finish-date" onPress={onPickDate}>
          {formatDate(date, language)}
        </Button>
        <Button mode="outlined" icon="line-scan" testID="shopping-finish-scan" onPress={onScan}>
          {t('shopping.finish.scan')}
        </Button>
        <Button testID="shopping-finish-skip" disabled={wrong.size > 0} onPress={() => onSkip(trip)}>
          {t('shopping.finish.skip')}
        </Button>
      </FormDialogScroll>
      <ActionButton
        label={duplicate ? t('shopping.finish.saveAnyway') : t('shopping.finish.save')}
        busyLabel={t('action.saving')}
        failedLabel={t('action.saveFailed')}
        kind="leave"
        status={status}
        disabled={!valid}
        testID="shopping-finish-save"
        onPress={() => void save()}
      />
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  body: { flexShrink: 1, gap: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  fields: { gap: 12, paddingBottom: 4 },
  shops: { flexGrow: 0 },
  chips: { gap: 8 },
  date: { justifyContent: 'flex-start' },
  flex: { flex: 1 },
  prices: { gap: 8 },
  price: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  priceInput: { width: 128 },
  tabular: { fontVariant: ['tabular-nums'] },
});
