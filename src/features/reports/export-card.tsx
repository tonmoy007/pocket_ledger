import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, Text, useTheme } from 'react-native-paper';

import { ActionButton } from '@/components/action-button';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { CsvWarningDialog, useCsvExport } from '@/features/backup/csv-export';
import { formatCount, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useBackupService } from '@/services/use-services';

/** The period's entries as a CSV, after the same warning as Settings: the file is not encrypted. */
export function ExportCard({ range, count }: { range: DateRange; count: number }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const backup = useBackupService();
  const csv = useCsvExport(backup, range);
  const [shownFor, setShownFor] = useState(range.from);
  if (shownFor !== range.from) {
    setShownFor(range.from);
    csv.reset();
  }

  return (
    <>
      <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }} testID="reports-export">
        <Card.Content style={styles.content}>
          <View style={styles.row}>
            <Icon source="file-delimited-outline" size={24} color={theme.colors.primary} />
            <View style={styles.flex}>
              <Text variant="titleSmall" accessibilityRole="header">
                {t('reports.export.title')}
              </Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t(count === 1 ? 'reports.export.body.one' : 'reports.export.body', { range: formatDateRange(range, language), n: formatCount(count, language) })}
              </Text>
            </View>
          </View>
          <ActionButton
            kind="job"
            mode="contained-tonal"
            icon="export-variant"
            label={t('reports.export.action')}
            busyLabel={t('action.exporting')}
            doneLabel={t('action.exported')}
            failedLabel={t('action.exportFailed')}
            status={csv.buttonStatus}
            disabled={count === 0}
            testID="reports-export-csv"
            onPress={csv.ask}
          />
          {csv.doneText !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.primary }} testID="reports-export-done">
              {csv.doneText}
            </Text>
          ) : null}
          {csv.errorText !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.error }} testID="reports-export-error">
              {csv.errorText}
            </Text>
          ) : null}
        </Card.Content>
      </Card>
      {/* Beside the card, not in it: Paper gives the content its bottom padding only as the last child. */}
      <CsvWarningDialog
        csv={csv}
        testID="reports-export-dialog"
        cancelTestID="reports-export-cancel"
        saveTestID="reports-export-save"
        confirmTestID="reports-export-confirm"
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 10, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
