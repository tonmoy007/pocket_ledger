import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, IconButton, Switch, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';

import { SelectChip } from '@/components/select-chip';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { useStateToast } from '@/components/use-state-toast';
import { normalizeCategoryName, type Category } from '@/domain/category/category';
import { CATEGORY_COLORS } from '@/domain/category/category-style';
import { guessIcon } from '@/domain/category/category-ranking';
import { addDays, makeLocalDate, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { DEFAULT_REMIND_DAYS, positiveAmount, REMIND_DAYS_MAX, VARIABLE_HINT_CATEGORIES } from '@/domain/recurring/bill';
import { FREQUENCIES, MAX_INTERVAL_DAYS, type Frequency } from '@/domain/recurring/schedule';
import { CategoryPicker, type CreateCategoryOutcome } from '@/features/categories/category-picker';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { CategoryError } from '@/services/category-service';
import { RecurringError, type BillDetail } from '@/services/recurring-service';
import { useCategoryService, useRecurringService } from '@/services/use-services';

import { frequencyLabel, shortDate } from './bill-text';
import { parsePrefill } from './candidate-params';

interface Form {
  readonly name: string;
  readonly amount: string;
  readonly categoryId: string | null;
  readonly merchant: string;
  readonly frequency: Frequency;
  readonly interval: string;
  readonly nextDueDate: LocalDate;
  readonly isVariable: boolean;
  readonly remindDaysBefore: number;
}

type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly categories: readonly Category[]; readonly detail: BillDetail | null };

const ENTER = FadeInDown.duration(260).reduceMotion(ReduceMotion.System);

