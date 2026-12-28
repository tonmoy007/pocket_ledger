import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, Divider, HelperText, Icon, IconButton, Menu, Portal, ProgressBar, RadioButton, Surface, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { FormDialog } from '@/components/form-dialog';
import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import { formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { MAX_ENTRIES_PER_RECEIPT, MAX_RECEIPTS_PER_ENTRY } from '@/domain/receipt-link/link-rules';
import type { LinkedReceipt, TransactionDetail } from '@/domain/transaction/transaction';
import { categoryLabel } from '@/features/receipt/category-label';
import { useScanFlow } from '@/features/receipt/use-scan-flow';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ReceiptLinkError, type LinkCandidateRow } from '@/services/receipt-link-service';
import { useReceiptLinkService } from '@/services/use-services';
import { useReceiptScanStore, type AttachTarget } from '@/stores/receipt-scan-store';
import { useUndoStore } from '@/stores/undo-store';
import { withAlpha } from '@/theme/color';

import { ReceiptPhotos } from './receipt-photos';

type Money = (minor: number) => string;

const enter = (index: number) => FadeInDown.duration(240).delay(40 * index).reduceMotion(ReduceMotion.System);

/** Its receipts without a list of items typed by hand, which a receipt takes the place of (D-271). */
const realReceipts = (transaction: TransactionDetail) => transaction.receipts.filter((receipt) => !receipt.typed);

/** The entry as the scanner's attach target (D-94). */
export function attachTargetFor(transaction: TransactionDetail, title: string): AttachTarget {
  const receipts = realReceipts(transaction);
  return {
    transactionId: transaction.id,
    expectedUpdatedAt: transaction.updatedAt,
    title,
    amountMinor: transaction.amountMinor,
    transactionDate: transaction.transactionDate,
    merchant: transaction.merchant,
    coveredMinor: receipts.reduce((sum, receipt) => sum + receipt.coveredMinor, 0),
    receiptCount: receipts.length,
    locked: transaction.source === 'receipt',
  };
}

/**
 * The receipts of one entry on its detail screen (D-91 to D-97): "Add the receipt", the bar of
 * what they cover, one card per receipt with Open, Link and Remove, and "Add another". A receipt an
 * earlier version split into entries also offers "Put back as one entry" (D-270).
 */
