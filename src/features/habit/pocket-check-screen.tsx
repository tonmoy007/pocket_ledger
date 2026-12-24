import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Dialog, HelperText, Icon, IconButton, Portal, RadioButton, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { FormDialog } from '@/components/form-dialog';
import { SelectChip } from '@/components/select-chip';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { Category } from '@/domain/category/category';
import {
  compareCount,
  MONEY_PLACE_KINDS,
  MONEY_PLACE_NAME_MAX,
  needsRecheck,
  PARTY_NAME_MAX,
  type BackdatedOffer,
  type CheckResult,
  type ExtraChoice,
  type GapPart,
  type MoneyPlaceKind,
} from '@/domain/habit/pocket-check';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { positiveAmount } from '@/domain/recurring/bill';
import { shortDate } from '@/features/bills/bill-text';
import { categoryLabel } from '@/features/receipt/category-label';
import { useTranslation } from '@/localization/i18n';
import { HabitError, type PocketCheckStart } from '@/services/habit-service';
import { useHabitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

const LAYOUT = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);
const ENTER = FadeIn.duration(200).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

interface PlaceDraft {
  readonly id: string;
  readonly name: string;
  readonly kind: MoneyPlaceKind;
  /** Proposed by the app; created only when the count is saved. */
  readonly isNew: boolean;
}

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; start: PocketCheckStart }
  | { status: 'saved'; result: CheckResult | null; countedMinor: number; undoGroupId: string | null; undone: boolean };

type PartDialog = { kind: 'category'; category: Category } | { kind: 'lent' } | null;

const PLACE_ICON: Record<MoneyPlaceKind, string> = {
  cash: 'cash',
  bkash: 'cellphone',
  nagad: 'cellphone',
  bank: 'bank-outline',
  other: 'wallet-outline',
};

/**
 * Pocket Check (SRS §23.5.2): type what is in each money place; the app shows what went untracked
 * and offers one-tap chips. Nothing is saved until Save; the count, its entries and any loan are
 * undone together.
 */
