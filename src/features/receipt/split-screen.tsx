import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, HelperText, Icon, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { Category } from '@/domain/category/category';
import { formatAmount } from '@/domain/money/money';
import { addPart, checkSplit, moveToNextPart, splitParts, startSplit, type SplitDraft, type SplitItem } from '@/domain/receipt-link/split';
import type { LinkedReceipt, TransactionDetail } from '@/domain/transaction/transaction';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ReceiptLinkError } from '@/services/receipt-link-service';
import { useLedgerService, useReceiptLinkService } from '@/services/use-services';
import { useUndoStore } from '@/stores/undo-store';
import { withAlpha } from '@/theme/color';

import { categoryLabel } from './category-label';

type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly entry: TransactionDetail; readonly receipt: LinkedReceipt; readonly categories: readonly Category[] };

/**
 * Split one receipt by category (Flow C, D-96). The entry keeps its id as the first part; each
 * other part becomes a new receipt entry. Tap a line to move it to the next part. Parts always add
 * up to the receipt total: VAT, discount and rounding ride with the largest part.
 */
export function ReceiptSplitScreen() {
  const { t } = useTranslation();
  const { receiptId, entryId } = useLocalSearchParams<{ receiptId: string; entryId: string }>();
  const ledger = useLedgerService();
  const [state, setState] = useState<Loaded>({ status: 'loading' });

  const load = useCallback(() => {
    Promise.all([ledger.getTransaction(entryId), ledger.listExpenseCategories()]).then(
      ([entry, categories]) => {
        const receipt = entry?.receipts.find((item) => item.id === receiptId);
        setState(entry && receipt && receipt.totalMinor !== null ? { status: 'ready', entry, receipt, categories } : { status: 'error' });
      },
      () => setState({ status: 'error' }),
    );
  }, [ledger, entryId, receiptId]);

  useEffect(load, [load]);

  if (state.status === 'loading') return <StateView loading title={t('split.receipt.title')} />;
  if (state.status === 'error') {
    return <StateView tone="error" icon="alert-circle-outline" title={t('split.receipt.loadError')} testID="split-receipt-error" />;
  }
  return <SplitForm entry={state.entry} receipt={state.receipt} categories={state.categories} />;
}

