import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, Icon, RadioButton, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, ReduceMotion } from 'react-native-reanimated';

import { SelectChip } from '@/components/select-chip';
import { MotionView } from '@/components/motion-view';
import type { LocalDate } from '@/domain/date/local-date';
import { compareAttach, DEFAULT_ATTACH_CHOICE, type AttachChoice } from '@/domain/receipt-link/compare';
import type { AttachCandidate } from '@/domain/receipt-link/candidates';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { LinkCandidateRow } from '@/services/receipt-link-service';
import type { AttachTarget } from '@/stores/receipt-scan-store';
import { withAlpha } from '@/theme/color';

type Money = (minor: number) => string;

/** "For: Lunch at Agora · ৳450" on the review screen in attach mode (D-94). */
export function AttachChip({ target, money, onClear }: { target: AttachTarget; money: Money; onClear: (() => void) | null }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <MotionView entering={FadeInDown.duration(220).reduceMotion(ReduceMotion.System)}>
      <Surface
        elevation={0}
        style={[styles.chip, { backgroundColor: theme.colors.secondaryContainer }]}
        accessible
        accessibilityLabel={t('attach.chip', { title: target.title })}
        testID="review-attach-chip">
        <Icon source="paperclip" size={20} color={theme.colors.onSecondaryContainer} />
        <View style={styles.flex}>
          <Text variant="labelMedium" style={{ color: theme.colors.onSecondaryContainer }}>
            {t('attach.chip.label')}
          </Text>
          <Text variant="titleSmall" numberOfLines={1} style={{ color: theme.colors.onSecondaryContainer }}>
            {`${target.title} · ${money(target.amountMinor)}`}
          </Text>
        </View>
        {onClear ? (
          <Button compact mode="text" testID="review-attach-clear" onPress={onClear}>
            {t('attach.chip.newInstead')}
          </Button>
        ) : null}
      </Surface>
    </MotionView>
  );
}

/**
 * "Already logged this?" (D-94): up to three expenses this receipt may belong to. Replaces the
 * old duplicate notice; choosing one is never automatic.
 */
export function AlreadyLoggedCard({
  candidates,
  money,
  titleOf,
  onPick,
}: {
  candidates: readonly AttachCandidate<LinkCandidateRow>[];
  money: Money;
  titleOf: (row: LinkCandidateRow) => string;
  onPick: (row: LinkCandidateRow) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  if (candidates.length === 0) return null;
  return (
    <MotionView entering={FadeInDown.duration(240).reduceMotion(ReduceMotion.System)}>
      <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.elevation.level1, borderColor: theme.colors.outlineVariant }]} testID="review-already-logged">
        <View style={styles.cardHeader}>
          <Icon source="receipt-text-check-outline" size={20} color={theme.colors.primary} />
          <Text variant="titleSmall" style={styles.flex} accessibilityRole="header">
            {t('attach.already.title')}
          </Text>
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('attach.already.body')}
        </Text>
        {candidates.map(({ entry, exact, sameShop }) => (
          <TouchableRipple
            key={entry.id}
            borderless
            style={[styles.candidate, { backgroundColor: withAlpha(theme.colors.primary, 0.06) }]}
            accessibilityRole="button"
            accessibilityLabel={`${t('attach.already.attach')}: ${titleOf(entry)}, ${money(entry.amountMinor)}, ${formatDate(entry.transactionDate, language)}`}
            testID={`review-candidate-${entry.id}`}
            onPress={() => onPick(entry)}>
            <View style={styles.candidateRow}>
              <Icon source={entry.categoryIcon ?? 'shape-outline'} size={22} color={theme.colors.onSurfaceVariant} />
              <View style={styles.flex}>
                <Text variant="bodyLarge" numberOfLines={1}>
                  {titleOf(entry)}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {[
                    formatDate(entry.transactionDate, language),
                    exact ? t('attach.already.exact') : sameShop ? t('attach.already.sameShop') : null,
                    entry.receiptCount > 0 ? t('attach.already.hasReceipts') : null,
                  ]
                    .filter((part): part is string => part !== null)
                    .join(' · ')}
                </Text>
              </View>
              <Text variant="titleSmall" style={styles.tabular}>
                {money(entry.amountMinor)}
              </Text>
              <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
            </View>
          </TouchableRipple>
        ))}
      </Surface>
    </MotionView>
  );
}

export interface WhichIsRightRequest {
  readonly target: AttachTarget;
  readonly receiptTotalMinor: number;
  readonly receiptDate: LocalDate;
  readonly receiptMerchant: string | null;
}

