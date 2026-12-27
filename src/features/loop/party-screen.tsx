import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Divider, Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, ReduceMotion } from 'react-native-reanimated';

import { SelectChip } from '@/components/select-chip';
import { MotionView } from '@/components/motion-view';
import { RowMenu, rowActionProps, type RowMenuItem } from '@/components/row-menu';
import { StateView } from '@/components/state-view';
import { SwipeRow } from '@/components/swipe-row';
import { useStateToast } from '@/components/use-state-toast';
import { REMINDER_TONES, type IouRecord, type ReminderTone } from '@/domain/habit/baki';
import { formatAmount } from '@/domain/money/money';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { Reveal } from '@/features/dashboard/motion';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { LoopError } from '@/services/loop-service';
import { useLoopService } from '@/services/use-services';
import { useToastStore } from '@/stores/toast-store';

import { ageText, reminderText } from './baki-text';
import { useLoaded } from './use-loaded';

const KIND_ICON: Readonly<Record<IouRecord['kind'], string>> = {
  lent: 'arrow-top-right',
  borrowed: 'arrow-bottom-left',
  shop_credit: 'storefront-outline',
  repaid_to_me: 'arrow-bottom-left',
  repaid_by_me: 'arrow-top-right',
};

/**
 * One person or shop in Baki Khata: what is open each way and since when, the records, a
 * repayment, and a polite reminder the user shares from their own messenger (the app never sends).
 */
