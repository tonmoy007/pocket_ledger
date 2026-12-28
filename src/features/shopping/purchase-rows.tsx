import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text, TouchableRipple, useTheme } from 'react-native-paper';

import type { LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { shortDate } from '@/features/bills/bill-text';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemDetail } from '@/services/shopping-service';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { amountText } from './shopping-text';

/** The days an item was bought, newest first. A purchase from a receipt, or from the items of an entry, opens it. */
export function PurchaseRows({ purchases, today }: { purchases: ItemDetail['purchases']; today: LocalDate }) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  return purchases.map((purchase) => {
    const { receiptId, entryId } = purchase;
    const date = shortDate(purchase.boughtOn, language, today);
    const open =
      receiptId !== null
        ? () => router.push({ pathname: '/receipt/[id]', params: { id: receiptId } })
        : entryId !== null
          ? () => router.push({ pathname: '/transaction/[id]', params: { id: entryId } })
          : null;
    const gap = purchase.gapDays === null ? null : t(purchase.gapDays === 1 ? 'shopping.item.gap.one' : 'shopping.item.gap', { n: formatCount(purchase.gapDays, language) });
    const details = [purchase.merchant, gap].filter((part) => part !== null).join(' · ');
    const amount = purchase.amount === null ? null : amountText(purchase.amount, t, language);
    const paid = purchase.paidMinor === null ? null : formatAmount(purchase.paidMinor, moneyFormat);
    return (
      <TouchableRipple
        key={purchase.id}
        rippleColor={SUBTLE_RIPPLE}
        disabled={open === null}
        accessibilityRole={open === null ? undefined : 'button'}
        accessibilityHint={open === null ? undefined : t(receiptId === null ? 'shopping.item.openEntry' : 'shopping.item.openReceipt', { date })}
        testID={`shopping-purchase-${purchase.id}`}
        onPress={open ?? undefined}>
        <View style={[styles.purchase, { borderColor: theme.colors.outlineVariant }]}>
          <View style={styles.flex}>
            <Text variant="bodyLarge" style={styles.tabular}>
              {date}
            </Text>
            {details.length > 0 ? (
              <Text variant="bodySmall" numberOfLines={1} style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                {details}
              </Text>
            ) : null}
            {purchase.printed !== null ? (
              <Text variant="bodySmall" numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }} testID={`shopping-purchase-${purchase.id}-printed`}>
                {purchase.printed}
              </Text>
            ) : null}
          </View>
          <View style={styles.figures}>
            {paid !== null || amount !== null ? (
              <Text variant="bodyLarge" style={styles.tabular}>
                {paid ?? amount}
              </Text>
            ) : null}
            {paid !== null && amount !== null ? (
              <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                {amount}
              </Text>
            ) : null}
          </View>
        </View>
      </TouchableRipple>
    );
  });
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  purchase: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  figures: { alignItems: 'flex-end' },
  tabular: { fontVariant: ['tabular-nums'] },
});
