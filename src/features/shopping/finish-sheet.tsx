import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { ActionButton, type ActionStatus } from '@/components/action-button';
import { BottomSheet } from '@/components/bottom-sheet';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { toLocalDate } from '@/domain/date/local-date';
import { parseAmountToMinor } from '@/domain/money/money';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { TransactionSaveError } from '@/services/transaction-service';
import { useTransactionServices } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

/** Where a shopping trip's total goes: the first of these the user has not hidden. */
const CATEGORY_IDS = ['cat_groceries', 'cat_other'] as const;

/**
 * After shopping (D-221): the total as an expense, a receipt scan, or neither. The list itself never
 * writes an entry; this one is saved only by "Add expense", through the normal entry service.
 */
export function FinishSheet({
  visible,
  count,
  onClose,
  onSaved,
  onScan,
  onSkip,
}: {
  visible: boolean;
  count: number;
  onClose: () => void;
  onSaved: (transactionId: string, amountMinor: number) => void;
  onScan: () => void;
  onSkip: () => void;
}) {
  const { t } = useTranslation();
  return (
    <BottomSheet visible={visible} onDismiss={onClose} testID="shopping-finish-sheet" accessibilityLabel={t('common.close')}>
      <FinishForm count={count} onSaved={onSaved} onScan={onScan} onSkip={onSkip} />
    </BottomSheet>
  );
}

function FinishForm({ count, onSaved, onScan, onSkip }: { count: number; onSaved: (transactionId: string, amountMinor: number) => void; onScan: () => void; onSkip: () => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const { transactions } = useTransactionServices();
  const [id] = useState(randomUUID);
  // The number of items when the sheet opened: saving clears the list underneath.
  const [items] = useState(count);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<ActionStatus>('idle');
  const [duplicate, setDuplicate] = useState(false);
  const amountMinor = parseAmountToMinor(text);
  const valid = amountMinor !== null && amountMinor > 0;

  const save = async () => {
    if (amountMinor === null || amountMinor <= 0) return;
    setStatus('busy');
    const date = toLocalDate(systemClock());
    try {
      if (!duplicate && (await transactions.findPossibleDuplicates(date, amountMinor, 'expense')).length > 0) {
        setDuplicate(true);
        setStatus('idle');
        return;
      }
      const addTo = (categoryId: string) =>
        transactions.addManual({ id, type: 'expense', amountMinor, categoryId, transactionDate: date, merchant: null, description: null, notes: null });
      const [first, second] = CATEGORY_IDS;
      await addTo(first).catch((error: unknown) => {
        if (error instanceof TransactionSaveError && error.code === 'CATEGORY_NOT_FOUND') return addTo(second);
        throw error;
      });
      onSaved(id, amountMinor);
    } catch {
      setStatus('failed');
    }
  };

  return (
    <KeyboardScreen style={styles.body}>
      <Text variant="titleLarge" accessibilityRole="header">
        {items === 1 ? t('shopping.finish.title.one') : t('shopping.finish.title', { n: formatCount(items, language) })}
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
          setDuplicate(false);
          setStatus('idle');
        }}
      />
      {duplicate ? (
        <HelperText type="info" visible testID="shopping-finish-duplicate">
          {t('shopping.finish.duplicate')}
        </HelperText>
      ) : null}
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
      <Button mode="outlined" icon="line-scan" testID="shopping-finish-scan" onPress={onScan}>
        {t('shopping.finish.scan')}
      </Button>
      <Button testID="shopping-finish-skip" onPress={onSkip}>
        {t('shopping.finish.skip')}
      </Button>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({ body: { gap: 12 } });
