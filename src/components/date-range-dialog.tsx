import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';

import { DatePicker } from '@/components/date-picker';
import { FormDialog } from '@/components/form-dialog';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { formatDate, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { systemClock } from '@/utils/clock';

/** Picks the first and last day of a custom period. A reversed pick is swapped, not refused. */
export function DateRangeDialog({
  visible,
  initial,
  testID,
  onDismiss,
  onApply,
}: {
  visible: boolean;
  /** The last 30 days when null. */
  initial: DateRange | null;
  /** Prefix of the test ids: `<testID>-dialog`, `-from`, `-to`, `-summary`, `-cancel`, `-apply`. */
  testID: string;
  onDismiss: () => void;
  onApply: (range: DateRange) => void;
}) {
  const { t, language } = useTranslation();
  const today = toLocalDate(systemClock());
  const fallback: DateRange = { from: addDays(today, -29), to: today };
  const [draft, setDraft] = useState<DateRange>(initial ?? fallback);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  // Kept while the sheet slides out, so its title does not change on the way.
  const [end, setEnd] = useState<'from' | 'to'>('from');
  const [shownFor, setShownFor] = useState(false);

  // Start from the current choice each time the dialog opens.
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) setDraft(initial ?? fallback);
  }

  const open = (which: 'from' | 'to') => {
    setEnd(which);
    setPicking(which);
  };
  const ordered = draft.from <= draft.to ? draft : { from: draft.to, to: draft.from };

  return (
    <>
      <Portal>
        <FormDialog visible={visible} onDismiss={onDismiss} testID={`${testID}-dialog`}>
          <Dialog.Title>{t('transactions.range.title')}</Dialog.Title>
          <Dialog.Content style={styles.content}>
            <Button mode="outlined" icon="calendar-start" contentStyle={styles.button} testID={`${testID}-from`} onPress={() => open('from')}>
              {t('transactions.range.from', { date: formatDate(draft.from, language) })}
            </Button>
            <Button mode="outlined" icon="calendar-end" contentStyle={styles.button} testID={`${testID}-to`} onPress={() => open('to')}>
              {t('transactions.range.to', { date: formatDate(draft.to, language) })}
            </Button>
            <Text variant="bodySmall" testID={`${testID}-summary`}>
              {formatDateRange(ordered, language)}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={onDismiss} testID={`${testID}-cancel`}>
              {t('common.cancel')}
            </Button>
            <Button onPress={() => onApply(ordered)} testID={`${testID}-apply`}>
              {t('transactions.range.apply')}
            </Button>
          </Dialog.Actions>
        </FormDialog>
      </Portal>
      <DatePicker
        visible={visible && picking !== null}
        value={draft[end]}
        title={t(end === 'from' ? 'date.first' : 'date.last')}
        onDismiss={() => setPicking(null)}
        onPick={(date) => {
          setPicking(null);
          setDraft((current) => ({ ...current, [end]: date }));
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12 },
  button: { justifyContent: 'flex-start' },
});
