import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Dialog, HelperText, Icon, Portal, Switch, Text, TextInput, useTheme } from 'react-native-paper';

import { DatePicker } from '@/components/date-picker';
import { FormDialog } from '@/components/form-dialog';
import { StateView } from '@/components/state-view';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { isHijri, OCCASION_NAME_MAX } from '@/domain/habit/occasions';
import { formatAmount } from '@/domain/money/money';
import { Reveal } from '@/features/dashboard/motion';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { OccasionView } from '@/services/loop-service';
import { useLoopService } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

import { occasionName } from './loop-text';
import { useLoaded } from './use-loaded';

/**
 * Occasions for Eid Tohobil (SRS §23.5.4): a neutral list, every one off until the user turns it
 * on, renameable dates, and the user's own (a wedding, a trip, Durga Puja, Christmas). Nothing is
 * assumed from religion, family or job (SRS §23.2 rule 8).
 */
export function OccasionsScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const loop = useLoopService();
  const load = useCallback(() => loop.occasions(), [loop]);
  const { state, reload } = useLoaded(load);
  const [editing, setEditing] = useState<OccasionView | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  if (state.status === 'loading') return <StateView loading title={t('occasion.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('occasion.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { list } = state.value;

  const toggle = (item: OccasionView, enabled: boolean) => {
    const done = item.occasion.bundledKey !== null && item.occasion.id.startsWith('bundled:')
      ? loop.setBundledEnabled(item.occasion.bundledKey, enabled)
      : loop.setOccasionEnabled(item.occasion.id, enabled);
    done.then(reload, () => setError(t('occasion.error.save')));
  };

  return (
    <View style={styles.fill}>
      <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="occasions-screen">
        <Reveal index={0}>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('occasion.intro')}
          </Text>
        </Reveal>
        {list.map((item, index) => {
          const name = occasionName(item.occasion.bundledKey, item.occasion.name, t);
          const key = item.occasion.bundledKey ?? item.occasion.id;
          return (
            <Reveal key={item.occasion.id} index={index + 1}>
              <Card mode="contained" testID={`occasion-${key}`}>
                <Card.Content style={styles.cardContent}>
                  <View style={styles.row}>
                    <Icon source={item.occasion.enabled ? 'calendar-star' : 'calendar-blank-outline'} size={22} color={theme.colors.primary} />
                    <View style={styles.flex}>
                      <Text variant="titleSmall">{name}</Text>
                      {item.next !== null ? (
                        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                          {t(item.occasion.bundledKey !== null && isHijri(item.occasion.bundledKey) && item.occasion.dateOverride === null ? 'occasion.nextEstimate' : 'occasion.next', {
                            date: formatDate(item.next, language),
                          })}
                        </Text>
                      ) : null}
                    </View>
                    <Switch value={item.occasion.enabled} testID={`occasion-switch-${key}`} onValueChange={(value) => toggle(item, value)} />
                  </View>
                  {item.occasion.enabled ? (
                    <View style={styles.actions}>
                      {!item.occasion.id.startsWith('bundled:') ? (
                        <Button compact icon="calendar-edit" testID={`occasion-date-${key}`} onPress={() => setEditing(item)}>
                          {t('occasion.changeDate')}
                        </Button>
                      ) : null}
                      {item.fund !== null && item.fund.targetMinor !== null ? (
                        <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]} testID={`occasion-fund-${key}`}>
                          {item.fund.weeklyMinor === null
                            ? t('occasion.fund.target', { amount: money(item.fund.targetMinor) })
                            : t('occasion.fund.weekly', { amount: money(item.fund.targetMinor), weekly: money(item.fund.weeklyMinor) })}
                        </Text>
                      ) : !item.occasion.id.startsWith('bundled:') && item.next !== null ? (
                        <Button compact mode="contained-tonal" icon="piggy-bank-outline" testID={`occasion-plan-${key}`} onPress={() => router.push({ pathname: '/occasions/fund', params: { id: item.occasion.id } })}>
                          {t('occasion.card.action')}
                        </Button>
                      ) : null}
                    </View>
                  ) : null}
                </Card.Content>
              </Card>
            </Reveal>
          );
        })}
        <Button mode="outlined" icon="plus" testID="occasion-add" onPress={() => setEditing('new')}>
          {t('occasion.add')}
        </Button>
        {error !== null ? <HelperText type="error">{error}</HelperText> : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('occasion.estimateNote')}
        </Text>
      </ScrollView>
      <Portal>
        {editing !== null ? (
          <OccasionDialog
            item={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSave={(name, date, repeatsYearly) => {
              const done =
                editing === 'new'
                  ? loop.addOccasion({ id: randomUUID(), name, date, repeatsYearly })
                  : loop.setOccasionDate(editing.occasion.id, date);
              done.then(
                () => {
                  setEditing(null);
                  reload();
                },
                () => setError(t('occasion.error.save')),
              );
            }}
            onRemove={
              editing !== 'new' && editing.occasion.bundledKey === null
                ? () =>
                    loop.removeOccasion(editing.occasion.id).then(
                      () => {
                        setEditing(null);
                        reload();
                      },
                      () => setError(t('occasion.error.save')),
                    )
                : null
            }
          />
        ) : null}
      </Portal>
    </View>
  );
}

