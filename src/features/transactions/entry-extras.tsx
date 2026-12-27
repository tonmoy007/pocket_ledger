import * as Clipboard from 'expo-clipboard';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, HelperText, Icon, SegmentedButtons, Switch, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import type { LocalDate } from '@/domain/date/local-date';
import { draftOf, readPastedMessages, type PasteDraft, type PastedMessage } from '@/domain/habit/paste-message';
import { formatAmount } from '@/domain/money/money';
import type { Sphere } from '@/domain/transaction/transaction';
import { currencyNameKey } from '@/features/currency/currency-labels';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';

const SHOW = FadeIn.duration(200).reduceMotion(ReduceMotion.System);
const HIDE = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

/** What the entry form keeps from a paste: never the text itself (SRS §23.5.12). */
export interface PastedFill {
  readonly draft: PasteDraft;
  /** SHA-256 of `provider:REFERENCE`, lower-case hex; null when the message had no reference. */
  readonly hash: string | null;
  /** An entry saved earlier from the same message. */
  readonly duplicateOf: { readonly date: string } | null;
}

interface PasteButtonProps {
  readonly today: LocalDate;
  readonly findPasted: (hash: string) => Promise<{ readonly id: string; readonly date: string } | null>;
  readonly onFill: (fill: PastedFill) => void;
}

/**
 * Paste-a-Message (SRS §23.5.12). The clipboard is read only here, when the user presses Paste.
 * The text stays in this function: it is parsed, the reference is hashed, and the text is dropped.
 */
export function PasteButton({ today, findPasted, onFill }: PasteButtonProps) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [busy, setBusy] = useState(false);
  /** Several bank messages in one paste: the user picks the one to note. Held only while this screen is open. */
  const [several, setSeveral] = useState<{ readonly messages: readonly PastedMessage[]; readonly unread: number } | null>(null);

  const fill = async (message: PastedMessage) => {
    setProblem(null);
    try {
      const hash = message.reference === null ? null : await digestStringAsync(CryptoDigestAlgorithm.SHA256, message.reference);
      const duplicateOf = hash === null ? null : await findPasted(hash);
      Haptics.selectionAsync().catch(() => undefined);
      onFill({ draft: draftOf(message, today), hash, duplicateOf: duplicateOf === null ? null : { date: duplicateOf.date } });
    } catch {
      setProblem('paste.failed');
    }
  };

  const paste = async () => {
    setBusy(true);
    setProblem(null);
    setSeveral(null);
    try {
      const result = readPastedMessages(await Clipboard.getStringAsync());
      if (result.status !== 'read') {
        setProblem(result.status === 'empty' ? 'paste.empty' : result.status === 'too_long' ? 'paste.tooLong' : 'paste.unknown');
        return;
      }
      // Every template reads taka (bKash, Nagad, Rocket, local banks); an amount is never converted.
      if (moneyFormat.currency !== 'BDT') {
        setProblem('paste.otherCurrency');
        return;
      }
      const [first] = result.messages;
      if (result.messages.length === 1 && result.unread === 0 && first !== undefined) await fill(first);
      else setSeveral({ messages: result.messages, unread: result.unread });
    } catch {
      setProblem('paste.failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.paste}>
      <ActionButton kind="stay" mode="outlined" compact icon="clipboard-text-outline" label={t('paste.button')} busyLabel={t('action.reading')} status={busy ? 'busy' : 'idle'} testID="entry-paste" onPress={() => void paste()} />
      {problem !== null ? (
        <MotionView entering={SHOW} exiting={HIDE}>
          <HelperText type="info" testID="entry-paste-problem">
            {t(problem, { currency: t(currencyNameKey(moneyFormat.currency)) })}
          </HelperText>
        </MotionView>
      ) : null}
      {several !== null ? (
        <MotionView entering={SHOW} exiting={HIDE} style={[styles.note, { backgroundColor: theme.colors.surfaceVariant }]} testID="entry-paste-several">
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('paste.several')}
          </Text>
          <View style={styles.chips}>
            {several.messages.map((message, index) => {
              const facts = [
                t(message.kind === 'bank_credit' ? 'paste.kind.deposit' : 'paste.kind.withdrawal', { amount: formatAmount(message.amountMinor, moneyFormat) }),
                ...(message.date === null ? [] : [formatDate(message.date, language)]),
              ];
              return (
                <Chip key={`${index}-${message.reference ?? message.amountText}`} compact testID={`entry-paste-pick-${index}`} onPress={() => void fill(message)}>
                  {facts.join(' · ')}
                </Chip>
              );
            })}
          </View>
          {several.unread > 0 ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="entry-paste-several-unread">
              {t('paste.several.unread', { n: formatCount(several.unread, language) })}
            </Text>
          ) : null}
        </MotionView>
      ) : null}
    </View>
  );
}