/** Add or change a bill (SRS §6.5). Opened empty, from a suggestion (prefilled), or for a tracked bill. */
export function BillEditorScreen() {
  const params = useLocalSearchParams();
  const id = typeof params.id === 'string' && params.id.length > 0 ? params.id : null;
  const prefill = useMemo(() => parsePrefill(params), [params]);
  const service = useRecurringService();
  const navigation = useNavigation();
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

  const load = useCallback(() => {
    Promise.all([service.expenseCategories(), id === null ? Promise.resolve(null) : service.detail(id)]).then(
      ([categories, detail]) => setLoaded({ status: 'ready', categories, detail }),
      () => setLoaded({ status: 'error' }),
    );
  }, [service, id]);

  useEffect(load, [load]);
  useEffect(() => {
    navigation.setOptions({ title: t(id === null ? 'bills.new.title' : 'bills.edit.title') });
  }, [navigation, id, t]);

  if (loaded.status === 'loading') return <StateView loading title={t('bills.title')} />;
  if (loaded.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('bills.loadError')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  return <EditorForm key={loaded.detail?.tracked.bill.updatedAt ?? 'new'} categories={loaded.categories} detail={loaded.detail} prefill={prefill} onReload={load} />;
}

function initialForm(detail: BillDetail | null, prefill: ReturnType<typeof parsePrefill>, today: LocalDate): Form {
  if (detail !== null) {
    const { bill } = detail.tracked;
    return {
      name: bill.name,
      amount: formatAmountForInput(bill.amountMinor),
      categoryId: bill.categoryId,
      merchant: bill.merchant ?? '',
      frequency: bill.frequency,
      interval: bill.intervalDays === null ? '' : String(bill.intervalDays),
      nextDueDate: detail.tracked.nextDueDate,
      isVariable: bill.isVariable,
      remindDaysBefore: bill.remindDaysBefore,
    };
  }
  return {
    name: prefill?.name ?? '',
    amount: prefill?.amountMinor === undefined ? '' : formatAmountForInput(prefill.amountMinor),
    categoryId: prefill?.categoryId ?? 'cat_utilities',
    merchant: prefill?.merchant ?? '',
    frequency: prefill?.frequency ?? 'monthly',
    interval: '',
    nextDueDate: prefill?.nextDueDate ?? addDays(today, 7),
    isVariable: prefill?.isVariable ?? false,
    remindDaysBefore: DEFAULT_REMIND_DAYS,
  };
}

function EditorForm({
  categories: loadedCategories,
  detail,
  prefill,
  onReload,
}: {
  categories: readonly Category[];
  detail: BillDetail | null;
  prefill: ReturnType<typeof parsePrefill>;
  onReload: () => void;
}) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useRecurringService();
  const categoryService = useCategoryService();
  const today = toLocalDate(new Date());
  const [categories, setCategories] = useState(loadedCategories);
  const [form, setForm] = useState<Form>(() => initialForm(detail, prefill, today));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));

  const amountMinor = positiveAmount(parseAmountToMinor(form.amount));
  const intervalDays = form.frequency === 'custom' ? Number.parseInt(form.interval, 10) : null;
  const intervalOk = intervalDays === null || (Number.isInteger(intervalDays) && intervalDays >= 1 && intervalDays <= MAX_INTERVAL_DAYS);
  const nameOk = form.name.trim().length > 0;
  const valid = nameOk && amountMinor !== null && form.categoryId !== null && intervalOk;
  const bill = detail?.tracked.bill ?? null;

  const createCategory = async (name: string): Promise<CreateCategoryOutcome> => {
    const newId = randomUUID();
    const icon = guessIcon(name) ?? 'shopping';
    const color = CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length] ?? CATEGORY_COLORS[0];
    try {
      await categoryService.create({ id: newId, name, icon, color, type: 'expense' });
      const created: Category = { id: newId, name: normalizeCategoryName(name), icon, color, type: 'expense', isDefault: false, pinned: false };
      setCategories((current) => [...current, created]);
      return { ok: true, category: created };
    } catch (failure) {
      return { ok: false, message: t(failure instanceof CategoryError ? `category.error.${failure.code}` : 'category.error.failed') };
    }
  };

  const save = async () => {
    setShowErrors(true);
    if (!valid || amountMinor === null || form.categoryId === null || saving) return;
    setSaving(true);
    setError(null);
    const fields = {
      name: form.name,
      amountMinor,
      categoryId: form.categoryId,
      merchant: form.merchant,
      frequency: form.frequency,
      intervalDays,
      nextDueDate: form.nextDueDate,
      isVariable: form.isVariable,
      remindDaysBefore: form.remindDaysBefore,
    };
    try {
      if (bill === null) {
        await service.addBill({ id: randomUUID(), origin: prefill === null ? 'manual' : 'detected', ...fields });
      } else {
        await service.updateBill({ id: bill.id, expectedUpdatedAt: bill.updatedAt, ...fields });
      }
      router.back();
    } catch (failure) {
      const code = failure instanceof RecurringError ? failure.code : null;
      setError(
        t(
          code === 'INVALID_INPUT' || code === 'CATEGORY_NOT_FOUND' || code === 'CHANGED_ELSEWHERE' || code === 'NOT_FOUND'
            ? (`bills.error.${code}` as TranslationKey)
            : 'bills.error.failed',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    setPicking(false);
    if (event.type !== 'set' || !picked) return;
    const date = makeLocalDate(picked.getFullYear(), picked.getMonth() + 1, picked.getDate());
    if (date !== null) set({ nextDueDate: date });
  };

  useStateToast(error === null ? null : { key: error, message: error, tone: 'error', testID: 'bill-editor-error' }, () => setError(null));

  const remindLabel =
    form.remindDaysBefore === 0
      ? t('bills.editor.remind.same')
      : form.remindDaysBefore === 1
        ? t('bills.editor.remind.dayOne')
        : t('bills.editor.remind.days', { n: formatCount(form.remindDaysBefore, language) });

  return (
    <KeyboardScreen iosOnly style={styles.fill}>
      <ScrollView
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID="bill-editor">
        <MotionView entering={ENTER} style={styles.section}>
          <TextInput
            mode="outlined"
            label={t('bills.editor.name')}
            placeholder={t('bills.editor.name.placeholder')}
            value={form.name}
            maxLength={60}
            autoFocus={bill === null && prefill === null}
            error={showErrors && !nameOk}
            testID="bill-editor-name"
            onChangeText={(name) => set({ name })}
          />
          <TextInput
            mode="outlined"
            label={t('bills.editor.amount')}
            value={form.amount}
            keyboardType="decimal-pad"
            left={<TextInput.Affix text={moneyFormat.symbol} />}
            error={showErrors && amountMinor === null}
            testID="bill-editor-amount"
            onChangeText={(amount) => set({ amount })}
          />
          {showErrors && amountMinor === null ? <HelperText type="error">{t('bills.editor.amount.invalid')}</HelperText> : null}
          <TextInput
            mode="outlined"
            label={t('bills.editor.merchant')}
            value={form.merchant}
            maxLength={100}
            testID="bill-editor-merchant"
            onChangeText={(merchant) => set({ merchant })}
          />
        </MotionView>

        <View style={styles.section}>
          <Text variant="titleSmall">{t('entry.category')}</Text>
          <CategoryPicker
            categories={categories}
            selectedId={form.categoryId}
            onSelect={(categoryId) =>
              set({ categoryId, isVariable: form.isVariable || (bill === null && VARIABLE_HINT_CATEGORIES.has(categoryId) && prefill === null) })
            }
            onCreate={createCategory}
            onManage={() => router.push('/settings/categories')}
          />
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall">{t('bills.editor.frequency')}</Text>
          <View style={styles.chips}>
            {FREQUENCIES.map((frequency) => (
              <SelectChip
                key={frequency}
                selected={form.frequency === frequency}
                showSelectedCheck
                mode={form.frequency === frequency ? 'flat' : 'outlined'}
                testID={`bill-editor-frequency-${frequency}`}
                onPress={() => set({ frequency })}>
                {frequency === 'custom' ? t('bills.editor.interval') : frequencyLabel(frequency, null, t, language)}
              </SelectChip>
            ))}
          </View>
          {form.frequency === 'custom' ? (
            <MotionView entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)}>
              <TextInput
                mode="outlined"
                label={t('bills.editor.interval')}
                value={form.interval}
                keyboardType="number-pad"
                error={showErrors && !intervalOk}
                testID="bill-editor-interval"
                onChangeText={(interval) => set({ interval })}
              />
              {showErrors && !intervalOk ? <HelperText type="error">{t('bills.editor.interval.invalid')}</HelperText> : null}
            </MotionView>
          ) : null}
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall">{t('bills.editor.nextDue')}</Text>
          <Button mode="outlined" icon="calendar" contentStyle={styles.dateButton} testID="bill-editor-next-due" onPress={() => setPicking(true)}>
            {shortDate(form.nextDueDate, language, today)}
          </Button>
          {picking ? <DateTimePicker value={new Date(`${form.nextDueDate}T12:00:00`)} mode="date" onChange={onPick} /> : null}
        </View>

        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <Text variant="bodyLarge">{t('bills.editor.variable')}</Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('bills.editor.variable.body')}
            </Text>
          </View>
          <Switch value={form.isVariable} testID="bill-editor-variable" onValueChange={(isVariable) => set({ isVariable })} />
        </View>

        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <Text variant="bodyLarge">{t('bills.editor.remind')}</Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="bill-editor-remind-value">
              {remindLabel}
            </Text>
          </View>
          <IconButton
            hitSlop={8}
            icon="minus"
            mode="contained-tonal"
            disabled={form.remindDaysBefore <= 0}
            accessibilityLabel={t('bills.editor.remind.fewer')}
            testID="bill-editor-remind-less"
            onPress={() => set({ remindDaysBefore: Math.max(0, form.remindDaysBefore - 1) })}
          />
          <IconButton
            hitSlop={8}
            icon="plus"
            mode="contained-tonal"
            disabled={form.remindDaysBefore >= REMIND_DAYS_MAX}
            accessibilityLabel={t('bills.editor.remind.more')}
            testID="bill-editor-remind-more"
            onPress={() => set({ remindDaysBefore: Math.min(REMIND_DAYS_MAX, form.remindDaysBefore + 1) })}
          />
        </View>

        <ActionButton
          kind="leave"
          icon="check"
          label={t('bills.editor.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={error ?? undefined}
          status={saving ? 'busy' : error !== null ? 'failed' : 'idle'}
          contentStyle={styles.saveButton}
          testID="bill-editor-save"
          onPress={() => void save()}
        />

        {detail !== null && bill !== null ? (
          <BillHistory
            detail={detail}
            today={today}
            onEnd={async () => {
              await service.endBill(bill.id).catch(() => undefined);
              router.back();
            }}
            onResume={async () => {
              await service.resumeBill(bill.id).catch(() => undefined);
              onReload();
            }}
          />
        ) : null}
      </ScrollView>
    </KeyboardScreen>
  );
}

function BillHistory({ detail, today, onEnd, onResume }: { detail: BillDetail; today: LocalDate; onEnd: () => void; onResume: () => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const { bill, usual } = detail.tracked;
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  return (
    <View style={styles.section} testID="bill-history">
      {usual.basedOn > 0 ? (
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('bills.editor.usual', { amount: money(usual.amountMinor), n: formatCount(usual.basedOn, language) })}
        </Text>
      ) : null}
      {detail.history.length > 0 ? (
        <>
          <Text variant="titleSmall">{t('bills.editor.history')}</Text>
          {detail.history.map((record) => {
            let text: string;
            if (record.state === 'paid') {
              text =
                record.amountMinor !== null && record.paidOn !== null
                  ? t('bills.editor.history.paid', { amount: money(record.amountMinor), date: shortDate(record.paidOn, language, today) })
                  : t('bills.editor.history.paidGone');
            } else {
              text = t(`bills.editor.history.${record.state}`);
            }
            return (
              <View key={record.occurrenceId} style={styles.historyRow}>
                <Text variant="bodyMedium" style={styles.historyDate}>
                  {shortDate(record.dueDate, language, today)}
                </Text>
                <Text variant="bodyMedium" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
                  {text}
                </Text>
              </View>
            );
          })}
        </>
      ) : null}
      {bill.endedAt === null ? (
        <View style={styles.section}>
          <Button mode="text" icon="bell-off-outline" textColor={theme.colors.onSurfaceVariant} testID="bill-editor-end" onPress={onEnd}>
            {t('bills.editor.end')}
          </Button>
          <Text variant="bodySmall" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
            {t('bills.editor.end.body')}
          </Text>
        </View>
      ) : (
        <Button mode="contained-tonal" icon="bell-ring-outline" testID="bill-editor-resume" onPress={onResume}>
          {t('bills.resume')}
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 20,
    paddingBottom: 48,
  },
  section: {
    gap: 8,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dateButton: {
    justifyContent: 'flex-start',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  saveButton: {
    paddingVertical: 6,
  },
  historyRow: {
    flexDirection: 'row',
    gap: 12,
  },
  historyDate: {
    minWidth: 72,
    fontVariant: ['tabular-nums'],
  },
  center: {
    textAlign: 'center',
  },
});
