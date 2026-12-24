import type { ComponentProps } from 'react';
import { Chip, useTheme } from 'react-native-paper';

interface SelectChipProps extends Omit<ComponentProps<typeof Chip>, 'showSelectedOverlay' | 'selectedColor' | 'theme'> {
  /** Keeps the chip's own icon when it is chosen, for a menu chip whose icon says what it filters. */
  readonly keepIcon?: boolean;
}

/**
 * A chip that can be chosen. Paper marks a chosen chip with a 12% tint, which is hard to see,
 * above all in the dark theme. Here it is filled with the primary colour, and its icon turns into
 * a check mark so that colour is not the only sign.
 */
export function SelectChip({ selected = false, keepIcon = false, icon, mode, ...rest }: SelectChipProps) {
  const { colors } = useTheme();
  return (
    <Chip
      {...rest}
      selected={selected}
      mode={selected ? 'flat' : mode}
      icon={selected && icon != null && !keepIcon ? 'check' : icon}
      // A flat chip takes its fill, text and icons from these three colours.
      theme={selected && !rest.disabled ? { colors: { secondaryContainer: colors.primary, onSecondaryContainer: colors.onPrimary, primary: colors.onPrimary } } : undefined}
    />
  );
}