export function PocketCheckScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useHabitService();
  const openingBalance = useSettingsStore((state) => state.openingBalance);
  const handSetIncomeDate = useSettingsStore((state) => state.nextIncomeDate);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [places, setPlaces] = useState<PlaceDraft[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [parts, setParts] = useState<GapPart[]>([]);
  const [extra, setExtra] = useState<ExtraChoice | null>(null);
  const [partDialog, setPartDialog] = useState<PartDialog>(null);
  const [placeDialog, setPlaceDialog] = useState<PlaceDraft | 'new' | null>(null);
  const [recheck, setRecheck] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = useCallback((minor: number) => formatAmount(minor, moneyFormat), [moneyFormat]);

  const load = useCallback(() => {
    service.pocketCheckStart({ handSetIncomeDate, openingBalance }).then(
      (start) => {
        const drafts: PlaceDraft[] =
          start.places.length > 0
            ? start.places.map((place) => ({ id: place.id, name: place.name, kind: place.kind, isNew: false }))
            : [
                { id: randomUUID(), name: t('pocket.place.cash'), kind: 'cash', isNew: true },
                { id: randomUUID(), name: t('pocket.place.bkash'), kind: 'bkash', isNew: true },
              ];
        setPlaces(drafts);
        setAmounts({});
        setParts([]);
        setExtra(null);
        setError(null);
        setState({ status: 'ready', start });
      },
      () => setState({ status: 'error' }),
    );
  }, [service, handSetIncomeDate, openingBalance, t]);

  useEffect(load, [load]);

  const counted = useMemo(() => {
    let total = 0;
    let any = false;
    let valid = true;
    for (const place of places) {
      const text = amounts[place.id] ?? '';
      if (text.trim() === '') continue;
      const value = parseAmountToMinor(text);
      if (value === null || value < 0) valid = false;
      else {
        total += value;
        any = true;
      }
    }
    return { total, any, valid };
  }, [places, amounts]);

  if (state.status === 'loading') return <StateView loading title={t('pocket.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('pocket.loadError')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (state.status === 'saved') {
    return (
      <SavedView
        state={state}
        money={money}
        onUndo={() => {
          if (state.undoGroupId === null) return;
          service.undo(state.undoGroupId).then(
            () => setState({ ...state, undone: true }),
            () => setError(t('pocket.undoFailed')),
          );
        }}
        onDone={() => router.back()}
        error={error}
      />
    );
  }

  const { start } = state;
  const result = counted.any && counted.valid ? compareCount(counted.total, start.expectedMinor) : null;
  const assigned = parts.reduce((sum, part) => sum + part.amountMinor, 0);
  const gap = result?.kind === 'untracked' ? result.gapMinor : 0;
  const left = Math.max(0, gap - assigned);

  const save = async (confirmedRecheck: boolean) => {
    if (result === null) return;
    const difference = result.kind === 'untracked' ? result.gapMinor : result.kind === 'extra' ? result.extraMinor : 0;
    if (!confirmedRecheck && difference > 0 && needsRecheck(difference, start.weekSpendMinor, moneyFormat.currency)) {
      setRecheck(difference);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (const place of places.filter((item) => item.isNew)) await service.addPlace({ id: place.id, name: place.name, kind: place.kind });
      const saved = await service.savePocketCheck({
        checkId: start.checkId,
        counts: places.map((place) => ({ placeId: place.id, amountMinor: parseAmountToMinor(amounts[place.id] ?? '') ?? 0 })),
        expectedMinor: start.expectedMinor,
        parts: result.kind === 'untracked' ? parts : [],
        extra: result.kind === 'extra' ? (extra ?? 'not_counted_before') : null,
        confirmedRecheck,
      });
      setState({ status: 'saved', result: saved.result, countedMinor: counted.total, undoGroupId: saved.undoGroupId, undone: false });
    } catch (cause) {
      if (cause instanceof HabitError && cause.code === 'CHANGED_ELSEWHERE') {
        setError(t('pocket.changed'));
        load();
      } else {
        setError(t('pocket.saveFailed'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScreen iosOnly style={styles.fill}>
      <ScrollView
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID="pocket-screen">
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {start.lastCheck === null ? t('pocket.intro.first') : t('pocket.intro', { date: shortDate(start.lastCheck.asOfDate, language, start.today) })}
        </Text>

        {start.offers.length > 0 ? <Offers offers={start.offers} money={money} today={start.today} onChanged={load} /> : null}

        <Card mode="contained">
          <Card.Content style={styles.card}>
            {places.map((place, index) => (
              <MotionView key={place.id} layout={LAYOUT} entering={ENTER} style={styles.placeRow}>
                <Icon source={PLACE_ICON[place.kind]} size={22} color={theme.colors.primary} />
                <TextInput
                  mode="outlined"
                  dense
                  style={styles.flex}
                  label={place.name}
                  value={amounts[place.id] ?? ''}
                  keyboardType="decimal-pad"
                  left={<TextInput.Affix text={moneyFormat.symbol} />}
                  placeholder={start.lastCounts.has(place.id) ? formatAmountForInput(start.lastCounts.get(place.id) ?? 0) : undefined}
                  autoFocus={index === 0}
                  testID={`pocket-amount-${index}`}
                  onChangeText={(value) => {
                    setAmounts((current) => ({ ...current, [place.id]: value }));
                    setParts([]);
                  }}
                />
                <IconButton
                  hitSlop={8}
                  icon="pencil-outline"
                  size={20}
                  accessibilityLabel={t('pocket.place.edit', { name: place.name })}
                  testID={`pocket-place-edit-${index}`}
                  onPress={() => setPlaceDialog(place)}
                />
              </MotionView>
            ))}
            <Button compact icon="plus" style={styles.start} testID="pocket-place-add" onPress={() => setPlaceDialog('new')}>
              {t('pocket.place.add')}
            </Button>
            {!counted.valid ? <HelperText type="error">{t('pocket.amountInvalid')}</HelperText> : null}
            <View style={styles.totalRow}>
              <Text variant="titleSmall" style={styles.flex}>
                {t('pocket.total')}
              </Text>
              <Text variant="titleMedium" style={styles.amount} testID="pocket-total">
                {money(counted.total)}
              </Text>
            </View>
          </Card.Content>
        </Card>

        {result !== null ? (
          <MotionView layout={LAYOUT} entering={ENTER} key={result.kind}>
            <ResultCard
              result={result}
              money={money}
              chips={start.chips}
              parts={parts}
              left={left}
              extra={extra}
              onChip={(category) => setPartDialog({ kind: 'category', category })}
              onLent={() => setPartDialog({ kind: 'lent' })}
              onRemovePart={(index) => setParts((current) => current.filter((_, at) => at !== index))}
              onExtra={setExtra}
            />
          </MotionView>
        ) : null}

        {error !== null ? (
          <HelperText type="error" visible testID="pocket-error">
            {error}
          </HelperText>
        ) : null}
        <ActionButton
          kind="stay"
          mode="contained"
          icon="check"
          contentStyle={styles.saveContent}
          label={t('pocket.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={error ?? undefined}
          status={busy ? 'busy' : error !== null ? 'failed' : 'idle'}
          disabled={result === null}
          testID="pocket-save"
          onPress={() => void save(false)}
        />
        <Text variant="bodySmall" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
          {t('pocket.privacy')}
        </Text>
      </ScrollView>

      <Portal>
        {partDialog !== null ? (
          <PartDialogView
            dialog={partDialog}
            left={left}
            onDismiss={() => setPartDialog(null)}
            onAdd={(part) => {
              setParts((current) => [...current, part]);
              setPartDialog(null);
            }}
          />
        ) : null}
        {placeDialog !== null ? (
          <PlaceDialogView
            place={placeDialog === 'new' ? null : placeDialog}
            onDismiss={() => setPlaceDialog(null)}
            onSave={(draft) => {
              setPlaceDialog(null);
              if (placeDialog === 'new') {
                setPlaces((current) => [...current, { ...draft, isNew: true }]);
              } else if (draft.isNew) {
                setPlaces((current) => current.map((item) => (item.id === draft.id ? draft : item)));
              } else {
                service.renamePlace(draft.id, draft.name).then(
                  () => setPlaces((current) => current.map((item) => (item.id === draft.id ? draft : item))),
                  () => setError(t('pocket.saveFailed')),
                );
              }
            }}
            onRemove={(draft) => {
              setPlaceDialog(null);
              const drop = () => {
                setPlaces((current) => current.filter((item) => item.id !== draft.id));
                setAmounts((current) => ({ ...current, [draft.id]: '' }));
              };
              if (draft.isNew) drop();
              else service.archivePlace(draft.id).then(drop, () => setError(t('pocket.saveFailed')));
            }}
            canRemove={places.length > 1}
          />
        ) : null}
        <Dialog visible={recheck !== null} onDismiss={() => setRecheck(null)} testID="pocket-recheck">
          <Dialog.Title>{t('pocket.recheck.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('pocket.recheck.body', { amount: money(recheck ?? 0) })}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button testID="pocket-recheck-again" onPress={() => setRecheck(null)}>
              {t('pocket.recheck.again')}
            </Button>
            <Button
              mode="contained"
              testID="pocket-recheck-keep"
              onPress={() => {
                setRecheck(null);
                void save(true);
              }}>
              {t('pocket.recheck.keep')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </KeyboardScreen>
  );
}

function ResultCard({
  result,
  money,
  chips,
  parts,
  left,
  extra,
  onChip,
  onLent,
  onRemovePart,
  onExtra,
}: {
  result: CheckResult;
  money: (minor: number) => string;
  chips: readonly Category[];
  parts: readonly GapPart[];
  left: number;
  extra: ExtraChoice | null;
  onChip: (category: Category) => void;
  onLent: () => void;
  onRemovePart: (index: number) => void;
  onExtra: (choice: ExtraChoice) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const fg = theme.colors.onSecondaryContainer;
  return (
    <Card mode="contained" style={{ backgroundColor: theme.colors.secondaryContainer }} testID={`pocket-result-${result.kind}`}>
      <Card.Content style={styles.card}>
        {result.kind === 'baseline' ? (
          <Text variant="bodyLarge" style={{ color: fg }}>
            {t('pocket.result.baseline')}
          </Text>
        ) : null}
        {result.kind === 'matches' ? (
          <Text variant="bodyLarge" style={{ color: fg }}>
            {t('pocket.result.matches')}
          </Text>
        ) : null}
        {result.kind === 'untracked' ? (
          <>
            <Text variant="titleMedium" style={{ color: fg }} testID="pocket-gap">
              {t('pocket.result.untracked', { amount: money(result.gapMinor) })}
            </Text>
            <Text variant="bodyMedium" style={{ color: fg }}>
              {t('pocket.result.untrackedHelp')}
            </Text>
            <View style={styles.chips}>
              {chips.map((category) => (
                <Chip key={category.id} icon={category.icon} disabled={left === 0} testID={`pocket-chip-${category.id}`} onPress={() => onChip(category)}>
                  {categoryLabel(category, t, category.name)}
                </Chip>
              ))}
              <Chip icon="account-arrow-right-outline" disabled={left === 0} testID="pocket-chip-lent" onPress={onLent}>
                {t('pocket.chip.lent')}
              </Chip>
            </View>
            {parts.map((part, index) => (
              <MotionView key={`${part.kind}-${index}`} entering={ENTER} exiting={EXIT} layout={LAYOUT} style={styles.partRow}>
                <Text variant="bodyMedium" style={[styles.flex, { color: fg }]}>
                  {part.kind === 'lent'
                    ? t('pocket.part.lent', { name: part.partyName })
                    : part.kind === 'category'
                      ? categoryLabel(chips.find((chip) => chip.id === part.categoryId) ?? { id: null, name: null, isDefault: false }, t, '')
                      : t('pocket.chip.dontKnow')}
                </Text>
                <Text variant="bodyMedium" style={[styles.amount, { color: fg }]}>
                  {money(part.amountMinor)}
                </Text>
                <IconButton hitSlop={8} icon="close" size={18} iconColor={fg} accessibilityLabel={t('common.remove')} onPress={() => onRemovePart(index)} />
              </MotionView>
            ))}
            {left > 0 ? (
              <View style={styles.partRow}>
                <Text variant="bodyMedium" style={[styles.flex, { color: fg }]}>
                  {t('pocket.part.rest')}
                </Text>
                <Text variant="bodyMedium" style={[styles.amount, { color: fg }]} testID="pocket-left">
                  {money(left)}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
        {result.kind === 'extra' ? (
          <>
            <Text variant="titleMedium" style={{ color: fg }} testID="pocket-extra">
              {t('pocket.result.extra', { amount: money(result.extraMinor) })}
            </Text>
            <RadioButton.Group value={extra ?? 'not_counted_before'} onValueChange={(value) => onExtra(value === 'income' ? 'income' : 'not_counted_before')}>
              <RadioButton.Item label={t('pocket.extra.notCounted')} value="not_counted_before" testID="pocket-extra-not-counted" />
              <RadioButton.Item label={t('pocket.extra.income')} value="income" testID="pocket-extra-income" />
            </RadioButton.Group>
          </>
        ) : null}
      </Card.Content>
    </Card>
  );
}

function PartDialogView({ dialog, left, onDismiss, onAdd }: { dialog: Exclude<PartDialog, null>; left: number; onDismiss: () => void; onAdd: (part: GapPart) => void }) {
  const { t, moneyFormat } = useTranslation();
  const [text, setText] = useState(formatAmountForInput(left));
  const [name, setName] = useState('');
  const amount = positiveAmount(parseAmountToMinor(text));
  const tooMuch = amount !== null && amount > left;
  const valid = amount !== null && !tooMuch && (dialog.kind !== 'lent' || name.trim().length > 0);
  const add = () => {
    if (!valid || amount === null) return;
    onAdd(dialog.kind === 'lent' ? { kind: 'lent', partyName: name.trim(), amountMinor: amount } : { kind: 'category', categoryId: dialog.category.id, amountMinor: amount });
  };
  return (
    <FormDialog visible onDismiss={onDismiss} testID="pocket-part-dialog">
      <Dialog.Title>{dialog.kind === 'lent' ? t('pocket.chip.lent') : categoryLabel(dialog.category, t, dialog.category.name)}</Dialog.Title>
      <Dialog.Content style={styles.card}>
        {dialog.kind === 'lent' ? (
          <TextInput
            mode="outlined"
            label={t('pocket.lent.name')}
            value={name}
            maxLength={PARTY_NAME_MAX}
            autoFocus
            testID="pocket-lent-name"
            onChangeText={setName}
          />
        ) : null}
        <TextInput
          mode="outlined"
          label={t('entry.amount')}
          value={text}
          keyboardType="decimal-pad"
          autoFocus={dialog.kind !== 'lent'}
          left={<TextInput.Affix text={moneyFormat.symbol} />}
          testID="pocket-part-amount"
          onChangeText={setText}
          onSubmitEditing={add}
        />
        <HelperText type={tooMuch ? 'error' : 'info'} visible>
          {tooMuch ? t('pocket.part.tooMuch', { amount: formatAmount(left, moneyFormat) }) : t('pocket.part.hint', { amount: formatAmount(left, moneyFormat) })}
        </HelperText>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button mode="contained" disabled={!valid} testID="pocket-part-add" onPress={add}>
          {t('pocket.part.add')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

function PlaceDialogView({
  place,
  canRemove,
  onDismiss,
  onSave,
  onRemove,
}: {
  place: PlaceDraft | null;
  canRemove: boolean;
  onDismiss: () => void;
  onSave: (draft: PlaceDraft) => void;
  onRemove: (draft: PlaceDraft) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(place?.name ?? '');
  const [kind, setKind] = useState<MoneyPlaceKind>(place?.kind ?? 'other');
  const clean = name.trim();
  return (
    <FormDialog visible onDismiss={onDismiss} testID="pocket-place-dialog">
      <Dialog.Title>{t(place === null ? 'pocket.place.add' : 'pocket.place.editTitle')}</Dialog.Title>
      <Dialog.Content style={styles.card}>
        <TextInput mode="outlined" label={t('pocket.place.name')} value={name} maxLength={MONEY_PLACE_NAME_MAX} autoFocus testID="pocket-place-name" onChangeText={setName} />
        {place === null ? (
          <View style={styles.chips}>
            {MONEY_PLACE_KINDS.map((option) => (
              <SelectChip key={option} selected={kind === option} icon={PLACE_ICON[option]} onPress={() => setKind(option)}>
                {t(`pocket.kind.${option}`)}
              </SelectChip>
            ))}
          </View>
        ) : null}
      </Dialog.Content>
      <Dialog.Actions>
        {place !== null && canRemove ? (
          <Button testID="pocket-place-remove" onPress={() => onRemove(place)}>
            {t('pocket.place.remove')}
          </Button>
        ) : null}
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button
          mode="contained"
          disabled={clean.length === 0}
          testID="pocket-place-save"
          onPress={() => onSave({ id: place?.id ?? randomUUID(), name: clean, kind, isNew: place?.isNew ?? true })}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

/** "Entered later for a counted week": each offered against that week's untracked amount (SRS §23.3). */
function Offers({ offers, money, today, onChanged }: { offers: readonly BackdatedOffer[]; money: (minor: number) => string; today: string; onChanged: () => void }) {
  const { t, language } = useTranslation();
  const service = useHabitService();
  return (
    <Card mode="outlined" testID="pocket-offers">
      <Card.Content style={styles.card}>
        <Text variant="titleSmall">{t('pocket.offers.title')}</Text>
        {offers.map((offer) => (
          <View key={offer.transactionId} style={styles.offer}>
            <Text variant="bodyMedium">
              {t('pocket.offers.body', {
                amount: money(offer.amountMinor),
                date: shortDate(offer.date, language, today),
                reduce: money(offer.reduceByMinor),
              })}
            </Text>
            <View style={styles.offerActions}>
              <Button compact onPress={() => service.dismissOffer(offer.transactionId).then(onChanged, () => undefined)}>
                {t('common.no')}
              </Button>
              <Button compact mode="contained-tonal" testID="pocket-offer-yes" onPress={() => service.applyOffer(offer).then(onChanged, onChanged)}>
                {t('common.yes')}
              </Button>
            </View>
          </View>
        ))}
      </Card.Content>
    </Card>
  );
}

function SavedView({
  state,
  money,
  onUndo,
  onDone,
  error,
}: {
  state: Extract<State, { status: 'saved' }>;
  money: (minor: number) => string;
  onUndo: () => void;
  onDone: () => void;
  error: string | null;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={[styles.saved, { backgroundColor: theme.colors.background }]} testID="pocket-saved">
      <MotionView entering={ENTER} style={styles.savedInner}>
        <Icon source={state.undone ? 'undo' : 'check-circle-outline'} size={56} color={theme.colors.primary} />
        <Text variant="headlineSmall" style={styles.center}>
          {t(state.undone ? 'pocket.saved.undone' : 'pocket.saved.title')}
        </Text>
        {!state.undone ? (
          <Text variant="bodyLarge" style={styles.center}>
            {t('pocket.saved.onHand', { amount: money(state.countedMinor) })}
          </Text>
        ) : null}
        {error !== null ? <HelperText type="error">{error}</HelperText> : null}
        <View style={styles.offerActions}>
          {!state.undone && state.undoGroupId !== null ? (
            <Button icon="undo" testID="pocket-undo" onPress={onUndo}>
              {t('common.undo')}
            </Button>
          ) : null}
          <Button mode="contained" testID="pocket-done" onPress={onDone}>
            {t('common.done')}
          </Button>
        </View>
      </MotionView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  card: {
    gap: 10,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 4,
  },
  start: {
    alignSelf: 'flex-start',
  },
  flex: {
    flex: 1,
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  partRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
  },
  saveContent: {
    paddingVertical: 6,
  },
  center: {
    textAlign: 'center',
  },
  offer: {
    gap: 4,
  },
  offerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  saved: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  savedInner: {
    alignItems: 'center',
    gap: 12,
  },
});
