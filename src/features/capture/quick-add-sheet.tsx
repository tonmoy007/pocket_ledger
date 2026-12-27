import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button, HelperText, IconButton, SegmentedButtons, Text } from 'react-native-paper';
import { withTiming, type EntryExitAnimationFunction } from 'react-native-reanimated';

import { SelectChip } from '@/components/select-chip';
import { ActionButton } from '@/components/action-button';
import { BottomSheet } from '@/components/bottom-sheet';
import { MotionView } from '@/components/motion-view';
import type { Category } from '@/domain/category/category';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount, formatAmountForInput } from '@/domain/money/money';
import { toQuickAddInput, type QuickAddItem } from '@/domain/quick-add/quick-add';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { KEYPAD_KEYS, keypadDisplay, keypadMinor, pressKey, type KeypadKey } from '@/domain/transaction/keypad';
import type { TransactionType } from '@/domain/transaction/transaction';
import { PressableScale } from '@/features/dashboard/motion';
import { categoryLabel } from '@/features/receipt/category-label';
import { useWalletChoice } from '@/features/wallets/use-wallet-choice';
import { WalletPicker } from '@/features/wallets/wallet-picker';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useLedgerService, useTransactionServices, useWorkflowRunner } from '@/services/use-services';
import { useCaptureStore } from '@/stores/capture-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useToastStore } from '@/stores/toast-store';
import { EASE_OUT } from '@/theme/easing';
import { DURATION } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';
import { systemClock } from '@/utils/clock';

/** How many categories the sheet offers as chips; the rest are in the full form. */
const CHIP_COUNT = 6;

/** A digit slides up 6 points and fades in (docs/ui-rules.md §5). */
const digitIn: EntryExitAnimationFunction = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 6 }] },
    animations: {
      opacity: withTiming(1, { duration: DURATION.digit, easing: EASE_OUT }),
      transform: [{ translateY: withTiming(0, { duration: DURATION.digit, easing: EASE_OUT }) }],
    },
  };
};

type Categories = { readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly list: readonly Category[] };

/** Below this window height (dp) the keys are 48 dp, still a full touch target. */
const SHORT_WINDOW = 700;

/**
 * Quick add (docs/ui-rules.md §5): amount on a keypad, one of the most used categories, Save.
 * Dated today. Saved through the same service as the full form, which is one tap away with the
 * amount and category carried over. Nothing shows as saved before the write succeeds; the toast
 * then offers Undo, which deletes the entry with the usual action log (D-48).
 */
export function QuickAddSheet() {
  const view = useCaptureStore((state) => state.view);
  const close = useCaptureStore((state) => state.close);
  const items = useSettingsStore((state) => state.quickAddItems);
  const visible = view.kind === 'quick-add';
  const initialType: TransactionType = view.kind === 'quick-add' ? view.type : 'expense';
  const presetId = view.kind === 'quick-add' ? view.presetId : undefined;
  const preset = presetId === undefined ? undefined : items.find((item) => item.id === presetId);
  return (
    <BottomSheet visible={visible} onDismiss={close} testID="quick-add-sheet">
      {visible ? <QuickAddBody key={`${initialType}-${preset?.id ?? 'custom'}`} initialType={initialType} preset={preset} /> : null}
    </BottomSheet>
  );
}

