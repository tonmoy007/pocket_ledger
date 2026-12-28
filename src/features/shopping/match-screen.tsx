import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, IconButton, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { ActionButton, type ActionStatus } from '@/components/action-button';
import { StateView } from '@/components/state-view';
import { formatAmount } from '@/domain/money/money';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { useLoaded } from '@/features/loop/use-loaded';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { MatchChoice, MatchGroup } from '@/services/receipt-match-service';
import type { ItemOffer } from '@/services/shopping-service';
import { useReceiptMatchService } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useReloadOnShoppingChange, useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { ItemPicker, type Picked } from './item-picker';
import { ItemPicture } from './item-picture';
import { useItemImages } from './use-item-images';

const SECTIONS = ['guess', 'unknown', 'matched', 'left'] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TITLE: Readonly<Record<Section, TranslationKey>> = {
  guess: 'shopping.match.section.guess',
  unknown: 'shopping.match.section.unknown',
  matched: 'shopping.match.section.matched',
  left: 'shopping.match.section.left',
};

type Row = { readonly kind: 'section'; readonly section: Section; readonly groups: readonly MatchGroup[] } | { readonly kind: 'group'; readonly group: MatchGroup };

function offerChoice(item: ItemOffer): MatchChoice {
  return { kind: 'offer', itemId: item.itemId, builtinKey: item.builtinKey };
}

/**
 * Which item each printed name is (D-224): one receipt, or every receipt when opened from All items.
 * A guess counts only after a tap, and nothing is saved before Done. A row stays in its section
 * while it is answered, so the list does not move under the finger.
 */
