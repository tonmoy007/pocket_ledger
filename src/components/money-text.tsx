import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import { Text, useTheme, type TextProps } from 'react-native-paper';

import { splitAmount } from '@/domain/money/money';
import { useSettingsStore } from '@/stores/settings-store';

/**
 * An amount with tabular digits and a smaller, muted currency symbol (docs/ui-rules.md §3), so columns of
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
  const parts = splitAmount(value, useSettingsStore((state) => state.currency.symbol));
  const variant = props.variant;
  const flat = StyleSheet.flatten(style);
  const size = flat?.fontSize ?? (variant === undefined ? undefined : theme.fonts[variant].fontSize);
  const color = flat?.color ?? theme.colors.onSurface;
  // A masked value ("৳ ••••") has no digits to sit on, so centre the small symbol on the dots.
  if (/^[\s•]+$/.test(parts.value)) {
    const { color: _color, textAlign, opacity, minWidth, ...textStyle } = flat ?? {};
    return (
      <View
        accessible
        accessibilityLabel={props.accessibilityLabel ?? value}
        testID={props.testID}
        style={[
          styles.maskedRow,
          minWidth === undefined ? null : { minWidth },
          textAlign === 'right' ? styles.maskedEnd : null,
          opacity === undefined ? null : { opacity },
        ]}>
        {parts.symbol === '' ? null : (
          <Text style={[styles.symbol, { color }, size === undefined ? null : { fontSize: Math.round(size * symbolScale) }]}>
            {parts.sign}
            {parts.symbol}
          </Text>
        )}
        <Text
          variant={props.variant}
          numberOfLines={props.numberOfLines}
          adjustsFontSizeToFit={props.adjustsFontSizeToFit}
          style={[styles.tabular, textStyle, { color }]}>
          {parts.value.trim()}
        </Text>
      </View>
    );
  }
  return (
    <Text {...props} style={[styles.tabular, style]}>
      {/* Paper gives every Text `textAlign: 'left'`, and iOS aligns the line by its first piece, the symbol. */}
      {parts.symbol === '' ? null : (
        <Text style={[styles.symbol, { color, textAlign: flat?.textAlign ?? 'left' }, size === undefined ? null : { fontSize: Math.round(size * symbolScale) }]}>
          {parts.sign}
          {parts.symbol}
        </Text>
      )}
      {parts.value}
    </Text>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  maskedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  maskedEnd: {
    justifyContent: 'flex-end',
  },
  symbol: {
    opacity: 0.6,
    fontWeight: '400',
  },
});
