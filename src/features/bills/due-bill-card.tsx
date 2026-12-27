import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Surface, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeInDown, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import type { LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { useTranslation } from '@/localization/i18n';
import type { DueBill } from '@/services/recurring-service';

import { billText, dueText, shortDate } from './bill-text';

const ENTER = FadeInDown.duration(280).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(180).reduceMotion(ReduceMotion.System);
const LAYOUT = LinearTransition.duration(220).reduceMotion(ReduceMotion.System);
const SWAP = FadeIn.duration(200).reduceMotion(ReduceMotion.System);

interface DueBillCardProps {
  readonly due: DueBill;
  readonly today: LocalDate;
  readonly busy: boolean;
  /** Amounts hidden on Home. */
  readonly money?: (minor: number) => string;
  readonly onPaid: (due: DueBill) => void;
  readonly onPaidDifferent: (due: DueBill) => void;
  readonly onSkip: (due: DueBill) => void;
  readonly onLink: (due: DueBill) => void;
  readonly onOpen?: (due: DueBill) => void;
}

/**
 * Bill Diyechi? (SRS §23.5.15): one card per due date with Paid, Paid with a different amount,
 * and Not this time. When an entry already looks like the payment it asks first, and links only
 * on Yes. Overdue wording is plain: no red, no "missed". Income that repeats uses the same card
 * with Received (D-256).
 */
export function DueBillCard({ due, today, busy, money: hiddenMoney, onPaid, onPaidDifferent, onSkip, onLink, onOpen }: DueBillCardProps) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const [askMatch, setAskMatch] = useState(true);
  const money = hiddenMoney ?? ((minor: number) => formatAmount(minor, moneyFormat));
  const amount = money(due.usual.amountMinor);
  const when = dueText(due.daysFromToday, due.dueDate, t, language, today, due.bill.type);
  const words = billText(due.bill.type);
  const match = askMatch ? due.likelyPayment : null;
  const variable = due.usual.isVariable;
  const id = `bill-card-${due.bill.id}`;

  return (
    <MotionView entering={ENTER} exiting={EXIT} layout={LAYOUT}>
      <Surface
        mode="flat"
        elevation={1}
        style={[styles.card, { backgroundColor: theme.colors.tertiaryContainer }]}
        accessibilityLabel={t(words.cardLabel)}
        testID={id}>
        <View style={styles.header}>
          <View style={[styles.icon, { backgroundColor: theme.colors.tertiary }]}>
            <Icon source="calendar-clock" size={22} color={theme.colors.onTertiary} />
          </View>
          <View style={styles.flex}>
            <Text
              variant="titleMedium"
              numberOfLines={1}
              style={{ color: theme.colors.onTertiaryContainer }}
              onPress={onOpen ? () => onOpen(due) : undefined}>
              {due.bill.name}
            </Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onTertiaryContainer }} testID={`${id}-when`}>
              {`${t('bills.card.about', { amount })} · ${when}`}
            </Text>
          </View>
        </View>

        {match !== null ? (
          <MotionView key="match" entering={SWAP} style={styles.body}>
            <Text variant="bodyMedium" style={{ color: theme.colors.onTertiaryContainer }} testID={`${id}-looks-paid`}>
              {t(words.looksPaid, { date: shortDate(match.date, language, today), amount: money(match.amountMinor) })}
            </Text>
            <View style={styles.buttons}>
              <ActionButton
                kind="leave"
                compact
                mode="contained"
                icon="link-variant"
                buttonColor={theme.colors.tertiary}
                textColor={theme.colors.onTertiary}
                label={t('bills.card.looksPaid.yes')}
                busyLabel={t('action.saving')}
                failedLabel={t('common.retry')}
                status={busy ? 'busy' : 'idle'}
                testID={`${id}-link-yes`}
                onPress={() => onLink(due)}
              />
              <Button mode="text" disabled={busy} textColor={theme.colors.onTertiaryContainer} testID={`${id}-link-no`} onPress={() => setAskMatch(false)}>
                {t('bills.card.looksPaid.no')}
              </Button>
            </View>
          </MotionView>
        ) : (
          <MotionView key="pay" entering={SWAP} style={styles.body}>
            {variable ? (
              <Text variant="bodySmall" style={{ color: theme.colors.onTertiaryContainer }}>
                {t('bills.card.variableHint')}
              </Text>
            ) : null}
            <View style={styles.buttons}>
              {variable ? (
                <>
                  <ActionButton
                    kind="leave"
                    compact
                    mode="contained"
                    icon="numeric"
                    buttonColor={theme.colors.tertiary}
                    textColor={theme.colors.onTertiary}
                    label={t(words.paidDifferent)}
                    busyLabel={t('action.saving')}
                    failedLabel={t('common.retry')}
                    status={busy ? 'busy' : 'idle'}
                    testID={`${id}-paid-different`}
                    onPress={() => onPaidDifferent(due)}
                  />
                  <Button mode="outlined" disabled={busy} textColor={theme.colors.onTertiaryContainer} testID={`${id}-paid`} onPress={() => onPaid(due)}>
                    {t(words.paidAmount, { amount })}
                  </Button>
                </>
              ) : (
                <>
                  <ActionButton
                    kind="leave"
                    compact
                    mode="contained"
                    icon="check"
                    buttonColor={theme.colors.tertiary}
                    textColor={theme.colors.onTertiary}
                    label={t(words.paid)}
                    busyLabel={t('action.saving')}
                    failedLabel={t('common.retry')}
                    status={busy ? 'busy' : 'idle'}
                    testID={`${id}-paid`}
                    onPress={() => onPaid(due)}
                  />
                  <Button
                    mode="outlined"
                    disabled={busy}
                    textColor={theme.colors.onTertiaryContainer}
                    testID={`${id}-paid-different`}
                    onPress={() => onPaidDifferent(due)}>
                    {t(words.paidDifferent)}
                  </Button>
                </>
              )}
              <Button mode="text" disabled={busy} textColor={theme.colors.onTertiaryContainer} testID={`${id}-skip`} onPress={() => onSkip(due)}>
                {t('bills.card.notThisTime')}
              </Button>
            </View>
          </MotionView>
        )}
      </Surface>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  body: {
    gap: 8,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
