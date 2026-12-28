import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TouchableRipple, useTheme } from 'react-native-paper';

import { useTranslation } from '@/localization/i18n';
import { SUBTLE_RIPPLE } from '@/theme/motion';

/**
 * One bought item in a list (D-297): its picture, what it is, and what was paid at the right edge, so
 * the amounts of a card line up. The whole row is one target.
 */
export function ItemRow({
  picture,
  name,
  detail,
  check = false,
  amount,
  selected = false,
  hint,
  testID,
  onPress,
}: {
  picture: ReactNode;
  name: string;
  /** Category or quantity, in small print under the name. */
  detail?: string | null;
  /** The app is not sure of its category. */
  check?: boolean;
  amount: string;
  selected?: boolean;
  hint: string;
  testID: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <TouchableRipple
      borderless
      rippleColor={SUBTLE_RIPPLE}
      style={[styles.touch, selected ? { backgroundColor: theme.colors.secondaryContainer } : null]}
      accessibilityRole="button"
      accessibilityHint={hint}
      testID={testID}
      onPress={onPress}>
      <View style={styles.row}>
        {picture}
        <View style={styles.flex}>
          <Text variant="bodyMedium" numberOfLines={2}>
            {name}
          </Text>
          {detail != null && detail.length > 0 ? (
            <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
              {detail}
            </Text>
          ) : null}
        </View>
        {check ? (
          <Text variant="labelMedium" style={{ color: theme.colors.tertiary }}>
            {t('lines.check')}
          </Text>
        ) : null}
        <Text variant="bodyMedium" style={styles.tabular}>
          {amount}
        </Text>
      </View>
    </TouchableRipple>
  );
}

/** The width of a picture in a row; the category icon above it takes the same. */
export const ROW_PICTURE = 32;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  touch: { borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
});
