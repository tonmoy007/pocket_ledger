import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  Button,
  Chip,
  Dialog,
  Divider,
  HelperText,
  Icon,
  IconButton,
  List,
  Modal,
  Portal,
  Surface,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StateView } from '@/components/state-view';
import type { Category } from '@/domain/category/category';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import {
  emptyItemDraft,
  evaluateForm,
  formFromParsed,
  readItemDraft,
  type FormEvaluation,
  type FormField,
  type ItemDraft,
  type ReviewForm,
} from '@/domain/receipt/review-form';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { PreparedImage, ScanOutcome } from '@/services/receipt-scanner';
import { ReceiptSaveError } from '@/services/receipt-service';
import { useLedgerService, useReceiptServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { systemClock } from '@/utils/clock';

import { categoryLabel } from './category-label';
import { useScanFlow } from './use-scan-flow';

const PREFERRED_CATEGORY = 'cat_groceries';

/**
 * Review of a scanned receipt. Shows progress while the photos are read, then the form.
 * The screen exists only while a scan is in progress or under review: once the scan ends
 * (saved, discarded, or the screen was opened without one) it closes itself.
 */
export function ReceiptReviewScreen() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const flow = useScanFlow();
  const session = useReceiptScanStore((state) => state.session);
  const phase = useReceiptScanStore((state) => state.phase);
  const outcome = useReceiptScanStore((state) => state.outcome);
  const photoCount = useReceiptScanStore((state) => state.photoCount);
  const abandon = flow.abandon;

  useEffect(
    () => () => {
      // Leaving in any way other than saving drops the scan and its temporary photos.
      if (useReceiptScanStore.getState().phase !== 'idle') abandon();
    },
    [abandon],
  );

  useEffect(() => {
    if (phase !== 'idle') return;
    if (router.canGoBack()) router.back();
    else router.replace('/scan');
  }, [phase, router]);

  if (phase === 'idle') return null;
  if (phase === 'processing' || !outcome) {
    return (
      <StateView
        loading
        testID="review-processing"
        title={t('review.processing')}
        body={t('review.processing.body', { n: formatCount(photoCount, language) })}
      />
    );
  }
  return <ReviewFormView key={session} outcome={outcome} />;
}

