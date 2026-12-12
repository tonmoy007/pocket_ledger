import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { Text, useTheme, type TextProps } from 'react-native-paper';

import { splitAmount } from '@/domain/money/money';

/**
 * An amount with tabular digits and a smaller, muted "৳" (docs/ui-rules.md §3), so columns of
 * figures line up and the number reads first. The text stays one string for screen readers.
 */
export function MoneyText({
  value,
  style,
  symbolScale = 0.62,
  ...props
}: Omit<TextProps<never>, 'children' | 'ref'> & {
  /** Text from `formatAmount` or a masked amount. */
  value: string;
  style?: StyleProp<TextStyle>;
  /** Size of the symbol against the digits. */
  symbolScale?: number;
}) {
  const theme = useTheme();
  const parts = splitAmount(value);
  const variant = props.variant;
  const size = StyleSheet.flatten(style)?.fontSize ?? (variant === undefined ? undefined : theme.fonts[variant].fontSize);
  return (
    <Text {...props} style={[styles.tabular, style]}>
      {parts.sign}
      {parts.symbol === '' ? null : (
        <Text style={[styles.symbol, size === undefined ? null : { fontSize: Math.round(size * symbolScale) }]}>{parts.symbol}</Text>
      )}
      {parts.value}
    </Text>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  symbol: {
    opacity: 0.6,
    fontWeight: '400',
  },
});