function OccasionDialog({
  item,
  onClose,
  onSave,
  onRemove,
}: {
  item: OccasionView | null;
  onClose: () => void;
  onSave: (name: string, date: string, repeatsYearly: boolean) => void;
  onRemove: (() => void) | null;
}) {
  const { t, language } = useTranslation();
  const [name, setName] = useState(item?.occasion.name ?? '');
  const [date, setDate] = useState<LocalDate | null>(item?.next ?? null);
  const [picking, setPicking] = useState(false);
  const [yearly, setYearly] = useState(true);
  const isNew = item === null;
  const valid = date !== null && (!isNew || name.trim().length > 0);
  return (
    <>
      <FormDialog visible onDismiss={onClose}>
        <Dialog.Title>{t(isNew ? 'occasion.add' : 'occasion.changeDate')}</Dialog.Title>
        <Dialog.Content style={styles.dialog}>
          {isNew ? <TextInput mode="outlined" dense label={t('occasion.name')} value={name} maxLength={OCCASION_NAME_MAX} testID="occasion-name" onChangeText={setName} /> : null}
          <Button
            mode="outlined"
            icon="calendar"
            contentStyle={styles.dateButton}
            testID="occasion-date"
            onPress={() => setPicking(true)}>
            {date === null ? t('occasion.pickDate') : formatDate(date, language)}
          </Button>
          {isNew ? (
            <View style={styles.row}>
              <Text variant="bodyLarge" style={styles.flex}>
                {t('occasion.yearly')}
              </Text>
              <Switch value={yearly} accessibilityLabel={t('occasion.yearly')} testID="occasion-yearly" onValueChange={setYearly} />
            </View>
          ) : null}
        </Dialog.Content>
        <Dialog.Actions>
          {onRemove !== null ? <Button onPress={onRemove}>{t('occasion.remove')}</Button> : null}
          <Button onPress={onClose}>{t('common.cancel')}</Button>
          <Button disabled={!valid} testID="occasion-save" onPress={() => (date === null ? undefined : onSave(name.trim(), date, yearly))}>
            {t('common.save')}
          </Button>
        </Dialog.Actions>
      </FormDialog>
      <DatePicker
        visible={picking}
        value={date ?? toLocalDate(systemClock())}
        title={item === null ? undefined : occasionName(item.occasion.bundledKey, item.occasion.name, t)}
        shortcuts={false}
        onDismiss={() => setPicking(false)}
        onPick={(value) => {
          setPicking(false);
          setDate(value);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, gap: 12 },
  cardContent: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  dialog: { gap: 12 },
  dateButton: { justifyContent: 'flex-start' },
});