export function MatchScreen() {
  const params = useLocalSearchParams<{ receiptId?: string }>();
  const receiptId = typeof params.receiptId === 'string' && params.receiptId.length > 0 ? params.receiptId : null;
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useReceiptMatchService();
  const changed = useShoppingStore((state) => state.changed);
  const load = useCallback(async () => {
    await service.matchSure(receiptId);
    return service.view(receiptId);
  }, [service, receiptId]);
  const { state, reload } = useLoaded(load);
  useReloadOnShoppingChange(reload);
  const [picks, setPicks] = useState<ReadonlyMap<string, Picked>>(new Map());
  const [picking, setPicking] = useState<MatchGroup | null>(null);
  const images = useItemImages();
  const [status, setStatus] = useState<ActionStatus>('idle');

  if (state.status === 'loading') return <StateView loading skeleton="list" title={t('shopping.match.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('shopping.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { groups, merchant, boughtOn } = state.value;
  if (groups.length === 0) {
    return (
      <StateView
        icon="receipt-text-outline"
        title={t('shopping.match.empty.title')}
        body={t('shopping.match.empty.body')}
        testID="shopping-match-empty"
        action={
          <Button
            mode="contained"
            onPress={() => {
              useReceiptScanStore.getState().setTarget(null);
              router.navigate('/scan');
            }}>
            {t('shopping.match.empty.action')}
          </Button>
        }
      />
    );
  }

  const pick = (entries: readonly (readonly [string, Picked | null])[]) => {
    const next = new Map(picks);
    for (const [key, picked] of entries) {
      if (picked === null) next.delete(key);
      else next.set(key, picked);
    }
    setPicks(next);
    setStatus('idle');
  };
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });

  const done = () => {
    setStatus('busy');
    service.confirm({ receiptId, answers: [...picks].map(([key, { choice }]) => ({ key, choice })) }).then(
      (confirmed) => {
        router.back();
        changed();
        const { rows, names } = confirmed;
        if (rows.length + names.length === 0) return;
        useToastStore.getState().show({
          message: rows.length === 0 ? t('shopping.match.saved') : t(rows.length === 1 ? 'shopping.match.cleared.one' : 'shopping.match.cleared', { n: formatCount(rows.length, language) }),
          tone: 'neutral',
          testID: 'shopping-toast',
          action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.undoConfirm(confirmed).then(changed, failed) },
        });
      },
      () => setStatus('failed'),
    );
  };

  const rows: Row[] = SECTIONS.flatMap((section) => {
    const own = groups.filter((group) => group.status === section);
    return own.length === 0 ? [] : [{ kind: 'section' as const, section, groups: own }, ...own.map((group) => ({ kind: 'group' as const, group }))];
  });

  const sectionRow = ({ section, groups: own }: { section: Section; groups: readonly MatchGroup[] }) => {
    const waiting = own.filter((group) => !picks.has(group.key));
    const clear = waiting.filter((group) => group.clear);
    return (
      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          {t(SECTION_TITLE[section])}
        </Text>
        {section === 'guess' && clear.length > 1 ? (
          <Button compact testID="shopping-match-all" onPress={() => pick(clear.flatMap((group) => (group.item === null ? [] : [[group.key, { choice: offerChoice(group.item), item: group.item }] as const])))}>
            {t(clear.length < waiting.length ? 'shopping.match.clearYes' : 'shopping.match.allYes', { n: formatCount(clear.length, language) })}
          </Button>
        ) : null}
        {section === 'unknown' && waiting.length > 1 ? (
          <Button compact testID="shopping-match-leave-rest" onPress={() => pick(waiting.map((group) => [group.key, { choice: { kind: 'leave' }, item: null }] as const))}>
            {t('shopping.match.leaveRest')}
          </Button>
        ) : null}
      </View>
    );
  };

  const groupRow = (group: MatchGroup) => {
    const picked = picks.get(group.key);
    const item = picked === undefined ? group.item : picked.item;
    const left = picked === undefined ? group.status === 'left' : picked.choice.kind === 'leave';
    const asked = group.status === 'guess' && picked === undefined;
    const name = item === null ? null : itemDisplayName(item, language);
    const caption = left ? t('shopping.match.leave') : name === null ? t('shopping.match.choose') : asked ? t('shopping.match.isThis', { name }) : name;
    const guess = group.status === 'guess' ? group.item : null;
    const accepted = picked !== undefined && picked.choice.kind !== 'leave';
    return (
      <View style={[styles.row, { borderColor: theme.colors.outlineVariant }]}>
        <TouchableRipple
          style={styles.flex}
          rippleColor={SUBTLE_RIPPLE}
          accessibilityRole="button"
          accessibilityLabel={`${group.printed}. ${caption}`}
          accessibilityHint={t('shopping.match.pick', { printed: group.printed })}
          testID={`shopping-match-row-${group.key}`}
          onPress={() => setPicking(group)}>
          <View style={styles.main}>
            <ItemPicture item={item ?? { name: '?', builtinKey: null, icon: 'help' }} image={item?.itemId == null ? undefined : images.get(item.itemId)} />
            <View style={styles.flex}>
              <Text variant="bodyLarge" style={{ color: left || name === null ? theme.colors.onSurfaceVariant : theme.colors.onSurface }}>
                {caption}
              </Text>
              <Text variant="bodySmall" numberOfLines={2} style={{ color: theme.colors.onSurfaceVariant }}>
                {group.printed}
              </Text>
              {group.lines > 1 ? (
                <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                  {t('shopping.match.times', { n: formatCount(group.lines, language) })}
                </Text>
              ) : null}
            </View>
            <Text variant="bodyMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
              {formatAmount(group.totalMinor, moneyFormat)}
            </Text>
          </View>
        </TouchableRipple>
        {guess !== null ? (
          <IconButton
            icon={accepted ? 'check-circle' : 'check'}
            mode={accepted ? 'contained' : 'outlined'}
            size={22}
            hitSlop={6}
            selected={accepted}
            accessibilityLabel={t(accepted ? 'shopping.match.notYes' : 'shopping.match.yes', { printed: group.printed, name: name ?? itemDisplayName(guess, language) })}
            testID={`shopping-match-yes-${group.key}`}
            onPress={() => pick([[group.key, accepted ? null : { choice: offerChoice(guess), item: guess }]])}
          />
        ) : null}
      </View>
    );
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]} testID="shopping-match-screen">
      <FlashList
        data={rows}
        extraData={picks}
        keyExtractor={(row) => (row.kind === 'section' ? `section-${row.section}` : row.group.key)}
        getItemType={(row) => row.kind}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text variant="titleLarge" numberOfLines={1}>
              {receiptId === null ? t('shopping.match.earlier') : (merchant ?? t('receipt.title'))}
            </Text>
            {boughtOn !== null ? (
              <Text variant="bodyMedium" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                {formatDate(boughtOn, language)}
              </Text>
            ) : null}
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('shopping.match.body')}
            </Text>
          </View>
        }
        renderItem={({ item: row }) => (row.kind === 'section' ? sectionRow(row) : groupRow(row.group))}
      />
      <View style={[styles.footer, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}>
        <ActionButton label={t('shopping.match.done')} busyLabel={t('action.saving')} failedLabel={t('action.saveFailed')} kind="leave" status={status} testID="shopping-match-done" onPress={done} />
      </View>
      <ItemPicker
        group={picking}
        onClose={() => setPicking(null)}
        onPick={(group, picked) => {
          setPicking(null);
          pick([[group.key, picked]]);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  header: { paddingTop: 12, gap: 4 },
  section: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: 16 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 8 },
  tabular: { fontVariant: ['tabular-nums'] },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
