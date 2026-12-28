import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, HelperText, SegmentedButtons, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SelectChip } from '@/components/select-chip';
import { ActionButton } from '@/components/action-button';
import { DatePicker } from '@/components/date-picker';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { HAND_IOU_KINDS, IOU_NOTE_MAX, PARTY_NAME_MAX, type HandIouKind } from '@/domain/habit/baki';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import { formatAmount, parseAmountToMinor } from '@/domain/money/money';
import { normalizeCategoryName } from '@/domain/category/category';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { formatDate } from '@/localization/format';
import { useWalletChoice } from '@/features/wallets/use-wallet-choice';
import { WalletPicker } from '@/features/wallets/wallet-picker';
import { useTranslation } from '@/localization/i18n';
import { LoopError } from '@/services/loop-service';
import { useLoopService } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

import { useLoaded } from './use-loaded';

function pickKind(value: string | string[] | undefined): HandIouKind {
  const raw = Array.isArray(value) ? value[0] : value;
  return HAND_IOU_KINDS.find((kind) => kind === raw) ?? 'lent';
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/**
 * Records money lent or borrowed, or a repayment (Baki Khata, SRS §23.5.7). Names are typed; the
 * app reads no contacts. Opened from Baki Khata, from a person's page, or from the entry form's
 * "Lent" and "Borrowed" choices with the amount carried over.
 */
export function BakiEntryScreen() {
  const params = useLocalSearchParams<{ kind?: string; amount?: string; partyId?: string }>();
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const loop = useLoopService();
  const today = useMemo(() => toLocalDate(systemClock()), []);
  const [id] = useState(() => randomUUID());
  const [kind, setKind] = useState<HandIouKind>(() => pickKind(params.kind));
  const [partyId, setPartyId] = useState<string | null>(() => (one(params.partyId).length > 0 ? one(params.partyId) : null));
  const [name, setName] = useState('');
  const [amount, setAmount] = useState(() => one(params.amount));
  const [date, setDate] = useState(today);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const incoming = kind === 'borrowed' || kind === 'repaid_to_me';
  const wallets = useWalletChoice(incoming ? 'income' : 'expense');
  const load = useCallback(() => loop.baki(), [loop]);
  const { state } = useLoaded(load);

  const parties = state.status === 'ready' ? state.value.balances : [];
  const chosen = parties.find((balance) => balance.party.id === partyId) ?? null;
  const repayment = kind === 'repaid_to_me' || kind === 'repaid_by_me';
  const amountMinor = parseAmountToMinor(amount);
  const amountOk = amountMinor !== null && amountMinor > 0;
  const nameOk = partyId !== null || normalizeCategoryName(name).length > 0;
  const typed = normalizeCategoryName(name).toLocaleLowerCase('en');
  // With nothing typed, the people already in the notebook.
  const matches = parties.filter((balance) => balance.party.name.toLocaleLowerCase('en').includes(typed)).slice(0, 4);
  const open = chosen === null ? null : kind === 'repaid_to_me' ? chosen.owesMe.openMinor : kind === 'repaid_by_me' ? chosen.iOwe.openMinor : null;

  const save = async () => {
    setShowErrors(true);
    if (!amountOk || !nameOk || amountMinor === null) return;
    setSaving(true);
    setError(null);
    try {
      await loop.recordIou({ id, kind, partyId, partyName: partyId === null ? name : null, partyKind: 'person', amountMinor, date, note: note.length === 0 ? null : note, moneyPlaceId: wallets.value });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      // From a person's page, back to it; from the entry form or the list, to Baki Khata itself.
      if (one(params.partyId).length > 0) router.back();
      else router.dismissTo('/baki');
    } catch (caught) {
      setError(t(caught instanceof LoopError && (caught.code === 'NOTHING_OPEN' || caught.code === 'MORE_THAN_OPEN') ? `baki.error.${caught.code}` : 'baki.error.save'));
    } finally {
      setSaving(false);
    }
  };

  const kinds: { value: HandIouKind; label: string; icon: string }[] = repayment
    ? [
        { value: 'repaid_to_me', label: t('baki.kind.repaid_to_me'), icon: 'arrow-bottom-left' },
        { value: 'repaid_by_me', label: t('baki.kind.repaid_by_me'), icon: 'arrow-top-right' },
      ]
    : [
        { value: 'lent', label: t('baki.kind.lent'), icon: 'arrow-top-right' },
        { value: 'borrowed', label: t('baki.kind.borrowed'), icon: 'arrow-bottom-left' },
      ];

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="baki-entry-screen">
        <SegmentedButtons
          value={kind}
          onValueChange={(value) => {
            const next = HAND_IOU_KINDS.find((item) => item === value);
            if (next !== undefined) setKind(next);
          }}
          buttons={kinds.map((item) => ({ value: item.value, label: item.label, icon: item.icon, testID: `baki-kind-${item.value}` }))}
        />
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t(`baki.kindHelp.${kind}`)}
        </Text>

        <View style={styles.section}>
          {chosen !== null ? (
            <Chip icon="account" onClose={() => setPartyId(null)} testID="baki-entry-party">
              {chosen.party.name}
            </Chip>
          ) : (
            <>
              <TextInput
                mode="outlined"
                label={t('baki.entry.name')}
                value={name}
                maxLength={PARTY_NAME_MAX}
                autoFocus={one(params.amount).length > 0}
                error={showErrors && !nameOk}
                testID="baki-entry-name"
                onChangeText={setName}
              />
              {matches.length > 0 ? (
                <View style={styles.chips}>
                  {matches.map((balance) => (
                    <Chip key={balance.party.id} icon="account-outline" testID={`baki-entry-match-${balance.party.id}`} onPress={() => setPartyId(balance.party.id)}>
                      {balance.party.name}
                    </Chip>
                  ))}
                </View>
              ) : null}
              {showErrors && !nameOk ? <HelperText type="error">{t('baki.entry.nameNeeded')}</HelperText> : null}
            </>
          )}
        </View>

        <View style={styles.section}>
          <TextInput
            mode="outlined"
            label={t('baki.entry.amount')}
            value={amount}
            keyboardType="decimal-pad"
            left={<TextInput.Affix text={moneyFormat.symbol} />}
            error={showErrors && !amountOk}
            testID="baki-entry-amount"
            onChangeText={setAmount}
          />
          {open !== null && open > 0 ? (
            <View style={styles.chips}>
              <Chip icon="equal" testID="baki-entry-all" onPress={() => setAmount(amountInputText(open))}>
                {t('baki.entry.all', { amount: formatAmount(open, moneyFormat) })}
              </Chip>
            </View>
          ) : null}
          {showErrors && !amountOk ? <HelperText type="error">{t('entry.amount.invalid')}</HelperText> : null}
        </View>

        <WalletPicker label={t(incoming ? 'wallet.receivedIn' : 'wallet.paidFrom')} wallets={wallets} testID="baki-wallet" />

        <View style={styles.chips}>
          {[
            { value: today, label: t('entry.date.today'), testID: 'baki-entry-today' },
            { value: addDays(today, -1), label: t('entry.date.yesterday'), testID: 'baki-entry-yesterday' },
          ].map((option) => (
            <SelectChip key={option.testID} selected={date === option.value} icon={date === option.value ? 'check' : 'calendar'} testID={option.testID} onPress={() => setDate(option.value)}>
              {option.label}
            </SelectChip>
          ))}
        </View>
        <Button
          mode="outlined"
          icon="calendar"
          contentStyle={styles.dateButton}
          accessibilityLabel={`${t('entry.date')}: ${formatDate(date, language)}`}
          testID="baki-entry-date"
          onPress={() => setPicking(true)}>
          {formatDate(date, language)}
        </Button>
        <DatePicker
          visible={picking}
          value={date}
          max={today}
          onDismiss={() => setPicking(false)}
          onPick={(value) => {
            setPicking(false);
            setDate(value);
          }}
        />

        <TextInput mode="outlined" dense label={t('baki.entry.note')} value={note} maxLength={IOU_NOTE_MAX} testID="baki-entry-note" onChangeText={setNote} />
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('baki.entry.privacy')}
        </Text>
      </ScrollView>
      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {error !== null ? (
          <HelperText type="error" testID="baki-entry-error">
            {error}
          </HelperText>
        ) : null}
        <ActionButton
          kind="leave"
          icon="content-save"
          label={t('baki.entry.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={error ?? undefined}
          status={saving ? 'busy' : error !== null ? 'failed' : 'idle'}
          contentStyle={styles.save}
          testID="baki-entry-save"
          onPress={() => void save()}
        />
      </Surface>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 16 },
  section: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dateButton: { justifyContent: 'flex-start' },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
  save: { minHeight: 52 },
});
