import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';

import { useTranslation } from '@/localization/i18n';
import { SUBTLE_RIPPLE } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';

import { BottomSheet } from './bottom-sheet';

export interface RowMenuItem {
  readonly key: string;
  readonly icon: string;
  readonly label: string;
  readonly danger?: boolean;
  readonly onPress: () => void;
}

export interface RowMenuContent {
  readonly title: string;
  /** One line under the title, such as the amount and date. */
  readonly detail?: string;
  readonly items: readonly RowMenuItem[];
}

/** The long-tap menu of a list row (D-254): what the row is, then what can be done with it. Null is closed. */
export function RowMenu({ menu, onDismiss, testID }: { menu: RowMenuContent | null; onDismiss: () => void; testID: string }) {
  const { t } = useTranslation();
  const colors = useAppColors();
  // The last menu stays drawn while the sheet slides out.
  const [shown, setShown] = useState(menu);
  if (menu !== null && menu !== shown) setShown(menu);
  return (
    <BottomSheet visible={menu !== null} onDismiss={onDismiss} testID={testID} accessibilityLabel={t('common.close')}>
      {shown === null ? null : (
        <View>
          <View style={styles.header}>
            <Text variant="titleMedium" numberOfLines={2} accessibilityRole="header">
              {shown.title}
            </Text>
            {shown.detail === undefined ? null : (
              <Text variant="bodyMedium" style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
                {shown.detail}
              </Text>
            )}
          </View>
          {shown.items.map((item) => {
            const ink = item.danger ? colors.error : colors.onSurface;
            return (
              <TouchableRipple
                key={item.key}
                style={styles.item}
                borderless
                rippleColor={SUBTLE_RIPPLE}
                accessibilityRole="button"
                testID={`${testID}-${item.key}`}
                onPress={() => {
                  onDismiss();
                  item.onPress();
                }}>
                <View style={styles.itemRow}>
                  <Icon source={item.icon} size={22} color={item.danger ? colors.error : colors.onSurfaceVariant} />
                  <Text variant="bodyLarge" style={[styles.label, { color: ink }]}>
                    {item.label}
                  </Text>
                </View>
              </TouchableRipple>
            );
          })}
        </View>
      )}
    </BottomSheet>
  );
}

/**
 * Long tap for a row, and the same choices as named actions for a screen reader, which can reach
 * neither a swipe nor a long tap. Spread on the row's touchable.
 */
export function rowActionProps(
  items: () => readonly RowMenuItem[],
  open: () => void,
): {
  readonly onLongPress: () => void;
  readonly accessibilityActions: readonly AccessibilityActionInfo[];
  readonly onAccessibilityAction: (event: AccessibilityActionEvent) => void;
} {
  return {
    onLongPress: () => {
      void Haptics.selectionAsync().catch(() => undefined);
      open();
    },
    accessibilityActions: items().map((item) => ({ name: item.key, label: item.label })),
    onAccessibilityAction: (event) => {
      items()
        .find((item) => item.key === event.nativeEvent.actionName)
        ?.onPress();
    },
  };
}

const styles = StyleSheet.create({
  header: { gap: 2, paddingBottom: 8 },
  item: { borderRadius: 12, marginHorizontal: -8 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: 8, paddingVertical: 8 },
  label: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
});
