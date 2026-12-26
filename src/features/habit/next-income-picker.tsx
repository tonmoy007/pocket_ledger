import { useState } from 'react';
import { Button } from 'react-native-paper';

import { DatePicker } from '@/components/date-picker';
import { type LocalDate } from '@/domain/date/local-date';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';

/** "Set the next income date": a hand-set date always wins over the detected one (SRS §23.3). */
export function NextIncomeButton({
  today,
  current,
  mode = 'text',
  testID,
  onChanged,
}: {
  today: LocalDate;
  current: LocalDate | null;
  mode?: 'text' | 'contained-tonal';
  testID: string;
  onChanged?: () => void;
}) {
  const { t } = useTranslation();
  const settings = useSettingsService();
  const [picking, setPicking] = useState(false);

  return (
    <>
      <Button compact mode={mode} icon="calendar-edit" testID={testID} onPress={() => setPicking(true)}>
        {t(current === null ? 'today.income.set' : 'today.income.change')}
      </Button>
      <DatePicker
        visible={picking}
        value={current ?? today}
        min={today}
        title={t('bills.income.title')}
        shortcuts={false}
        onDismiss={() => setPicking(false)}
        onPick={(value) => {
          setPicking(false);
          settings.setNextIncomeDate(value).then(
            () => onChanged?.(),
            () => undefined,
          );
        }}
      />
    </>
  );
}