export function ReceiptsSection({
  transaction,
  title,
  money,
  onChanged,
}: {
  transaction: TransactionDetail;
  title: string;
  money: Money;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const flow = useScanFlow();
  const links = useReceiptLinkService();
  const offerUndo = useUndoStore((state) => state.offer);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [joining, setJoining] = useState(false);
  const [linking, setLinking] = useState<LinkedReceipt | null>(null);

  const canTake = transaction.type === 'expense' && transaction.source !== 'reconcile';
  if (!canTake) return null;

  const scan = async (how: 'camera' | 'gallery') => {
    setProblem(null);
    const store = useReceiptScanStore.getState();
    store.setTarget(attachTargetFor(transaction, title));
    if (how === 'camera') {
      router.push('/receipt/capture');
      return;
    }
    const result = await flow.pickFromGallery('tab');
    if (result === 'cancelled' || result === 'error') {
      useReceiptScanStore.getState().setTarget(null);
      if (result === 'error') setProblem('scan.gallery.error');
    }
  };

  const remove = async (receipt: LinkedReceipt) => {
    setProblem(null);
    try {
      const { undoGroupId } = await links.unlink(receipt.linkId, receipt.linkUpdatedAt);
      offerUndo({ undoId: undoGroupId, kind: 'receipts', receiptAction: 'removed', type: 'expense', transactionId: transaction.id });
      onChanged();
    } catch (error) {
      setProblem(error instanceof ReceiptLinkError ? `attach.error.${error.code}` : 'attach.error.failed');
      onChanged();
    }
  };

  const join = async (receipt: LinkedReceipt) => {
    if (joining) return;
    setJoining(true);
    setProblem(null);
    try {
      const { undoGroupId, entryId } = await links.join(receipt.id);
      offerUndo({ undoId: undoGroupId, kind: 'receipts', receiptAction: 'joined', type: 'expense', transactionId: entryId });
      // This entry may be one of those put into the first: show the one that stayed.
      if (entryId === transaction.id) onChanged();
      else router.replace({ pathname: '/transaction/[id]', params: { id: entryId } });
    } catch (error) {
      setProblem(error instanceof ReceiptLinkError ? `attach.error.${error.code}` : 'attach.error.failed');
      onChanged();
    } finally {
      setJoining(false);
    }
  };

  const receipts = realReceipts(transaction);
  const full = receipts.length >= MAX_RECEIPTS_PER_ENTRY;

  return (
    <View style={styles.section} testID="detail-receipts">
      {receipts.length === 0 ? (
        <MotionView entering={enter(2)}>
          <AddReceiptCard replacesItems={transaction.receipts.length > 0} onScan={() => void scan('camera')} onGallery={() => void scan('gallery')} />
        </MotionView>
      ) : (
        <>
          <MotionView entering={enter(2)}>
            <ReceiptsBar amountMinor={transaction.amountMinor} receipts={receipts} money={money} />
          </MotionView>
          {receipts.map((receipt, index) => (
            <MotionView key={receipt.linkId} entering={enter(3 + index)} layout={LinearTransition.reduceMotion(ReduceMotion.System)}>
              <ReceiptSummaryCard
                receipt={receipt}
                index={index}
                money={money}
                onOpen={() => router.push({ pathname: '/receipt/[id]', params: { id: receipt.id, entryId: transaction.id } })}
                onLink={() => setLinking(receipt)}
                joining={joining}
                onJoin={() => void join(receipt)}
                onRemove={() => void remove(receipt)}
              />
            </MotionView>
          ))}
          {full ? (
            <HelperText type="info" testID="detail-receipts-full">
              {t('attach.error.TOO_MANY_RECEIPTS')}
            </HelperText>
          ) : (
            <View style={styles.addAnother}>
              <Button mode="text" icon="line-scan" testID="detail-add-another" onPress={() => void scan('camera')}>
                {t('receipts.addAnother')}
              </Button>
              <IconButton hitSlop={8} icon="image-multiple" accessibilityLabel={t('receipts.add.gallery')} testID="detail-add-another-gallery" onPress={() => void scan('gallery')} />
            </View>
          )}
        </>
      )}
      {problem ? (
        <HelperText type="error" testID="detail-receipts-error">
          {t(problem)}
        </HelperText>
      ) : null}
      {linking ? (
        <LinkDialog
          receipt={linking}
          entryId={transaction.id}
          money={money}
          onDismiss={() => setLinking(null)}
          onLinked={(groupId, otherId) => {
            setLinking(null);
            offerUndo({ undoId: groupId, kind: 'receipts', receiptAction: 'linked', type: 'expense', transactionId: otherId });
            onChanged();
          }}
        />
      ) : null}
    </View>
  );
}

function AddReceiptCard({ replacesItems, onScan, onGallery }: { replacesItems: boolean; onScan: () => void; onGallery: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Surface elevation={0} style={[styles.card, styles.addCard, { borderColor: theme.colors.outlineVariant }]} testID="detail-add-receipt">
      <View style={[styles.addIcon, { backgroundColor: withAlpha(theme.colors.primary, 0.12) }]}>
        <Icon source="line-scan" size={26} color={theme.colors.primary} />
      </View>
      <View style={styles.flex}>
        <Text variant="titleSmall">{t('receipts.add.title')}</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t(replacesItems ? 'receipts.add.replaces' : 'receipts.add.body')}
        </Text>
      </View>
      <View style={styles.addActions}>
        <Button mode="contained-tonal" icon="camera" compact testID="detail-add-receipt-scan" onPress={onScan}>
          {t('receipts.add.scan')}
        </Button>
        <Button mode="text" icon="image-multiple" compact testID="detail-add-receipt-gallery" onPress={onGallery}>
          {t('receipts.add.gallery')}
        </Button>
      </View>
    </Surface>
  );
}

