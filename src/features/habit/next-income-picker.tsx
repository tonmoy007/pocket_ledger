import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Button } from 'react-native-paper';

import { makeLocalDate, type LocalDate } from '@/domain/date/local-date';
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

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    setPicking(false);
    if (event.type !== 'set' || !picked) return;
    const value = makeLocalDate(picked.getFullYear(), picked.getMonth() + 1, picked.getDate());
    if (value !== null && value >= today) {
      settings.setNextIncomeDate(value).then(
        () => onChanged?.(),
        () => undefined,
      );
    }
  };

  return (
    <>
      <Button compact mode={mode} icon="calendar-edit" testID={testID} onPress={() => setPicking(true)}>
        {t(current === null ? 'today.income.set' : 'today.income.change')}
      </Button>
      {picking ? (
        <DateTimePicker
          value={new Date(`${current !== null && current >= today ? current : today}T12:00:00`)}
          minimumDate={new Date(`${today}T00:00:00`)}
          mode="date"
          onChange={onPick}
        />
      ) : null}
    </>
  );
}
