import { useEffect, type ReactNode } from "react";
import {
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useTheme } from "react-native-paper";

import { EASE_OUT } from "@/theme/easing";
import { SKELETON } from "@/theme/motion";

/**
 * Skeleton loaders (docs/ui-rules.md §7): grey placeholders in the shape of what is coming, never
 * a spinner. A `SkeletonGroup` breathes its whole subtree with one opacity animation (one shared
 * value however many blocks it holds) and stands still with reduced motion on. Screen readers
 * hear the group's label once, not the blocks.
 */
export function SkeletonGroup({
  label,
  style,
  children,
  testID,
}: {
  label: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  testID?: string;
}) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 1;
      return;
    }
    opacity.value = withRepeat(
      withTiming(SKELETON.dim, { duration: SKELETON.breath, easing: EASE_OUT }),
      -1,
      true,
    );
    return () => cancelAnimation(opacity);
  }, [reduceMotion, opacity]);

  const breathe = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={style}
      testID={testID}
    >
      <Animated.View
        style={breathe}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {children}
      </Animated.View>
    </View>
  );
}

/** One placeholder block. `color` overrides the theme's surfaceVariant (for blocks on a dark card or camera). */
export function SkeletonBlock({
  width = "100%",
  height,
  radius = 8,
  color,
  style,
}: {
  width?: DimensionValue;
  height: number;
  radius?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: color ?? theme.colors.surfaceVariant,
        },
        style,
      ]}
    />
  );
}

/** Rows shaped like the entries list: round icon, two lines, an amount on the right. */
export function SkeletonRows({ count }: { count: number }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.rows, { backgroundColor: theme.colors.elevation.level1 }]}
    >
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={styles.row}>
          <SkeletonBlock width={44} height={44} radius={22} />
          <View style={styles.lines}>
            <SkeletonBlock width={`${70 - (index % 3) * 12}%`} height={14} />
            <SkeletonBlock width="45%" height={10} />
          </View>
          <View style={styles.amount}>
            <SkeletonBlock width={64} height={16} />
            <SkeletonBlock width={40} height={10} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** A row of chip-shaped blocks, for pickers that load their options. */
export function SkeletonChips({ count = 5 }: { count?: number }) {
  return (
    <View style={styles.chips}>
      {Array.from({ length: count }, (_, index) => (
        <SkeletonBlock
          key={index}
          width={64 + (index % 3) * 18}
          height={32}
          radius={16}
        />
      ))}
    </View>
  );
}

export type PageSkeletonShape = "cards" | "list";

/**
 * A whole screen while it loads: a title line, then either cards (most screens: a summary card
 * and a few outlined cards) or the entries-list shape.
 */
export function PageSkeleton({
  label,
  shape = "cards",
  testID,
}: {
  label: string;
  shape?: PageSkeletonShape;
  testID?: string;
}) {
  return (
    <SkeletonGroup label={label} style={styles.page} testID={testID}>
      <View style={styles.pageInner}>
        <SkeletonBlock width="40%" height={22} />
        {shape === "list" ? (
          <>
            <SkeletonBlock width="30%" height={12} style={styles.header} />
            <SkeletonRows count={4} />
            <SkeletonBlock width="30%" height={12} style={styles.header} />
            <SkeletonRows count={3} />
          </>
        ) : (
          <>
            <SkeletonBlock height={132} radius={20} />
            <SkeletonBlock height={84} radius={16} />
            <SkeletonBlock height={84} radius={16} />
            <SkeletonBlock height={84} radius={16} />
          </>
        )}
      </View>
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  pageInner: { padding: 16, gap: 12 },
  header: { marginTop: 8 },
  rows: { borderRadius: 16, paddingHorizontal: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 10,
  },
  lines: { flex: 1, gap: 6 },
  amount: { alignItems: "flex-end", gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
