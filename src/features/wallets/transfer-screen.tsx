import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { DatePicker } from '@/components/date-picker';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { SelectChip } from '@/components/select-chip';
import { StateView } from '@/components/state-view';
import { isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { countsAfter, TRANSFER_NOTE_MAX } from '@/domain/habit/wallets';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { positiveAmount } from '@/domain/recurring/bill';
import { formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { WalletError, type TransferStart, type WalletLine } from '@/services/wallet-service';
import { useWalletService } from '@/services/use-services';
import { useToastStore } from '@/stores/toast-store';
import { systemClock, toUtcTimestamp } from '@/utils/clock';

import { WALLET_ICON } from './wallet-icon';

interface TransferParams {
  /** A saved move to change; without it a new one is made. */
  readonly id?: string;
  readonly from?: string;
  readonly to?: string;
  readonly amount?: string;
  readonly charge?: string;
  readonly date?: string;
  [key: string]: string | string[] | undefined;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; start: TransferStart };

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined);

/**
 * "Move money" between the user's own wallets (D-266): cash out, a bank deposit, topping up bKash.
 * It changes two balances and nothing else; what was charged for it is saved as an expense.
 */
export function TransferScreen() {
  const params = useLocalSearchParams<TransferParams>();
  const { t } = useTranslation();
  const service = useWalletService();
  const [state, setState] = useState<State>({ status: 'loading' });
  const transferId = one(params.id) ?? null;

  const load = useCallback(() => {
    service.transferStart(transferId).then(
      (start) => setState({ status: 'ready', start }),
      () => setState({ status: 'error' }),
    );
  }, [service, transferId]);
  useEffect(load, [load]);

  if (state.status === 'loading') return <StateView loading title={t('wallet.move')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('wallet.move.loadError')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (state.start.wallets.length < 2) return <NeedsTwo />;
  return <TransferForm start={state.start} params={params} />;
}

/** One wallet is nothing to move between: say so and take the user where wallets are made. */
function NeedsTwo() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <StateView
      icon="wallet-outline"
      title={t('wallet.move.needsTwo')}
      body={t('wallet.move.needsTwo.body')}
      testID="transfer-needs-two"
      action={
        <Button mode="contained" onPress={() => router.replace('/plan')}>
          {t('wallet.move.needsTwo.action')}
        </Button>
      }
    />
  );
}