function QuickAddBody({ initialType, preset }: { initialType: TransactionType; preset?: QuickAddItem }) {
  const { t, language, moneyFormat } = useTranslation();
  const colors = useAppColors();
  const router = useRouter();
  const ledger = useLedgerService();
  const { transactions, newId } = useTransactionServices();
  const workflows = useWorkflowRunner();
  const close = useCaptureStore((state) => state.close);
  const openCapture = useCaptureStore((state) => state.openCapture);
  const ledgerChanged = useCaptureStore((state) => state.ledgerChanged);
  const [type, setType] = useState<TransactionType>(preset?.type ?? initialType);
  const [amount, setAmount] = useState(preset === undefined ? '' : amountInputText(preset.defaultAmountMinor));
  const wallets = useWalletChoice(type);
  const [categories, setCategories] = useState<Categories>({ status: 'loading' });
  const [categoryId, setCategoryId] = useState<string | null>(preset?.categoryId ?? null);
  const [saving, setSaving] = useState(false);
  const [duplicateSeen, setDuplicateSeen] = useState(false);
  const [error, setError] = useState(false);
  const id = useMemo(() => newId(), [newId]);
  const today = toLocalDate(systemClock());
  const presetCategoryId = preset?.categoryId;

  useEffect(() => {
    let cancelled = false;
    ledger.rankCategories(type).then(
      (list) => {
        if (cancelled) return;
        setCategories({ status: 'ready', list });
        setCategoryId((current) => {
          if (presetCategoryId !== undefined) {
            return list.some((category) => category.id === presetCategoryId) ? presetCategoryId : current;
          }
          return current !== null && list.some((category) => category.id === current) ? current : (list[0]?.id ?? null);
        });
      },
      () => {
        if (!cancelled) setCategories({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, type, presetCategoryId]);

  const short = useWindowDimensions().height < SHORT_WINDOW;
  // Its chips may be scrolled out of view on a short screen, so the line above the amount names it.
  const wallet = wallets.places.find((place) => place.id === wallets.value);
  const minor = keypadMinor(amount);
  const chips = categories.status === 'ready' ? categories.list.slice(0, CHIP_COUNT) : [];
  const picked = categories.status === 'ready' ? categories.list.find((category) => category.id === categoryId) : undefined;
  const pickedName = picked === undefined ? '' : categoryLabel(picked, t, picked.name);
  const tone = type === 'expense' ? colors.expense : colors.income;
  const presetMissing = preset !== undefined && categories.status === 'ready' && picked === undefined;
  const canSave = minor !== null && (preset !== undefined ? picked !== undefined : categoryId !== null) && !saving;

  const press = (key: KeypadKey) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setAmount((current) => pressKey(current, key));
    setDuplicateSeen(false);
    setError(false);
  };

  const undo = async (entryId: string) => {
    try {
      const entry = await ledger.getTransaction(entryId);
      if (entry === null) throw new Error('gone');
      await transactions.delete(entryId, entry.updatedAt);
      ledgerChanged();
      useToastStore.getState().show({ message: t('quick.add.undone'), tone: 'neutral' });
    } catch {
      useToastStore.getState().show({ message: t('quick.add.undoFailed'), tone: 'error' });
    }
  };

  const openDetails = () => {
    close();
    router.push({
      pathname: '/transaction/new',
      params: {
        ...(minor === null ? {} : { amount: formatAmountForInput(minor) }),
        ...(categoryId === null ? {} : { categoryId }),
        ...(wallets.value === null ? {} : { moneyPlaceId: wallets.value }),
        ...(preset === undefined
          ? {}
          : {
              type: preset.type,
              merchant: preset.name,
              ...(preset.description === null ? {} : { description: preset.description }),
              ...(preset.notes === null ? {} : { notes: preset.notes }),
              ...(preset.sphere === undefined ? {} : { sphere: preset.sphere }),
            }),
      },
    });
  };

  const save = async () => {
    const input =
      preset !== undefined
        ? picked === undefined
          ? null
          : toQuickAddInput(preset, minor ?? 0, today, id)
        : categoryId === null || minor === null
          ? null
          : { id, type, amountMinor: minor, categoryId, transactionDate: today, merchant: null, description: null, notes: null };
    if (input === null || minor === null) return;
    setSaving(true);
    setError(false);
    try {
      if (!duplicateSeen) {
        const matches = await transactions.findPossibleDuplicates(today, minor, type);
        if (matches.length > 0) {
          setDuplicateSeen(true);
          return;
        }
      }
      await transactions.addManual({ ...input, moneyPlaceId: wallets.value });
      if (type === 'income') {
        workflows.runAll('salary_day', 'income_logged', [async () => ({ entry: id }), async () => undefined]).catch(() => undefined);
      }
      ledgerChanged();
      close();
      const shown = formatAmount(minor, moneyFormat);
      useToastStore.getState().show({
        message: t(type === 'expense' ? 'quick.add.saved.expense' : 'quick.add.saved.income', { amount: shown, category: pickedName }),
        tone: type,
        action: { label: t('common.undo'), onPress: () => void undo(id) },
      });
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const display = keypadDisplay(amount, language);

  return (
    <View style={styles.body} testID="quick-add">
      <View style={styles.top}>
        <IconButton hitSlop={8} icon="arrow-left" accessibilityLabel={t('quick.add.back')} testID="quick-add-back" onPress={openCapture} />
        {preset === undefined ? (
          <SegmentedButtons
            style={styles.flex}
            density="small"
            value={type}
            onValueChange={(value) => {
              if ((value === 'expense' || value === 'income') && value !== type) {
                setCategories({ status: 'loading' });
                setType(value);
                setDuplicateSeen(false);
              }
            }}
            buttons={[
              { value: 'expense', label: t('home.expenses'), testID: 'quick-add-type-expense' },
              { value: 'income', label: t('home.income'), testID: 'quick-add-type-income' },
            ]}
          />
        ) : (
          <>
            <View style={styles.flex}>
              <Text variant="titleMedium" numberOfLines={1} testID="quick-add-preset-name">
                {preset.name}
              </Text>
              <Text variant="bodySmall" numberOfLines={1} style={{ color: colors.onSurfaceVariant }} testID="quick-add-preset-summary">
                {t(type === 'expense' ? 'transactions.type.expense' : 'transactions.type.income')}
                {pickedName.length > 0 ? ` · ${pickedName}` : presetMissing ? ` · ${t('quick.add.preset.missingCategory')}` : ''}
              </Text>
            </View>
            <IconButton
              hitSlop={8}
              size={20}
              icon="pencil-outline"
              accessibilityLabel={t('quick.add.details')}
              testID="quick-add-details"
              onPress={openDetails}
            />
          </>
        )}
      </View>

      <View style={styles.amountBlock} accessible accessibilityLabel={minor === null ? t('quick.add.placeholder') : formatAmount(minor, moneyFormat)} accessibilityLiveRegion="polite">
        <Text variant="labelLarge" style={{ color: colors.onSurfaceVariant }}>
          {t(type === 'expense' ? 'quick.add.title.expense' : 'quick.add.title.income')}
          {pickedName.length > 0 ? ` · ${pickedName}` : ''}
          {short && wallet !== undefined ? ` · ${wallet.name}` : ''}
        </Text>
        <View style={styles.amountRow} testID="quick-add-amount">
          <Text variant="headlineMedium" style={[styles.symbol, { color: tone }]}>
            {moneyFormat.symbol}
          </Text>
          {display.split('').map((char, index) => (
            <MotionView key={`${index}-${char}`} entering={digitIn}>
              <Text variant="displayMedium" style={[styles.digits, { color: amount.length === 0 ? colors.outline : tone }]}>
                {char}
              </Text>
            </MotionView>
          ))}
        </View>
        <Text variant="bodySmall" style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
          {t('quick.add.today', { date: formatDate(today, language) })}
        </Text>
      </View>

      {/* On a short screen this part scrolls, so the keypad and Save are always in view. */}
      <ScrollView style={styles.choices} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {preset !== undefined ? (
          categories.status === 'error' ? (
            <HelperText type="error" testID="quick-add-categories-error">
              {t('quick.add.categoriesError')}
            </HelperText>
          ) : (
            <HelperText type={presetMissing ? 'error' : 'info'} testID="quick-add-preset-note">
              {t(presetMissing ? 'quick.add.preset.missingCategory' : 'quick.add.preset.onlyAmount')}
            </HelperText>
          )
        ) : (
          <View style={styles.chips}>
            {categories.status === 'error' ? (
              <HelperText type="error">{t('quick.add.categoriesError')}</HelperText>
            ) : (
              chips.map((category) => (
                <SelectChip
                  key={category.id}
                  mode="outlined"
                  icon={category.icon}
                  selected={category.id === categoryId}
                  compact
                  testID={`quick-add-category-${category.id}`}
                  onPress={() => {
                    setCategoryId(category.id);
                    setDuplicateSeen(false);
                  }}>
                  {categoryLabel(category, t, category.name)}
                </SelectChip>
              ))
            )}
          </View>
        )}

        {/* Only once there are wallets: the keypad stays short for everyone else. */}
        {wallets.places.length > 0 ? (
          <View style={styles.wallet}>
            <WalletPicker line label={t(type === 'expense' ? 'wallet.paidFrom' : 'wallet.receivedIn')} wallets={wallets} testID="quick-add-wallet" />
          </View>
        ) : null}
      </ScrollView>

      {duplicateSeen ? (
        <HelperText type="info" testID="quick-add-duplicate">
          {t('quick.add.duplicate')}
        </HelperText>
      ) : null}
      {error ? (
        <HelperText type="error" testID="quick-add-error">
          {t('entry.error.save')}
        </HelperText>
      ) : null}

      <View style={styles.keys}>
        {KEYPAD_KEYS.map((key) => (
          <View key={key} style={styles.keyCell}>
            <PressableScale
              style={[styles.key, short && styles.shortKey, { backgroundColor: colors.surfaceVariant }]}
              accessibilityRole="button"
              accessibilityLabel={key === 'back' ? t('quick.add.key.back') : key === '.' ? t('quick.add.key.point') : key}
              testID={`quick-add-key-${key === '.' ? 'point' : key}`}
              onPress={() => press(key)}>
              {key === 'back' ? (
                <IconButton icon="backspace-outline" size={22} iconColor={colors.onSurfaceVariant} style={styles.noMargin} accessibilityElementsHidden importantForAccessibility="no" />
              ) : (
                <Text variant="headlineSmall" style={[styles.tabular, { color: colors.onSurface }]}>
                  {language === 'bn' && key !== '.' ? keypadDisplay(key, 'bn') : key}
                </Text>
              )}
            </PressableScale>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        {preset === undefined ? (
          <Button mode="outlined" testID="quick-add-more" onPress={openDetails}>
            {t('quick.add.more')}
          </Button>
        ) : null}
        <ActionButton
          kind="leave"
          style={styles.flex}
          contentStyle={styles.saveContent}
          label={t('common.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('common.retry')}
          reason={error ? t('action.saveFailed.reason') : undefined}
          status={saving ? 'busy' : error ? 'failed' : 'idle'}
          disabled={!canSave && !saving}
          testID="quick-add-save"
          onPress={() => void save()}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexShrink: 1 },
  choices: { flexGrow: 0, flexShrink: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  amountBlock: { alignItems: 'center', marginTop: 12, gap: 2 },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', minHeight: 64 },
  symbol: { opacity: 0.6, marginRight: 4 },
  digits: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  tabular: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, justifyContent: 'center' },
  wallet: { marginTop: 10 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, marginHorizontal: -3 },
  keyCell: { width: '33.333%', padding: 3 },
  key: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  shortKey: { height: 48 },
  noMargin: { margin: 0 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  saveContent: { height: 48 },
});
