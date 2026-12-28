import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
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

import { tripSummary } from './shopping-text';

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
  onClose,
  onSaved,
  onScan,
  onSkip,
}: {
  visible: boolean;
  /** The ticked rows with their prices. */
  lines: BasketView['lines'];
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
        <FinishForm lines={lines} date={date} datePicked={picked !== null} shops={defaults.shops} onPickDate={() => setPicking(true)} onSaved={onSaved} onScan={onScan} onSkip={onSkip} />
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
  date,
  datePicked,
  shops,
  onPickDate,
  onSaved,
  onScan,
  onSkip,
}: {
  lines: BasketView['lines'];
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
  const [text, setText] = useState(suggested);
  const [shop, setShop] = useState('');
  const wallets = useWalletChoice('expense', { usualId: usualWallet(pastTexts.entries, shop) });
  const [status, setStatus] = useState<ActionStatus>('idle');
  // The date and amount the warning was about; another date or amount is checked again.
  const [warned, setWarned] = useState<string | null>(null);
  const amountMinor = parseAmountToMinor(text);
  const valid = amountMinor !== null && amountMinor > 0;
  const checked = `${date} ${amountMinor ?? ''}`;
  const duplicate = warned === checked;
  const merchant = shop.trim().length === 0 ? null : shop.trim();
  const trip: ShoppingTrip = { boughtOn: datePicked ? date : null, merchant };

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
            setText(value);
            setStatus('idle');
          }}
        />
        {duplicate ? (
          <HelperText type="info" visible testID="shopping-finish-duplicate">
            {t('shopping.finish.duplicate')}
          </HelperText>
        ) : suggested.length > 0 && text === suggested ? (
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
        <WalletPicker line label={t('wallet.paidFrom')} wallets={wallets} testID="shopping-finish-wallet" />
        <Button mode="outlined" icon="calendar" contentStyle={styles.date} testID="shopping-finish-date" onPress={onPickDate}>
          {formatDate(date, language)}
        </Button>
        <Button mode="outlined" icon="line-scan" testID="shopping-finish-scan" onPress={onScan}>
          {t('shopping.finish.scan')}
        </Button>
        <Button testID="shopping-finish-skip" onPress={() => onSkip(trip)}>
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
});