/** "Receipts cover ৳X of ৳Y": what the receipts explain, never a change to the entry (D-93). */
function ReceiptsBar({ amountMinor: amount, receipts, money }: { amountMinor: number; receipts: readonly LinkedReceipt[]; money: Money }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const covered = receipts.reduce((sum, receipt) => sum + receipt.coveredMinor, 0);
  const gap = amount - covered;
  const status: TranslationKey = gap === 0 ? 'receipts.bar.matches' : gap > 0 ? 'receipts.bar.notCovered' : 'receipts.bar.over';
  return (
    <Surface elevation={0} style={[styles.card, styles.bar, { backgroundColor: theme.colors.elevation.level1 }]} testID="detail-receipts-bar" accessible>
      <View style={styles.row}>
        <Icon source="receipt-text-check-outline" size={20} color={theme.colors.onSurfaceVariant} />
        <Text variant="titleSmall" style={styles.flex}>
          {t(receipts.length === 1 ? 'receipts.bar.title.one' : 'receipts.bar.title', { n: formatCount(receipts.length, language) })}
        </Text>
        <Text variant="labelLarge" style={styles.tabular}>
          {t('receipts.bar.covers', { covered: money(covered), amount: money(amount) })}
        </Text>
      </View>
      <ProgressBar progress={amount > 0 ? Math.min(1, covered / amount) : 0} style={styles.progress} />
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="detail-receipts-status">
        {/* Shown as information only: the entry's amount stays what the user saved. */}
        {t(status, { amount: money(Math.abs(gap)) })}
      </Text>
    </Surface>
  );
}