export function PartyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const partyId = typeof id === 'string' ? id : '';
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const loop = useLoopService();
  const load = useCallback(() => loop.party(partyId), [loop, partyId]);
  const { state, reload } = useLoaded(load);
  const [tone, setTone] = useState<ReminderTone>('warm');
  const [note, setNote] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<IouRecord | null>(null);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  const failed = (error: unknown) => {
    const code = error instanceof LoopError ? error.code : null;
    useToastStore.getState().show({
      message: t(code === 'HAS_REPAYMENTS' || code === 'FROM_ENTRY' ? `baki.error.${code}` : 'detail.deleteError'),
      tone: 'error',
      testID: 'party-record-error',
    });
  };
  const remove = async (record: IouRecord) => {
    try {
      const { undoGroupId } = await loop.deleteIou(record.id);
      reload();
      useToastStore.getState().show({
        message: t('baki.record.deleted'),
        tone: 'neutral',
        testID: 'party-record-deleted',
        action: {
          label: t('common.undo'),
          testID: 'party-record-undo',
          onPress: () =>
            void loop.undo(undoGroupId).then(reload, () => useToastStore.getState().show({ message: t('undo.error.failed'), tone: 'error', testID: 'party-record-error' })),
        },
      });
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };
  /** A purchase on shop credit goes with its entry, so it opens that instead. */
  const menuItems = (record: IouRecord): readonly RowMenuItem[] => {
    const entryId = record.transactionId;
    return entryId === null
      ? [{ key: 'delete', icon: 'delete-outline', label: t('detail.delete'), danger: true, onPress: () => void remove(record) }]
      : [{ key: 'entry', icon: 'receipt-text-outline', label: t('baki.record.openEntry'), onPress: () => router.push({ pathname: '/transaction/[id]', params: { id: entryId } }) }];
  };

  useStateToast(note === null ? null : { key: note, message: note, tone: 'error' }, () => setNote(null));

  if (state.status === 'loading') return <StateView loading title={t('baki.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('baki.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { balance, records } = state.value;
  const { party, owesMe, iOwe } = balance;
  const shop = party.kind === 'shop';

  const share = () => {
    const message = reminderText(tone, party.name, money(owesMe.openMinor), owesMe.since === null ? '' : formatDate(owesMe.since, language), t);
    Share.share({ message }).catch(() => setNote(t('baki.reminder.failed')));
  };

  return (
    <View style={styles.fill}>
      <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="party-screen">
        <Reveal index={0}>
          <View style={styles.header}>
            <View style={[styles.avatar, { backgroundColor: shop ? theme.colors.surfaceVariant : theme.colors.primaryContainer }]}>
              <Icon source={shop ? 'storefront-outline' : 'account-outline'} size={28} color={theme.colors.onSurface} />
            </View>
            <View style={styles.flex}>
              <Text variant="headlineSmall" numberOfLines={2}>
                {party.name}
              </Text>
              <Chip
                compact
                icon={shop ? 'storefront-outline' : 'account-outline'}
                style={styles.kindChip}
                testID="party-kind"
                onPress={() => loop.setPartyKind(party.id, shop ? 'person' : 'shop').then(reload, () => undefined)}>
                {t(shop ? 'baki.party.shop' : 'baki.party.person')}
              </Chip>
            </View>
          </View>
        </Reveal>

        <Reveal index={1} style={styles.section}>
          {owesMe.openMinor > 0 ? (
            <Card mode="contained" style={{ backgroundColor: theme.colors.primaryContainer }} testID="party-owes-me">
              <Card.Content style={styles.cardContent}>
                <Text variant="labelLarge" style={{ color: theme.colors.onPrimaryContainer }}>
                  {t('baki.party.owesMe')}
                </Text>
                <Text variant="headlineSmall" style={[styles.amount, { color: theme.colors.onPrimaryContainer }]}>
                  {money(owesMe.openMinor)}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onPrimaryContainer }}>
                  {t('baki.party.since', { age: ageText(owesMe.ageDays, t, language) })}
                </Text>
                <View style={styles.actions}>
                  <Button
                    mode="contained"
                    icon="cash-check"
                    testID="party-got-back"
                    onPress={() => router.push({ pathname: '/baki/new', params: { kind: 'repaid_to_me', partyId: party.id, amount: amountInputText(owesMe.openMinor) } })}>
                    {t('baki.party.gotBack')}
                  </Button>
                </View>
              </Card.Content>
            </Card>
          ) : null}
          {iOwe.openMinor > 0 ? (
            <Card mode="contained" style={{ backgroundColor: theme.colors.secondaryContainer }} testID="party-i-owe">
              <Card.Content style={styles.cardContent}>
                <Text variant="labelLarge" style={{ color: theme.colors.onSecondaryContainer }}>
                  {t(shop ? 'baki.party.shopOpen' : 'baki.party.iOwe')}
                </Text>
                <Text variant="headlineSmall" style={[styles.amount, { color: theme.colors.onSecondaryContainer }]}>
                  {money(iOwe.openMinor)}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSecondaryContainer }}>
                  {t('baki.party.since', { age: ageText(iOwe.ageDays, t, language) })}
                </Text>
                <View style={styles.actions}>
                  <Button
                    mode="contained-tonal"
                    icon="cash-fast"
                    testID="party-paid-back"
                    onPress={() => router.push({ pathname: '/baki/new', params: { kind: 'repaid_by_me', partyId: party.id, amount: amountInputText(iOwe.openMinor) } })}>
                    {t(shop ? 'baki.party.paidShop' : 'baki.party.paidBack')}
                  </Button>
                </View>
              </Card.Content>
            </Card>
          ) : null}
          {owesMe.openMinor === 0 && iOwe.openMinor === 0 ? (
            <Card mode="contained" testID="party-settled">
              <Card.Content style={styles.row}>
                <Icon source="check-circle-outline" size={22} color={theme.colors.primary} />
                <Text variant="bodyMedium">{t('baki.party.settled')}</Text>
              </Card.Content>
            </Card>
          ) : null}
        </Reveal>

        {owesMe.openMinor > 0 ? (
          <Reveal index={2} style={styles.section}>
            <Text variant="titleMedium" accessibilityRole="header">
              {t('baki.reminder.title')}
            </Text>
            <View style={styles.chips}>
              {REMINDER_TONES.map((item) => (
                <SelectChip key={item} selected={tone === item} testID={`party-tone-${item}`} onPress={() => setTone(item)}>
                  {t(`baki.tone.${item}`)}
                </SelectChip>
              ))}
            </View>
            <MotionView key={tone} entering={FadeInDown.duration(200).reduceMotion(ReduceMotion.System)}>
              <Card mode="outlined">
                <Card.Content>
                  <Text variant="bodyMedium" testID="party-reminder-preview">
                    {reminderText(tone, party.name, money(owesMe.openMinor), owesMe.since === null ? '' : formatDate(owesMe.since, language), t)}
                  </Text>
                </Card.Content>
              </Card>
            </MotionView>
            <Button mode="outlined" icon="share-variant" testID="party-share" onPress={share}>
              {t('baki.reminder.share')}
            </Button>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('baki.reminder.note')}
            </Text>
          </Reveal>
        ) : null}

        <Reveal index={3} style={styles.section}>
          <View style={styles.row}>
            <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
              {t('baki.party.history')}
            </Text>
            <Button compact icon="plus" testID="party-add" onPress={() => router.push({ pathname: '/baki/new', params: { kind: shop ? 'borrowed' : 'lent', partyId: party.id } })}>
              {t('baki.party.add')}
            </Button>
          </View>
          <Card mode="contained">
            {records.map((record, index) => (
              <View key={record.id}>
                {index > 0 ? <Divider /> : null}
                <SwipeRow
                  rowKey={record.id}
                  action={record.transactionId === null ? { icon: 'delete-outline', label: t('detail.delete'), tone: 'danger', run: () => remove(record) } : null}
                  testID={`party-record-swipe-${record.id}`}
                  style={{ backgroundColor: theme.colors.surfaceVariant, borderRadius: 12 }}>
                  <TouchableRipple
                    accessibilityRole="button"
                    accessibilityLabel={`${t(`baki.kind.${record.kind}`)}, ${money(record.amountMinor)}, ${formatDate(record.date, language)}`}
                    accessibilityHint={t('baki.record.menuHint')}
                    testID={`party-record-${record.id}`}
                    {...rowActionProps(() => menuItems(record), () => setMenuFor(record))}
                    onPress={() => setMenuFor(record)}>
                  <View style={[styles.row, styles.record]}>
                    <Icon source={KIND_ICON[record.kind]} size={18} color={theme.colors.onSurfaceVariant} />
                    <View style={styles.flex}>
                      <Text variant="bodyMedium">{t(`baki.kind.${record.kind}`)}</Text>
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {record.note === null ? formatDate(record.date, language) : `${formatDate(record.date, language)} · ${record.note}`}
                      </Text>
                    </View>
                    <Text variant="titleSmall" style={styles.amount}>
                      {money(record.amountMinor)}
                    </Text>
                  </View>
                  </TouchableRipple>
                </SwipeRow>
              </View>
            ))}
          </Card>
        </Reveal>
      </ScrollView>
      <RowMenu
        testID="party-record-menu"
        menu={
          menuFor === null
            ? null
            : { title: t(`baki.kind.${menuFor.kind}`), detail: `${money(menuFor.amountMinor)} · ${formatDate(menuFor.date, language)}`, items: menuItems(menuFor) }
        }
        onDismiss={() => setMenuFor(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, gap: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  kindChip: { alignSelf: 'flex-start', marginTop: 4 },
  section: { gap: 10 },
  cardContent: { gap: 4 },
  amount: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  record: { paddingHorizontal: 16, paddingVertical: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