function ReviewFormView({ outcome }: { outcome: ScanOutcome }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const flow = useScanFlow();
  const ledger = useLedgerService();
  const { receipts, newId } = useReceiptServices();
  const parsed = outcome.candidate.parsed;

  const today = useMemo(() => toLocalDate(systemClock()), []);
  const [ids] = useState(() => ({
    receiptId: newId(),
    transactionId: newId(),
    imageIds: outcome.images.map(() => newId()),
  }));
  const [form, setForm] = useState<ReviewForm>(() => formFromParsed(parsed, { today, categoryId: null, newId }));
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [editing, setEditing] = useState<{ draft: ItemDraft; isNew: boolean } | null>(null);
  const [viewing, setViewing] = useState<PreparedImage | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<TranslationKey | null>(null);

  const evaluation = useMemo(() => evaluateForm(form, today), [form, today]);
  const money = (minor: number) => formatAmount(minor, language, { alwaysShowFraction: true });
  const count = (value: number) => formatCount(value, language);

  useEffect(() => {
    let cancelled = false;
    ledger.listExpenseCategories().then(
      (loaded) => {
        if (cancelled) return;
        setCategories(loaded);
        const preferred = loaded.find((category) => category.id === PREFERRED_CATEGORY) ?? loaded[0];
        setForm((current) => (current.categoryId === null && preferred ? { ...current, categoryId: preferred.id } : current));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger]);

  // A scanned receipt is always worth a question before it is thrown away. Saving and
  // discarding end the scan, which unmounts this form and so lifts the block.
  usePreventRemove(true, () => setConfirmDiscard(true));

  const set = (patch: Partial<ReviewForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaveError(null);
  };

  const discard = () => {
    setConfirmDiscard(false);
    flow.abandon();
  };

  const keepEditing = () => setConfirmDiscard(false);

  const save = async (duplicateAccepted: boolean) => {
    setConfirmDuplicate(false);
    if (!evaluation.canSave || evaluation.totalMinor === null || form.categoryId === null) {
      setSaveError('review.error.INVALID_INPUT');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      if (!duplicateAccepted) {
        const matches = await receipts.findPossibleDuplicates(form.date, evaluation.totalMinor);
        if (matches.length > 0) {
          setConfirmDuplicate(true);
          return;
        }
      }
      await receipts.save({
        receiptId: ids.receiptId,
        transactionId: ids.transactionId,
        merchant: form.merchant,
        receiptDate: form.date,
        categoryId: form.categoryId,
        items: evaluation.items,
        subtotalMinor: evaluation.subtotalMinor,
        taxMinor: evaluation.taxMinor,
        discountMinor: evaluation.discountMinor,
        roundingMinor: evaluation.roundingMinor,
        totalMinor: evaluation.totalMinor,
        ocrStatus: outcome.failure === 'none' ? 'completed' : 'failed',
        rawOcrText: outcome.candidate.rawText.length > 0 ? outcome.candidate.rawText : null,
        images: outcome.images.map((image, index) => ({
          id: ids.imageIds[index] ?? newId(),
          uri: image.uri,
          width: image.width,
          height: image.height,
        })),
      });
      // Only now is the expense on the ledger. Ending the scan closes this screen, and the
      // Scan tab then shows the transaction list.
      useReceiptScanStore.getState().finishSaved();
    } catch (error) {
      setSaveError(error instanceof ReceiptSaveError ? `review.error.${error.code}` : 'review.error.save');
    } finally {
      setSaving(false);
    }
  };

  const commitItem = (draft: ItemDraft, isNew: boolean) => {
    const reviewed = { ...draft, needsReview: false };
    set({ items: isNew ? [...form.items, reviewed] : form.items.map((item) => (item.id === draft.id ? reviewed : item)) });
    setEditing(null);
  };

  const removeItem = (id: string) => {
    set({ items: form.items.filter((item) => item.id !== id) });
    setEditing(null);
  };

  const failureKey: TranslationKey | null =
    outcome.failure === 'no_text'
      ? 'review.failure.no_text'
      : outcome.failure === 'error'
        ? 'review.failure.error'
        : outcome.failure === 'unavailable'
          ? 'scan.unavailable'
          : null;
  const dateUntouched = parsed.receiptDate === null && outcome.failure === 'none' && form.date === today;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="review-screen">
        {failureKey ? (
          <Notice icon="alert-circle-outline" tone="error" title={t(failureKey)} testID="review-failure" />
        ) : (
          <ReconcileNotice evaluation={evaluation} money={money} />
        )}

        {outcome.candidate.joins
          .filter((join) => join.status !== 'matched')
          .map((join) => (
            <Notice
              key={`${join.upperPart}-${join.lowerPart}`}
              icon="link-variant-off"
              tone={join.status === 'no_overlap' ? 'error' : 'info'}
              testID={`review-join-${join.status}`}
              title={t(join.status === 'no_overlap' ? 'review.join.no_overlap' : 'review.join.contained', {
                a: count(join.upperPart),
                b: count(join.lowerPart),
              })}
            />
          ))}

        {outcome.images.length > 0 ? (
          <View style={styles.section}>
            <Text variant="titleSmall">{t('review.photos', { n: count(outcome.images.length) })}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
              {outcome.images.map((image, index) => (
                <TouchableRipple
                  key={image.uri}
                  borderless
                  style={styles.thumbnail}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={t('review.photo.label', { n: count(index + 1) })}
                  onPress={() => setViewing(image)}>
                  <Image source={{ uri: image.uri }} style={styles.thumbnailImage} accessibilityIgnoresInvertColors />
                </TouchableRipple>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.section}>
          <TextInput
            mode="outlined"
            dense
            label={t('review.merchant')}
            value={form.merchant}
            maxLength={120}
            testID="review-merchant"
            onChangeText={(merchant) => set({ merchant })}
          />
          <TextInput
            mode="outlined"
            dense
            label={t('review.date')}
            value={form.date}
            maxLength={10}
            autoCapitalize="none"
            keyboardType="numbers-and-punctuation"
            error={evaluation.errors.has('date')}
            testID="review-date"
            onChangeText={(date) => set({ date })}
          />
          {evaluation.errors.has('date') ? (
            <HelperText type="error">{t('review.date.invalid')}</HelperText>
          ) : dateUntouched ? (
            <HelperText type="info" testID="review-date-not-found">
              {t('review.date.notFound')}
            </HelperText>
          ) : (
            <HelperText type="info">{formatDate(form.date, language)}</HelperText>
          )}
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall">{t('review.category')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {categories.map((category) => {
              const selected = form.categoryId === category.id;
              return (
                <Chip
                  key={category.id}
                  // The check mark, not the colour, is what marks the chosen category.
                  icon={selected ? 'check' : category.icon}
                  mode={selected ? 'flat' : 'outlined'}
                  selected={selected}
                  showSelectedOverlay
                  accessibilityState={{ selected }}
                  testID={`review-category-${category.id}`}
                  onPress={() => set({ categoryId: category.id })}>
                  {categoryLabel(category, t, category.name)}
                </Chip>
              );
            })}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <View style={styles.rowBetween}>
            <Text variant="titleSmall" testID="review-item-count">
              {t('review.items', { n: count(form.items.length) })}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="review-items-sum">
              {t('review.items.sum', { sum: money(evaluation.reconcile.itemsSumMinor) })}
            </Text>
          </View>
          {form.items.length === 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('review.items.empty')}
            </Text>
          ) : (
            <Surface mode="flat" elevation={1} style={styles.items}>
              {form.items.map((item, index) => (
                <View key={item.id}>
                  {index > 0 ? <Divider /> : null}
                  <ItemRow
                    item={item}
                    invalid={evaluation.invalidItemIds.has(item.id)}
                    money={money}
                    onPress={() => setEditing({ draft: item, isNew: false })}
                  />
                </View>
              ))}
            </Surface>
          )}
          <Button
            mode="text"
            icon="plus"
            style={styles.addItem}
            testID="review-add-item"
            onPress={() => setEditing({ draft: emptyItemDraft(newId()), isNew: true })}>
            {t('review.items.add')}
          </Button>
        </View>

        <View style={styles.section}>
          <AmountInput label={t('review.subtotal')} field="subtotal" value={form.subtotal} evaluation={evaluation} onChange={(subtotal) => set({ subtotal })} />
          <AmountInput label={t('review.tax')} field="tax" value={form.tax} evaluation={evaluation} onChange={(tax) => set({ tax })} />
          <AmountInput label={t('review.discount')} field="discount" value={form.discount} evaluation={evaluation} onChange={(discount) => set({ discount })} />
          <AmountInput label={t('review.rounding')} field="rounding" value={form.rounding} evaluation={evaluation} signed onChange={(rounding) => set({ rounding })} />
          <AmountInput label={t('review.total')} field="total" value={form.total} evaluation={evaluation} prominent onChange={(total) => set({ total })} />
        </View>

        {parsed.unreadRows.length > 0 ? (
          <View style={styles.section}>
            <Text variant="titleSmall" testID="review-unread">
              {t('review.unread', { n: count(parsed.unreadRows.length) })}
            </Text>
            {parsed.unreadRows.map((row, index) => (
              <Text key={`${index}-${row}`} variant="bodySmall" style={styles.mono} selectable>
                {row}
              </Text>
            ))}
          </View>
        ) : null}

        {outcome.candidate.rawText.length > 0 ? (
          <List.Accordion title={t('review.rawText')} left={(props) => <List.Icon {...props} icon="text-box-outline" />} testID="review-raw-text">
            <Text variant="bodySmall" style={[styles.mono, styles.rawText]} selectable>
              {outcome.candidate.rawText}
            </Text>
          </List.Accordion>
        ) : null}
      </ScrollView>

      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <HelperText type="error" visible={saveError !== null} testID="review-save-error">
          {saveError ? t(saveError) : ''}
        </HelperText>
        <View style={styles.footerActions}>
          <Button mode="outlined" disabled={saving} testID="review-retake" onPress={() => setConfirmDiscard(true)}>
            {t('review.retake')}
          </Button>
          <Button
            mode="contained"
            icon="content-save"
            style={styles.flex}
            loading={saving}
            disabled={saving}
            testID="review-save"
            onPress={() => void save(false)}>
            {t('review.save')}
          </Button>
        </View>
      </Surface>

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={keepEditing}>
          <Dialog.Title>{t('review.discard.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('review.discard.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={keepEditing}>{t('review.discard.keep')}</Button>
            <Button textColor={theme.colors.error} testID="review-discard-confirm" onPress={discard}>
              {t('review.discard')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={confirmDuplicate} onDismiss={() => setConfirmDuplicate(false)}>
          <Dialog.Title>{t('review.duplicate.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" testID="review-duplicate">
              {t('review.duplicate.body', {
                amount: evaluation.totalMinor === null ? '' : money(evaluation.totalMinor),
                date: formatDate(form.date, language),
              })}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDuplicate(false)}>{t('common.cancel')}</Button>
            <Button testID="review-duplicate-save" onPress={() => void save(true)}>
              {t('review.duplicate.save')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        {editing ? (
          <ItemDialog
            key={editing.draft.id}
            initial={editing.draft}
            isNew={editing.isNew}
            onCancel={() => setEditing(null)}
            onDone={(draft) => commitItem(draft, editing.isNew)}
            onRemove={() => removeItem(editing.draft.id)}
          />
        ) : null}

        <PhotoViewer image={viewing} onClose={() => setViewing(null)} />
      </Portal>
    </View>
  );
}

function Notice({
  icon,
  tone,
  title,
  lines = [],
  testID,
}: {
  icon: string;
  tone: 'ok' | 'error' | 'info';
  title: string;
  lines?: readonly string[];
  testID?: string;
}) {
  const theme = useTheme();
  const palette = {
    ok: { background: theme.colors.primaryContainer, text: theme.colors.onPrimaryContainer },
    error: { background: theme.colors.errorContainer, text: theme.colors.onErrorContainer },
    info: { background: theme.colors.surfaceVariant, text: theme.colors.onSurfaceVariant },
  }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: palette.background }]} accessibilityLiveRegion="polite" testID={testID}>
      <Icon source={icon} size={22} color={palette.text} />
      <View style={styles.flex}>
        <Text variant="titleSmall" style={{ color: palette.text }}>
          {title}
        </Text>
        {lines.map((line) => (
          <Text key={line} variant="bodySmall" style={{ color: palette.text }}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Says whether the receipt's numbers agree, with the figures. It never offers to change one. */
function ReconcileNotice({ evaluation, money }: { evaluation: FormEvaluation; money: (minor: number) => string }) {
  const { t } = useTranslation();
  const { reconcile } = evaluation;

  if (reconcile.status === 'incomplete') {
    return (
      <Notice
        icon="information-outline"
        tone="info"
        testID="review-status-incomplete"
        title={t('review.status.incomplete')}
        lines={[t('review.status.incomplete.body')]}
      />
    );
  }
  if (reconcile.status === 'matched') {
    const rule = reconcile.total.rule === 'tax_included' ? 'review.status.matched.tax_included' : 'review.status.matched.tax_added';
    return <Notice icon="check-circle-outline" tone="ok" testID="review-status-matched" title={t('review.status.matched')} lines={[t(rule)]} />;
  }

  const lines: string[] = [];
  if (reconcile.items.status === 'mismatch' && evaluation.subtotalMinor !== null) {
    lines.push(
      t(reconcile.items.differenceMinor < 0 ? 'review.items.missing' : 'review.items.extra', {
        sum: money(reconcile.itemsSumMinor),
        subtotal: money(evaluation.subtotalMinor),
        difference: money(Math.abs(reconcile.items.differenceMinor)),
      }),
    );
  }
  if (reconcile.total.status === 'mismatch' && reconcile.total.expectedMinor !== null && evaluation.totalMinor !== null) {
    lines.push(t('review.total.mismatch', { expected: money(reconcile.total.expectedMinor), total: money(evaluation.totalMinor) }));
  }
  return <Notice icon="alert-outline" tone="error" testID="review-status-mismatch" title={t('review.status.mismatch')} lines={lines} />;
}

function ItemRow({
  item,
  invalid,
  money,
  onPress,
}: {
  item: ItemDraft;
  invalid: boolean;
  money: (minor: number) => string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const values = readItemDraft(item);
  const detail =
    values && values.quantity !== null && values.unitPriceMinor !== null
      ? `${item.quantity} × ${money(values.unitPriceMinor)}`
      : values && values.quantity !== null
        ? `× ${item.quantity}`
        : null;
  const flag = invalid ? t('review.item.incomplete') : item.needsReview ? t('review.item.check') : null;

  return (
    <TouchableRipple accessibilityRole="button" accessibilityHint={t('review.item.edit')} onPress={onPress}>
      <View style={styles.itemRow}>
        <View style={styles.flex}>
          <Text variant="bodyMedium" numberOfLines={2}>
            {item.name.trim().length > 0 ? item.name : '—'}
          </Text>
          {detail ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {detail}
            </Text>
          ) : null}
          {flag ? (
            <View style={styles.flag}>
              <Icon source="alert-circle-outline" size={14} color={theme.colors.error} />
              <Text variant="labelSmall" style={{ color: theme.colors.error }}>
                {flag}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="bodyMedium" style={styles.itemAmount}>
          {values ? money(values.totalMinor) : item.total}
        </Text>
        <Icon source="chevron-right" size={18} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

function AmountInput({
  label,
  field,
  value,
  evaluation,
  onChange,
  signed = false,
  prominent = false,
}: {
  label: string;
  field: FormField;
  value: string;
  evaluation: FormEvaluation;
  onChange: (value: string) => void;
  signed?: boolean;
  prominent?: boolean;
}) {
  const { t } = useTranslation();
  const invalid = evaluation.errors.has(field);
  return (
    <View>
      <TextInput
        mode="outlined"
        dense={!prominent}
        label={label}
        value={value}
        maxLength={16}
        keyboardType={signed ? 'numbers-and-punctuation' : 'decimal-pad'}
        error={invalid}
        left={<TextInput.Affix text="৳" />}
        style={prominent ? styles.total : undefined}
        testID={`review-${field}`}
        onChangeText={onChange}
      />
      {invalid ? (
        <HelperText type="error" testID={`review-${field}-error`}>
          {t(field === 'total' && value.trim().length === 0 ? 'review.total.required' : 'review.amount.invalid')}
        </HelperText>
      ) : null}
    </View>
  );
}

function ItemDialog({
  initial,
  isNew,
  onCancel,
  onDone,
  onRemove,
}: {
  initial: ItemDraft;
  isNew: boolean;
  onCancel: () => void;
  onDone: (draft: ItemDraft) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [draft, setDraft] = useState(initial);
  const [showError, setShowError] = useState(false);
  const valid = readItemDraft(draft) !== null;

  return (
    <Dialog visible onDismiss={onCancel}>
      <Dialog.Title>{t(isNew ? 'review.item.new' : 'review.item.edit')}</Dialog.Title>
      <Dialog.Content style={styles.dialogFields}>
        <TextInput
          mode="outlined"
          dense
          label={t('review.item.name')}
          value={draft.name}
          maxLength={200}
          autoFocus={isNew}
          testID="item-name"
          onChangeText={(name) => setDraft({ ...draft, name })}
        />
        <View style={styles.dialogRow}>
          <TextInput
            mode="outlined"
            dense
            style={styles.flex}
            label={t('review.item.quantity')}
            value={draft.quantity}
            maxLength={10}
            keyboardType="decimal-pad"
            onChangeText={(quantity) => setDraft({ ...draft, quantity })}
          />
          <TextInput
            mode="outlined"
            dense
            style={styles.flex}
            label={t('review.item.unitPrice')}
            value={draft.unitPrice}
            maxLength={16}
            keyboardType="decimal-pad"
            onChangeText={(unitPrice) => setDraft({ ...draft, unitPrice })}
          />
        </View>
        <TextInput
          mode="outlined"
          dense
          label={t('review.item.total')}
          value={draft.total}
          maxLength={16}
          keyboardType="numbers-and-punctuation"
          left={<TextInput.Affix text="৳" />}
          testID="item-total"
          onChangeText={(total) => setDraft({ ...draft, total })}
        />
        <HelperText type="error" visible={showError && !valid}>
          {t('review.item.invalid')}
        </HelperText>
      </Dialog.Content>
      <Dialog.Actions>
        {isNew ? null : (
          <Button textColor={theme.colors.error} testID="item-remove" onPress={onRemove}>
            {t('review.item.delete')}
          </Button>
        )}
        <View style={styles.flex} />
        <Button onPress={onCancel}>{t('common.cancel')}</Button>
        <Button testID="item-done" onPress={() => (valid ? onDone(draft) : setShowError(true))}>
          {t('review.item.save')}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

function PhotoViewer({ image, onClose }: { image: PreparedImage | null; onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const frameWidth = width - 32;
  return (
    <Modal
      visible={image !== null}
      onDismiss={onClose}
      contentContainerStyle={[styles.viewer, { backgroundColor: theme.colors.surface, maxHeight: height * 0.85 }]}>
      {image ? (
        <>
          <View style={styles.viewerBar}>
            <IconButton icon="close" accessibilityLabel={t('common.close')} onPress={onClose} />
          </View>
          <ScrollView>
            <Image
              source={{ uri: image.uri }}
              accessibilityIgnoresInvertColors
              style={{ width: frameWidth, height: (frameWidth * image.height) / Math.max(1, image.width) }}
            />
          </ScrollView>
        </>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 16,
  },
  section: {
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  notice: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderRadius: 12,
  },
  photos: {
    gap: 8,
  },
  thumbnail: {
    borderRadius: 8,
  },
  thumbnailImage: {
    width: 72,
    height: 96,
    borderRadius: 8,
  },
  chips: {
    gap: 8,
  },
  items: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
  },
  itemAmount: {
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  flag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  addItem: {
    alignSelf: 'flex-start',
  },
  total: {
    fontSize: 22,
  },
  mono: {
    fontFamily: 'monospace',
  },
  rawText: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  footerActions: {
    flexDirection: 'row',
    gap: 12,
  },
  dialogFields: {
    gap: 8,
  },
  dialogRow: {
    flexDirection: 'row',
    gap: 8,
  },
  viewer: {
    margin: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },
  viewerBar: {
    alignItems: 'flex-end',
  },
});