function SplitForm({ entry, receipt, categories }: { entry: TransactionDetail; receipt: LinkedReceipt; categories: readonly Category[] }) {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const links = useReceiptLinkService();
  const offerUndo = useUndoStore((state) => state.offer);
  const total = receipt.totalMinor ?? 0;
  const entryCategory = entry.categoryId ?? categories[0]?.id ?? 'cat_other';
  const items = useMemo<SplitItem[]>(() => receipt.items.map((item) => ({ id: item.id, totalMinor: item.totalMinor, categoryId: item.categoryId })), [receipt.items]);
  const [draft, setDraft] = useState<SplitDraft>(() => startSplit(items, total, entryCategory));
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);

  const parts = splitParts(draft, items);
  const issue = checkSplit(parts, total);
  const money = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  const signed = (minor: number) => (minor < 0 ? `−${money(-minor)}` : money(minor));
  const nameOf = (id: string) => {
    const category = categories.find((item) => item.id === id);
    return category ? categoryLabel(category, t, category.name) : t('transactions.uncategorized');
  };
  const iconOf = (id: string) => categories.find((item) => item.id === id)?.icon ?? 'shape-outline';
  const colorOf = (id: string) => categories.find((item) => item.id === id)?.color ?? theme.colors.outline;

  const save = async () => {
    if (issue !== null) return;
    setSaving(true);
    setProblem(null);
    try {
      const result = await links.split({
        receiptId: receipt.id,
        entryId: entry.id,
        expectedUpdatedAt: entry.updatedAt,
        parts: parts.map((part) => ({ categoryId: part.categoryId, amountMinor: part.amountMinor, existingEntryId: null })),
      });
      offerUndo({ undoId: result.undoGroupId, kind: 'receipts', receiptAction: 'split', type: 'expense', transactionId: entry.id });
      router.back();
    } catch (error) {
      setProblem(error instanceof ReceiptLinkError ? `attach.error.${error.code}` : 'attach.error.failed');
      setSaving(false);
    }
  };

  // Every part the user made is shown, even while empty, so lines can be moved into it.
  const shown = draft.partCategoryIds.map(
    (categoryId) => parts.find((part) => part.categoryId === categoryId) ?? { categoryId, itemIds: [], itemsMinor: 0, extraMinor: 0, amountMinor: 0, keepsEntry: false },
  );

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="split-receipt-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('split.receipt.body', { total: money(total) })}
        </Text>

        {shown.map((part, index) => (
          <MotionView key={part.categoryId} entering={FadeInDown.duration(220).delay(40 * index).reduceMotion(ReduceMotion.System)} layout={LinearTransition.reduceMotion(ReduceMotion.System)}>
            <Surface elevation={0} style={[styles.part, { backgroundColor: theme.colors.elevation.level1, borderLeftColor: colorOf(part.categoryId) }]} testID={`split-part-${index}`}>
              <View style={styles.row}>
                <View style={[styles.partIcon, { backgroundColor: withAlpha(colorOf(part.categoryId), 0.15) }]}>
                  <Icon source={iconOf(part.categoryId)} size={20} color={colorOf(part.categoryId)} />
                </View>
                <View style={styles.flex}>
                  <Text variant="titleSmall">{nameOf(part.categoryId)}</Text>
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {index === 0 ? t('split.receipt.keepsEntry') : t('split.receipt.newEntry')}
                  </Text>
                </View>
                <Text variant="titleMedium" style={styles.tabular} testID={`split-part-${index}-amount`}>
                  {money(part.amountMinor)}
                </Text>
              </View>
              {part.itemIds.length === 0 ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('split.receipt.empty')}
                </Text>
              ) : (
                part.itemIds.map((itemId) => {
                  const item = receipt.items.find((line) => line.id === itemId);
                  if (!item) return null;
                  return (
                    <TouchableRipple
                      key={itemId}
                      borderless
                      style={styles.line}
                      accessibilityRole="button"
                      accessibilityHint={t('split.receipt.moveHint')}
                      testID={`split-line-${itemId}`}
                      onPress={() => setDraft((current) => moveToNextPart(current, itemId))}>
                      <View style={styles.row}>
                        <Text variant="bodyMedium" style={styles.flex} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text variant="bodyMedium" style={styles.tabular}>
                          {signed(item.totalMinor)}
                        </Text>
                        <Icon source="arrow-down-right" size={16} color={theme.colors.onSurfaceVariant} />
                      </View>
                    </TouchableRipple>
                  );
                })
              )}
              {part.extraMinor !== 0 ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID={`split-part-${index}-extra`}>
                  {t('split.receipt.extra', { amount: signed(part.extraMinor) })}
                </Text>
              ) : null}
            </Surface>
          </MotionView>
        ))}

        {adding ? (
          <View style={styles.chips} testID="split-add-picker">
            {categories
              .filter((category) => !draft.partCategoryIds.includes(category.id))
              .map((category) => (
                <Chip
                  key={category.id}
                  icon={category.icon}
                  mode="outlined"
                  testID={`split-add-${category.id}`}
                  onPress={() => {
                    setDraft((current) => addPart(current, category.id));
                    setAdding(false);
                  }}>
                  {categoryLabel(category, t, category.name)}
                </Chip>
              ))}
          </View>
        ) : (
          <Button mode="outlined" icon="plus" testID="split-add-part" onPress={() => setAdding(true)}>
            {t('split.receipt.addPart')}
          </Button>
        )}
      </ScrollView>

      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <HelperText type={problem ? 'error' : 'info'} visible testID="split-status">
          {problem ? t(problem) : issue === null ? t('split.receipt.ready', { n: String(parts.length), total: money(total) }) : t(`split.receipt.problem.${issue}`)}
        </HelperText>
        <ActionButton
          kind="leave"
          icon="call-split"
          label={t('split.receipt.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={problem ? t(problem) : undefined}
          status={saving ? 'busy' : problem ? 'failed' : 'idle'}
          disabled={issue !== null}
          contentStyle={styles.saveContent}
          testID="split-save"
          onPress={() => void save()}
        />
      </Surface>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 12 },
  part: { borderRadius: 18, borderLeftWidth: 4, padding: 14, gap: 8 },
  partIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { borderRadius: 10, paddingVertical: 8, paddingHorizontal: 4, minHeight: 44, justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  footer: { paddingHorizontal: 16, paddingTop: 8, gap: 4 },
  saveContent: { minHeight: 52 },
});
