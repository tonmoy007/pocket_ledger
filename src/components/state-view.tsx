import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';

import { PageSkeleton, type PageSkeletonShape } from './skeleton';

interface StateViewProps {
  title: string;
  body?: string;
  icon?: string;
  /** Shows a layout-shaped skeleton instead of the message (docs/ui-rules.md §7: no spinners). The title becomes its screen-reader label. */
  loading?: boolean;
  /** The skeleton's shape while loading: cards (default) or the entries-list rows. */
  skeleton?: PageSkeletonShape;
  tone?: 'default' | 'error';
  action?: ReactNode;
  testID?: string;
}

/** Shared loading / empty / error state. Icon is decorative; meaning is carried by text. */
export function StateView({ title, body, icon, loading = false, skeleton = 'cards', tone = 'default', action, testID }: StateViewProps) {
  const theme = useTheme();
  if (loading) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.colors.background }]}>
        {body ? (
          <Text variant="bodyMedium" style={[styles.loadingBody, { color: theme.colors.onSurfaceVariant }]}>
            {body}
          </Text>
        ) : null}
        <PageSkeleton label={title} shape={skeleton} testID={testID ?? 'state-loading'} />
      </View>
    );
  }
  const accent = tone === 'error' ? theme.colors.error : theme.colors.primary;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]} accessibilityLiveRegion="polite">
      {icon ? (
        <Icon source={icon} size={56} color={accent} />
      ) : null}
      <Text variant="titleLarge" style={styles.title} accessibilityRole="header" testID={testID}>
        {title}
      </Text>
      {body ? (
        <Text variant="bodyMedium" style={[styles.body, { color: theme.colors.onSurfaceVariant }]}>
          {body}
        </Text>
      ) : null}
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loadingBody: { paddingHorizontal: 16, paddingTop: 16 },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
    maxWidth: 420,
  },
  action: {
    marginTop: 8,
  },
});