function ReceiptSummaryCard({
  receipt,
  index,
  money,
  onOpen,
  onLink,
  joining,
  onJoin,
  onRemove,
}: {
  receipt: LinkedReceipt;
  index: number;
  money: Money;
  onOpen: () => void;
  onLink: () => void;
  joining: boolean;
  onJoin: () => void;
  onRemove: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [menu, setMenu] = useState(false);
  const canShare = receipt.totalMinor !== null && receipt.sharedWith + 1 < MAX_ENTRIES_PER_RECEIPT;
  const meta = [
    receipt.receiptDate ? formatDate(receipt.receiptDate, language) : null,
    receipt.items.length > 0 ? t(receipt.items.length === 1 ? 'transactions.items.one' : 'transactions.items', { n: formatCount(receipt.items.length, language) }) : null,
    receipt.origin ? t('receipts.card.scanned') : null,
  ].filter((part): part is string => part !== null);

  return (
    <Surface elevation={0} style={[styles.card, styles.receipt, { backgroundColor: theme.colors.elevation.level1 }]} testID={`detail-receipt-${index}`}>
      <View style={styles.row}>
        <Icon source="receipt-text-outline" size={22} color={theme.colors.primary} />
        <View style={styles.flex}>
          <Text variant="titleSmall" numberOfLines={1}>
            {receipt.merchant ?? t('detail.receipt.title')}
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {meta.join(' · ')}
          </Text>
        </View>
        <View style={styles.amountColumn}>
          <Text variant="titleSmall" style={styles.tabular} testID={`detail-receipt-${index}-covered`}>
            {money(receipt.coveredMinor)}
          </Text>
          {receipt.linkAmountMinor !== null && receipt.totalMinor !== null ? (
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('receipts.card.ofTotal', { total: money(receipt.totalMinor) })}
            </Text>
          ) : null}
        </View>
        <Menu
          visible={menu}
          onDismiss={() => setMenu(false)}
          anchor={
            <IconButton hitSlop={8} icon="dots-vertical" accessibilityLabel={t('receipts.card.more')} testID={`detail-receipt-${index}-menu`} onPress={() => setMenu(true)} />
          }>
          {canShare ? (
            <Menu.Item leadingIcon="link-variant-plus" title={t('receipts.menu.link')} testID={`detail-receipt-${index}-link`} onPress={() => { setMenu(false); onLink(); }} />
          ) : null}
          <Menu.Item leadingIcon="link-variant-off" title={t('receipts.menu.remove')} testID={`detail-receipt-${index}-remove`} onPress={() => { setMenu(false); onRemove(); }} />
        </Menu>
      </View>
      {receipt.sharedWith > 0 ? (
        <View style={[styles.shared, { backgroundColor: withAlpha(theme.colors.tertiary, 0.12) }]} testID={`detail-receipt-${index}-shared`}>
          <Icon source="link-variant" size={14} color={theme.colors.tertiary} />
          <Text variant="labelMedium" style={{ color: theme.colors.tertiary }}>
            {t(receipt.sharedWith === 1 ? 'receipts.card.shared.one' : 'receipts.card.shared', { n: formatCount(receipt.sharedWith, language) })}
          </Text>
        </View>
      ) : null}
      {receipt.splitParts > 0 ? (
        <View style={styles.join}>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('receipts.join.body', { n: formatCount(receipt.splitParts, language) })}
          </Text>
          <ActionButton
            kind="leave"
            mode="outlined"
            compact
            icon="set-merge"
            label={t('receipts.join.action')}
            busyLabel={t('action.saving')}
            status={joining ? 'busy' : 'idle'}
            testID={`detail-receipt-${index}-join`}
            onPress={onJoin}
          />
        </View>
      ) : null}
      <ReceiptPhotos photos={receipt.photos} partCount={receipt.partCount} />
      {receipt.origin ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('edit.lockedByReceipt')}
        </Text>
      ) : null}
      <Divider />
      <Button mode="text" icon="text-box-search-outline" contentStyle={styles.openContent} testID={`detail-receipt-${index}-open`} onPress={onOpen}>
        {t('receipts.card.open')}
      </Button>
    </Surface>
  );
}

