import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';

import type { ActionStatus } from '@/components/action-button';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BackupService, ExportTarget } from '@/services/backup-service';

import { backupErrorCode } from './backup-errors';
import { csvLabels } from './csv-labels';

type CsvStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'working' }
  | { readonly kind: 'done'; readonly count: number; readonly fileName: string | null }
  | { readonly kind: 'failed'; readonly saving: boolean };

/** CSV export for Settings and Reports: the warning first, then a place on the phone or the share sheet. */
export function useCsvExport(service: BackupService, range?: DateRange) {
  const { t, language } = useTranslation();
  const [warningOpen, setWarningOpen] = useState(false);
  const [status, setStatus] = useState<CsvStatus>({ kind: 'idle' });

  const run = async (target: ExportTarget) => {
    setWarningOpen(false);
    setStatus({ kind: 'working' });
    try {
      const result = await service.exportCsv(csvLabels(t), (category) => categoryLabel(category, t, t('backup.csv.noCategory')), target, range);
      // The button plays the haptic for the result (D-188).
      setStatus(
        result.status === 'cancelled'
          ? { kind: 'idle' }
          : { kind: 'done', count: result.count, fileName: result.status === 'saved' ? result.fileName : null },
      );
    } catch (error) {
      setStatus({ kind: 'failed', saving: backupErrorCode(error) === 'SAVE_FAILED' });
    }
  };

  const buttonStatus: ActionStatus = status.kind === 'working' ? 'busy' : status.kind;
  const doneText =
    status.kind !== 'done'
      ? null
      : status.fileName === null
        ? t(status.count === 1 ? 'backup.csv.done.one' : 'backup.csv.done', { count: formatCount(status.count, language) })
        : t(status.count === 1 ? 'backup.csv.saved.one' : 'backup.csv.saved', { name: status.fileName, count: formatCount(status.count, language) });
  const errorText = status.kind !== 'failed' ? null : t(status.saving ? 'backup.csv.saveFailed' : 'backup.csv.failed');

  return {
    buttonStatus,
    doneText,
    errorText,
    warningOpen,
    canSaveToPhone: service.canSaveToPhone,
    ask: () => setWarningOpen(true),
    close: () => setWarningOpen(false),
    reset: () => setStatus({ kind: 'idle' }),
    run,
  };
}

/** The file is not encrypted: said before anything is written, with the choice of where it goes. */
export function CsvWarningDialog({ csv, testID, cancelTestID, saveTestID, confirmTestID }: {
  csv: ReturnType<typeof useCsvExport>;
  testID: string;
  cancelTestID: string;
  saveTestID: string;
  confirmTestID: string;
}) {
  const { t } = useTranslation();
  return (
    <Portal>
      <Dialog visible={csv.warningOpen} onDismiss={csv.close} testID={testID}>
        <Dialog.Icon icon="lock-open-alert-outline" />
        <Dialog.Title>{t('backup.csv.warning.title')}</Dialog.Title>
        <Dialog.Content>
          <Text variant="bodyMedium">{t('backup.csv.warning.body')}</Text>
        </Dialog.Content>
        <Dialog.Actions style={styles.actions}>
          <Button onPress={csv.close} testID={cancelTestID}>
            {t('common.cancel')}
          </Button>
          <Button onPress={() => void csv.run('share')} testID={confirmTestID}>
            {t(csv.canSaveToPhone ? 'backup.csv.share' : 'backup.csv.warning.confirm')}
          </Button>
          {csv.canSaveToPhone ? (
            <Button onPress={() => void csv.run('phone')} testID={saveTestID}>
              {t('backup.save.action')}
            </Button>
          ) : null}
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  // Three actions do not fit on one line in Bangla or with large text.
  actions: { flexWrap: 'wrap', rowGap: 4 },
});