function TransferForm({ start, params }: { start: TransferStart; params: TransferParams }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const service = useWalletService();
  const toast = useToastStore((store) => store.show);
  const { existing, wallets, today } = start;
  const offered = (id: string | undefined) => (wallets.some((line) => line.place.id === id) ? (id ?? null) : null);
  const [ids] = useState(() => ({ id: existing?.id ?? randomUUID(), charge: randomUUID() }));
  const [from, setFrom] = useState<string | null>(() => existing?.fromPlaceId ?? offered(one(params.from)));
  const [to, setTo] = useState<string | null>(() => {
    const given = existing?.toPlaceId ?? offered(one(params.to));
    // With two wallets and one known, the other is the only answer.
    const others = wallets.filter((line) => line.place.id !== from);
    return given ?? (from !== null && others.length === 1 ? (others[0]?.place.id ?? null) : null);
  });
  const [amount, setAmount] = useState(() => (existing === null ? (one(params.amount) ?? '').slice(0, 16) : formatAmountForInput(existing.amountMinor)));
  const [charge, setCharge] = useState(() => (existing === null ? (one(params.charge) ?? '').slice(0, 16) : ''));
  const [date, setDate] = useState<LocalDate>(() => {
    const given = existing?.date ?? one(params.date);
    return given !== undefined && isValidLocalDate(given) && given <= today ? given : today;
  });
  const [note, setNote] = useState(existing?.note ?? '');
  const [picking, setPicking] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  // What the "already there" warning was about: a change to the form is checked again.
  const [warned, setWarned] = useState<string | null>(null);

  const amountMinor = positiveAmount(parseAmountToMinor(amount));
  const chargeMinor = charge.trim().length === 0 ? null : positiveAmount(parseAmountToMinor(charge));
  const chargeOk = charge.trim().length === 0 || chargeMinor !== null;
  const checked = `${from ?? ''} ${to ?? ''} ${amountMinor ?? ''} ${date}`;
  const duplicate = warned === checked;
  // The same rule the balances use: what the last count already covers changes nothing.
  const covered = start.anchor !== null && !countsAfter({ date, createdAt: existing === null ? toUtcTimestamp(systemClock()) : '' }, start.anchor, today);

  const undoToast = (message: string, groupId: string | null) =>
    toast({
      message,
      tone: 'neutral',
      ...(groupId === null
        ? {}
        : {
            action: {
              label: t('common.undo'),
              testID: 'transfer-undo',
              onPress: () =>
                void service.undo(groupId).then(
                  () => toast({ message: t('bills.done.undone'), tone: 'neutral' }),
                  () => toast({ message: t('pocket.undoFailed'), tone: 'error' }),
                ),
            },
          }),
    });

  const fail = (caught: unknown) => {
    const code = caught instanceof WalletError ? caught.code : null;
    setError(code === 'CHANGED_ELSEWHERE' || code === 'NOT_FOUND' ? 'wallet.move.changed' : 'wallet.saveFailed');
  };

  const save = async () => {
    setShowErrors(true);
    if (from === null || to === null || from === to || amountMinor === null || !chargeOk) return;
    setBusy('save');
    setError(null);
    try {
      if (existing === null && !duplicate && (await service.hasSimilarTransfer({ fromPlaceId: from, toPlaceId: to, amountMinor, date }))) {
        setWarned(checked);
        return;
      }
      const { undoGroupId } = await service.saveTransfer({
        id: ids.id,
        fromPlaceId: from,
        toPlaceId: to,
        amountMinor,
        date,
        note: note.length === 0 ? null : note,
        charge: existing !== null || chargeMinor === null ? null : { transactionId: ids.charge, amountMinor: chargeMinor, description: t('wallet.move.chargeEntry') },
        expectedUpdatedAt: existing?.updatedAt ?? null,
      });
      const name = wallets.find((line) => line.place.id === to)?.place.name ?? '';
      undoToast(t('wallet.move.done', { amount: formatAmount(amountMinor, moneyFormat), wallet: name }), undoGroupId);
      router.back();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (existing === null) return;
    setBusy('delete');
    setError(null);
    try {
      const { undoGroupId } = await service.deleteTransfer(existing.id, existing.updatedAt);
      undoToast(t('wallet.move.deleted'), undoGroupId);
      router.back();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="transfer-screen">
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('wallet.move.intro')}
        </Text>
        <WalletRadio
          label={t('wallet.move.from')}
          wallets={wallets}
          value={from}
          testID="transfer-from"
          onPick={(id) => {
            setFrom(id);
            // Picking the same wallet on both sides swaps them, which is what was meant.
            if (id === to) setTo(from);
          }}
        />
        <WalletRadio
          label={t('wallet.move.to')}
          wallets={wallets}
          value={to}
          testID="transfer-to"
          onPick={(id) => {
            setTo(id);
            if (id === from) setFrom(to);
          }}
        />
        {showErrors && (from === null || to === null) ? <HelperText type="error">{t('wallet.move.pickBoth')}</HelperText> : null}
        <View>
          <TextInput
            mode="outlined"
            label={t('entry.amount')}
            value={amount}
            keyboardType="decimal-pad"
            left={<TextInput.Affix text={moneyFormat.symbol} />}
            error={showErrors && amountMinor === null}
            testID="transfer-amount"
            onChangeText={setAmount}
          />
          {showErrors && amountMinor === null ? <HelperText type="error">{t('entry.amount.invalid')}</HelperText> : null}
        </View>
        {existing === null ? (
          <View>
            <TextInput
              mode="outlined"
              dense
              label={t('wallet.move.charge')}
              value={charge}
              keyboardType="decimal-pad"
              left={<TextInput.Affix text={moneyFormat.symbol} />}
              error={!chargeOk}
              testID="transfer-charge"
              onChangeText={setCharge}
            />
            <HelperText type={chargeOk ? 'info' : 'error'}>{t(chargeOk ? 'wallet.move.charge.help' : 'entry.amount.invalid')}</HelperText>
          </View>
        ) : null}
        <View>
          <Button
            mode="outlined"
            icon="calendar"
            contentStyle={styles.date}
            accessibilityLabel={`${t('entry.date')}: ${formatDate(date, language)}`}
            testID="transfer-date"
            onPress={() => setPicking(true)}>
            {formatDate(date, language)}
          </Button>
          {covered ? (
            <HelperText type="info" testID="transfer-covered">
              {t('wallet.move.covered')}
            </HelperText>
          ) : null}
        </View>
        <TextInput mode="outlined" dense label={t('entry.notes')} value={note} maxLength={TRANSFER_NOTE_MAX} testID="transfer-note" onChangeText={setNote} />
        <DatePicker
          visible={picking}
          value={date}
          max={today}
          onDismiss={() => setPicking(false)}
          onPick={(day) => {
            setPicking(false);
            setDate(day);
          }}
        />
      </ScrollView>
      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {duplicate ? (
          <HelperText type="info" testID="transfer-duplicate">
            {t('wallet.move.duplicate')}
          </HelperText>
        ) : null}
        {error !== null ? (
          <HelperText type="error" testID="transfer-error">
            {t(error)}
          </HelperText>
        ) : null}
        <View style={styles.actions}>
          {existing !== null ? (
            <ActionButton
              kind="remove"
              mode="outlined"
              icon="delete-outline"
              danger
              style={styles.flex}
              label={t('detail.delete')}
              busyLabel={t('action.deleting')}
              status={busy === 'delete' ? 'busy' : 'idle'}
              disabled={busy === 'save'}
              testID="transfer-delete"
              onPress={() => void remove()}
            />
          ) : null}
          <ActionButton
            kind="leave"
            icon="swap-horizontal"
            style={styles.flex}
            label={t(duplicate ? 'shopping.finish.saveAnyway' : existing === null ? 'wallet.move.save' : 'common.save')}
            busyLabel={t('action.saving')}
            failedLabel={t('action.saveFailed')}
            reason={error === null ? undefined : t(error)}
            status={busy === 'save' ? 'busy' : error !== null ? 'failed' : 'idle'}
            disabled={busy === 'delete'}
            testID="transfer-save"
            onPress={() => void save()}
          />
        </View>
      </Surface>
    </KeyboardScreen>
  );
}

function WalletRadio({ label, wallets, value, testID, onPick }: { label: string; wallets: readonly WalletLine[]; value: string | null; testID: string; onPick: (id: string) => void }) {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const balance = wallets.find((line) => line.place.id === value)?.balance;
  return (
    <View style={styles.field}>
      <Text variant="titleSmall">{label}</Text>
      <View style={styles.chips}>
        {wallets.map(({ place }, index) => (
          <SelectChip
            key={place.id}
            mode="outlined"
            icon={WALLET_ICON[place.kind]}
            selected={place.id === value}
            accessibilityState={{ selected: place.id === value }}
            testID={`${testID}-${index}`}
            onPress={() => onPick(place.id)}>
            {place.name}
          </SelectChip>
        ))}
      </View>
      {balance?.kind === 'counted' ? (
        <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID={`${testID}-balance`}>
          {t('wallet.balanceNow', { amount: formatAmount(balance.balanceMinor, moneyFormat) })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 18 },
  field: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  date: { justifyContent: 'flex-start', minHeight: 48 },
  tabular: { fontVariant: ['tabular-nums'] },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
  actions: { flexDirection: 'row', gap: 12 },
});