/** Link this receipt to another entry for part of its total (D-91, D-93). Every amount is shown first. */
function LinkDialog({
  receipt,
  entryId,
  money,
  onDismiss,
  onLinked,
}: {
  receipt: LinkedReceipt;
  entryId: string;
  money: Money;
  onDismiss: () => void;
  onLinked: (groupId: string, otherId: string) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const links = useReceiptLinkService();
  const [options, setOptions] = useState<LinkCandidateRow[] | null>(null);
  const [chosen, setChosen] = useState<LinkCandidateRow | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const total = receipt.totalMinor ?? 0;
  const date = receipt.receiptDate;

  useEffect(() => {
    let cancelled = false;
    // Without a date or total nothing can be offered; the list shows as empty below.
    if (date === null || total <= 0) return;
    links
      .listHolders(receipt.id)
      .then((holders) => links.findCandidates({ receiptDate: date, totalMinor: total, merchant: receipt.merchant, excludeIds: [entryId, ...holders.map((holder) => holder.transactionId)] }))
      .then(
        (found) => {
          if (!cancelled) setOptions(found.map((candidate) => candidate.entry));
        },
        () => {
          if (!cancelled) setOptions([]);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [links, receipt.id, receipt.merchant, date, total, entryId]);

  const choose = (row: LinkCandidateRow) => {
    setChosen(row);
    setProblem(null);
    setAmount(formatAmountForInput(Math.max(1, Math.min(row.amountMinor, total - 1))));
  };
  const amountMinor = parseAmountToMinor(amount);
  // What this entry keeps when the receipt was its alone (D-91); shown before saving.
  const keeps = receipt.linkAmountMinor === null && amountMinor !== null ? total - amountMinor : null;

  const save = async () => {
    if (chosen === null || amountMinor === null) return;
    setBusy(true);
    setProblem(null);
    try {
      const { undoGroupId } = await links.link({ transactionId: chosen.id, expectedUpdatedAt: chosen.updatedAt, receiptId: receipt.id, amountMinor });
      onLinked(undoGroupId, chosen.id);
    } catch (error) {
      setProblem(error instanceof ReceiptLinkError ? `attach.error.${error.code}` : 'attach.error.failed');
    } finally {
      setBusy(false);
    }
  };

  const label = (row: LinkCandidateRow) =>
    row.merchant ?? (row.categoryName === null ? t('transactions.uncategorized') : categoryLabel({ id: row.categoryId, name: row.categoryName, isDefault: row.categoryIsDefault }, t, row.categoryName));

  return (
    <Portal>
      <FormDialog visible onDismiss={onDismiss} testID="link-dialog">
        <Dialog.Title>{t('receipts.link.title')}</Dialog.Title>
        <Dialog.Content style={styles.dialog}>
          <Text variant="bodyMedium">{t('receipts.link.body', { total: money(total) })}</Text>
          {date === null || total <= 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="link-none">
              {t('receipts.link.none')}
            </Text>
          ) : options === null ? (
            <ProgressBar indeterminate />
          ) : options.length === 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="link-none">
              {t('receipts.link.none')}
            </Text>
          ) : (
            options.map((row) => (
              <TouchableRipple key={row.id} onPress={() => choose(row)} accessibilityRole="radio" accessibilityState={{ selected: chosen?.id === row.id }} testID={`link-option-${row.id}`}>
                <View style={styles.row}>
                  <RadioButton.Android value={row.id} status={chosen?.id === row.id ? 'checked' : 'unchecked'} onPress={() => choose(row)} />
                  <View style={styles.flex}>
                    <Text variant="bodyLarge" numberOfLines={1}>
                      {label(row)}
                    </Text>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {formatDate(row.transactionDate, language)}
                    </Text>
                  </View>
                  <Text variant="titleSmall" style={styles.tabular}>
                    {money(row.amountMinor)}
                  </Text>
                </View>
              </TouchableRipple>
            ))
          )}
          {chosen ? (
            <>
              <TextInput
                mode="outlined"
                dense
                keyboardType="decimal-pad"
                label={t('receipts.link.amount')}
                value={amount}
                testID="link-amount"
                onChangeText={(text) => {
                  setAmount(text);
                  setProblem(null);
                }}
              />
              {keeps !== null && keeps > 0 ? (
                <HelperText type="info" testID="link-keeps">
                  {t('receipts.link.keeps', { amount: money(keeps) })}
                </HelperText>
              ) : null}
            </>
          ) : null}
          {problem ? (
            <HelperText type="error" testID="link-error">
              {t(problem)}
            </HelperText>
          ) : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t('common.cancel')}</Button>
          <ActionButton
            kind="leave"
            compact
            label={t('receipts.link.save')}
            busyLabel={t('action.saving')}
            reason={problem !== null ? t(problem) : undefined}
            status={busy ? 'busy' : problem !== null ? 'failed' : 'idle'}
            disabled={chosen === null || amountMinor === null}
            testID="link-save"
            onPress={() => void save()}
          />
        </Dialog.Actions>
      </FormDialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: 12 },
  card: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14 },
  addCard: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed' },
  addIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  addActions: { flexDirection: 'row', gap: 4, width: '100%', justifyContent: 'flex-end' },
  bar: { gap: 8 },
  progress: { height: 6, borderRadius: 3 },
  receipt: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amountColumn: { alignItems: 'flex-end' },
  tabular: { fontVariant: ['tabular-nums'] },
  shared: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  join: { gap: 8, alignItems: 'flex-start' },
  openContent: { minHeight: 44 },
  addAnother: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  dialog: { gap: 10 },
});