interface PastedNoteProps {
  readonly fill: PastedFill;
  readonly feeAdded: boolean;
  readonly money: (minor: number) => string;
  readonly onAddFee: () => void;
  /** The message is about the user's own money: record it as a move between wallets instead (D-264). */
  readonly onMove: () => void;
}

/** What came from the message, the fee offer and a duplicate warning. */
export function PastedNote({ fill, feeAdded, money, onAddFee, onMove }: PastedNoteProps) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const { draft } = fill;
  return (
    <MotionView entering={SHOW} exiting={HIDE} style={[styles.note, { backgroundColor: theme.colors.secondaryContainer }]} testID="entry-pasted">
      <View style={styles.row}>
        <Icon source="clipboard-check-outline" size={18} color={theme.colors.onSecondaryContainer} />
        <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSecondaryContainer }]}>
          {t(draft.feeOnly ? 'paste.filledFee' : 'paste.filled')}
        </Text>
      </View>
      {fill.duplicateOf !== null ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSecondaryContainer }} testID="entry-paste-duplicate">
          {t('paste.duplicate', { date: formatDate(fill.duplicateOf.date, language) })}
        </Text>
      ) : null}
      {(draft.feeMinor !== null && !draft.feeOnly && !feeAdded) || draft.move !== null ? (
        <View style={styles.chips}>
          {draft.feeMinor !== null && !draft.feeOnly && !feeAdded ? (
            <Chip icon="plus" compact testID="entry-paste-fee" onPress={onAddFee}>
              {t('paste.addFee', { amount: money(draft.feeMinor) })}
            </Chip>
          ) : null}
          {draft.move !== null ? (
            <Chip icon="swap-horizontal" compact testID="entry-paste-move" onPress={onMove}>
              {t('paste.move')}
            </Chip>
          ) : null}
        </View>
      ) : null}
    </MotionView>
  );
}

interface ShortcutProps {
  readonly onLent: () => void;
  readonly onBorrowed: () => void;
  readonly onWish: () => void;
  readonly onMove: () => void;
}

/** Not an expense? Lending, borrowing, a wish and a move between wallets go to their own lists and never count as spending. */
export function EntryShortcuts({ onLent, onBorrowed, onWish, onMove }: ShortcutProps) {
  const { t } = useTranslation();
  return (
    <View style={styles.chips}>
      <Chip icon="hand-coin-outline" compact testID="entry-to-lent" onPress={onLent}>
        {t('entry.shortcut.lent')}
      </Chip>
      <Chip icon="hand-extended-outline" compact testID="entry-to-borrowed" onPress={onBorrowed}>
        {t('entry.shortcut.borrowed')}
      </Chip>
      <Chip icon="timer-sand" compact testID="entry-to-wish" onPress={onWish}>
        {t('entry.shortcut.wish')}
      </Chip>
      <Chip icon="swap-horizontal" compact testID="entry-to-move" onPress={onMove}>
        {t('entry.shortcut.move')}
      </Chip>
    </View>
  );
}

/** On credit at this shop: an expense now, paid later; Baki Khata keeps it open (SRS §23.5.11). */
export function ShopCreditSwitch({ value, merchantMissing, onChange }: { value: boolean; merchantMissing: boolean; onChange: (value: boolean) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View>
      <View style={styles.row}>
        <Icon source="store-clock-outline" size={20} color={theme.colors.onSurfaceVariant} />
        <View style={styles.flex}>
          <Text variant="bodyMedium">{t('entry.shopCredit')}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('entry.shopCredit.help')}
          </Text>
        </View>
        <Switch value={value} testID="entry-shop-credit" accessibilityLabel={t('entry.shopCredit')} onValueChange={onChange} />
      </View>
      {value && merchantMissing ? (
        <HelperText type="error" testID="entry-shop-credit-merchant">
          {t('entry.shopCredit.merchant')}
        </HelperText>
      ) : null}
    </View>
  );
}

/** Ghor / Dokan, shown only in business mode (SRS §23.5.13). */
export function SphereToggle({ value, onChange }: { value: Sphere; onChange: (value: Sphere) => void }) {
  const { t } = useTranslation();
  return (
    <SegmentedButtons
      value={value}
      density="small"
      onValueChange={(next) => {
        if (next === 'household' || next === 'business') onChange(next);
      }}
      buttons={[
        { value: 'household', label: t('sphere.household'), icon: 'home-outline', testID: 'entry-sphere-household' },
        { value: 'business', label: t('sphere.business'), icon: 'storefront-outline', testID: 'entry-sphere-business' },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  paste: { gap: 2 },
  note: { borderRadius: 12, padding: 12, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