/** What "Which is right?" needs to ask; nothing when the receipt and the entry agree (D-95). */
export function whichIsRightQuestions(request: WhichIsRightRequest): { amount: boolean; date: boolean; merchant: boolean; coveredAfterMinor: number } {
  const { target } = request;
  const comparison = compareAttach({
    entryAmountMinor: target.amountMinor,
    entryDate: target.transactionDate,
    coveredBeforeMinor: target.coveredMinor,
    newCoveredMinor: request.receiptTotalMinor,
    receiptDate: request.receiptDate,
    firstReceipt: target.receiptCount === 0,
  });
  const merchant = request.receiptMerchant !== null && target.merchant !== null && target.merchant.trim() !== request.receiptMerchant.trim();
  return {
    amount: comparison.amountDiffers && !target.locked,
    date: comparison.dateDiffers && !target.locked,
    merchant,
    coveredAfterMinor: comparison.coveredAfterMinor,
  };
}

/** One sheet for every difference, receipts pre-selected (D-95). */
export function WhichIsRightDialog({
  request,
  money,
  onConfirm,
  onDismiss,
}: {
  request: WhichIsRightRequest;
  money: Money;
  onConfirm: (choice: AttachChoice, useReceiptMerchant: boolean) => void;
  onDismiss: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const questions = whichIsRightQuestions(request);
  const [choice, setChoice] = useState<AttachChoice>(DEFAULT_ATTACH_CHOICE);
  const [useMerchant, setUseMerchant] = useState(false);
  const { target } = request;

  const option = (selected: boolean, label: string, detail: string, testID: string, onPress: () => void) => (
    <TouchableRipple onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} testID={testID} style={styles.option}>
      <View style={styles.optionRow}>
        <RadioButton.Android value={testID} status={selected ? 'checked' : 'unchecked'} onPress={onPress} />
        <View style={styles.flex}>
          <Text variant="bodyLarge">{label}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {detail}
          </Text>
        </View>
      </View>
    </TouchableRipple>
  );

  return (
    <Dialog visible onDismiss={onDismiss} testID="attach-which">
      <Dialog.Title>{t('attach.which.title')}</Dialog.Title>
      <Dialog.Content style={styles.dialog}>
        {questions.amount ? (
          <View>
            <Text variant="labelLarge">{t('attach.which.amount')}</Text>
            {option(
              choice.amount === 'receipts',
              money(questions.coveredAfterMinor),
              t(target.receiptCount === 0 ? 'attach.which.fromReceipt' : 'attach.which.fromReceipts'),
              'attach-which-amount-receipts',
              () => setChoice({ ...choice, amount: 'receipts' }),
            )}
            {option(choice.amount === 'entry', money(target.amountMinor), t('attach.which.keepEntry'), 'attach-which-amount-entry', () =>
              setChoice({ ...choice, amount: 'entry' }),
            )}
          </View>
        ) : null}
        {questions.date ? (
          <View>
            <Text variant="labelLarge">{t('attach.which.date')}</Text>
            {option(choice.date === 'receipt', formatDate(request.receiptDate, language), t('attach.which.fromReceipt'), 'attach-which-date-receipt', () =>
              setChoice({ ...choice, date: 'receipt' }),
            )}
            {option(choice.date === 'entry', formatDate(target.transactionDate, language), t('attach.which.keepEntry'), 'attach-which-date-entry', () =>
              setChoice({ ...choice, date: 'entry' }),
            )}
          </View>
        ) : null}
        {questions.merchant && request.receiptMerchant !== null ? (
          <View style={styles.merchantRow}>
            <Text variant="bodyMedium" style={styles.flex}>
              {t('attach.which.merchant', { name: request.receiptMerchant })}
            </Text>
            <SelectChip
              selected={useMerchant}
              icon={useMerchant ? 'check' : 'swap-horizontal'}
              accessibilityState={{ selected: useMerchant }}
              testID="attach-which-merchant"
              onPress={() => setUseMerchant((value) => !value)}>
              {t('attach.which.useIt')}
            </SelectChip>
          </View>
        ) : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('attach.which.note')}
        </Text>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button mode="contained" testID="attach-which-confirm" onPress={() => onConfirm(choice, useMerchant)}>
          {t('attach.save')}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 8 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  candidate: { borderRadius: 14 },
  candidateRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 8 },
  tabular: { fontVariant: ['tabular-nums'] },
  dialog: { gap: 12 },
  option: { borderRadius: 12 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48 },
  merchantRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
