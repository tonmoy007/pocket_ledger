import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Text, useTheme } from 'react-native-paper';

interface StateViewProps {
  title: string;
  body?: string;
  icon?: string;
  loading?: boolean;
  tone?: 'default' | 'error';
  action?: ReactNode;
  testID?: string;
}

/** Shared loading / empty / error state. Icon is decorative; meaning is carried by text. */
export function StateView({ title, body, icon, loading = false, tone = 'default', action, testID }: StateViewProps) {
  const theme = useTheme();
  const accent = tone === 'error' ? theme.colors.error : theme.colors.primary;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]} accessibilityLiveRegion="polite">
      {loading ? (
        <ActivityIndicator size="large" accessibilityLabel={title} />
      ) : icon ? (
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
