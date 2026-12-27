import DateTimePicker from '@react-native-community/datetimepicker';
import { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { SelectChip } from '@/components/select-chip';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { clampDate, dateShortcuts, fromPickerDate, toPickerDate } from '@/domain/date/picked-date';
import { getPickerLocale } from '@/localization/device-language';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { systemClock } from '@/utils/clock';

interface DatePickerProps {
  readonly visible: boolean;
  readonly value: LocalDate;
  readonly min?: LocalDate | null;
  readonly max?: LocalDate | null;
  /** What the date is for; "Date" when left out. */
  readonly title?: string;
  /** Today and Yesterday chips. Leave them out where neither is a likely answer. */
  readonly shortcuts?: boolean;
  readonly onPick: (date: LocalDate) => void;
  readonly onDismiss: () => void;
}

/**
 * The one date control (D-245). On iPhone: a sheet with a whole month, Today and Yesterday, and
 * Done; the date changes only on Done, so looking through months never closes it. On Android: the
 * system date dialog, which already works that way. To open it over a dialog, render it
 * after the dialog.
 */
export function DatePicker({ visible, value, min = null, max = null, title, shortcuts = true, onPick, onDismiss }: DatePickerProps) {
  const { t } = useTranslation();
  const start = clampDate(value, min, max);

  if (Platform.OS === 'android') {
    if (!visible) return null;
    return (
      <DateTimePicker
        value={toPickerDate(start)}
        minimumDate={min === null ? undefined : toPickerDate(min)}
        maximumDate={max === null ? undefined : toPickerDate(max)}
        mode="date"
        onValueChange={(_event, picked) => {
          const date = fromPickerDate(picked);
          if (date === null) onDismiss();
          else onPick(clampDate(date, min, max));
        }}
        onDismiss={onDismiss}
      />
    );
  }

  return (
    <BottomSheet visible={visible} dragToClose={false} onDismiss={onDismiss} testID="date-picker" accessibilityLabel={t('common.close')}>
      <DatePickerBody start={start} min={min} max={max} title={title ?? t('entry.date')} shortcuts={shortcuts} onPick={onPick} onDismiss={onDismiss} />
    </BottomSheet>
  );
}

/** Mounted each time the sheet opens, so it always starts from the current date. */
function DatePickerBody({
  start,
  min,
  max,
  title,
  shortcuts,
  onPick,
  onDismiss,
}: {
  start: LocalDate;
  min: LocalDate | null;
  max: LocalDate | null;
  title: string;
  shortcuts: boolean;
  onPick: (date: LocalDate) => void;
  onDismiss: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [draft, setDraft] = useState(start);
  // The keyboard would cover the sheet when a text field was being typed in.
  useEffect(() => Keyboard.dismiss(), []);
  const chips = shortcuts ? dateShortcuts(toLocalDate(systemClock()), min, max) : [];
  return (
    <View style={styles.body}>
      <View accessibilityLiveRegion="polite">
        <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
          {title}
        </Text>
        <Text variant="titleLarge" style={styles.date} testID="date-picker-value">
          {formatDate(draft, language)}
        </Text>
      </View>
      {chips.length > 0 ? (
        <View style={styles.chips}>
          {chips.map(({ key, date }) => (
            <SelectChip
              key={key}
              icon="calendar"
              mode="outlined"
              selected={draft === date}
              accessibilityState={{ selected: draft === date }}
              testID={`date-picker-${key}`}
              onPress={() => setDraft(date)}>
              {t(`entry.date.${key}`)}
            </SelectChip>
          ))}
        </View>
      ) : null}
      <DateTimePicker
        value={toPickerDate(draft)}
        minimumDate={min === null ? undefined : toPickerDate(min)}
        maximumDate={max === null ? undefined : toPickerDate(max)}
        mode="date"
        display="inline"
        locale={getPickerLocale(language)}
        themeVariant={theme.dark ? 'dark' : 'light'}
        accentColor={theme.colors.primary}
        style={styles.calendar}
        testID="date-picker-calendar"
        onValueChange={(_event, picked) => {
          const date = fromPickerDate(picked);
          if (date !== null) setDraft(clampDate(date, min, max));
        }}
      />
      <View style={styles.actions}>
        <Button testID="date-picker-cancel" onPress={onDismiss}>
          {t('common.cancel')}
        </Button>
        <Button mode="contained" testID="date-picker-done" onPress={() => onPick(draft)}>
          {t('date.done')}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  date: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  calendar: { alignSelf: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
