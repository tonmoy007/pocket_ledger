import { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Switch, Text, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTranslation } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';
import { widgetBridge, type WidgetKind } from '@/services/widget-bridge';
import { useSettingsStore } from '@/stores/settings-store';

const KINDS: readonly WidgetKind[] = ['today', 'quick_add'];
const IPHONE = Platform.OS === 'ios';

/** Settings › Widgets (D-199): show or hide amounts, and add a widget to the home screen. */
export function WidgetsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const settingsService = useSettingsService();
  const widgetAmounts = useSettingsStore((state) => state.widgetAmounts);
  const [saveFailed, setSaveFailed] = useState(false);
  const [pinFailed, setPinFailed] = useState(false);
  const [canPin, setCanPin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    widgetBridge?.canPin().then(
      (value) => {
        if (!cancelled) setCanPin(value);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const setAmounts = (enabled: boolean) => {
    setSaveFailed(false);
    settingsService.setWidgetAmounts(enabled).catch(() => setSaveFailed(true));
  };

  const pin = async (kind: WidgetKind) => {
    setPinFailed(false);
    const accepted = await (widgetBridge?.pin(kind) ?? Promise.resolve(false)).catch(() => false);
    setPinFailed(!accepted);
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: 16 + insets.bottom }]}
      testID="widgets-screen">
      <Card mode="outlined">
        <Card.Content style={styles.card}>
          <View style={styles.row}>
            <Text variant="titleMedium" style={styles.flex}>
              {t('widget.settings.amounts')}
            </Text>
            <Switch value={widgetAmounts} accessibilityLabel={t('widget.settings.amounts')} testID="widgets-show-amounts" onValueChange={setAmounts} />
          </View>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('widget.settings.amounts.body')}
          </Text>
          {IPHONE ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('widget.settings.amounts.iphone')}
            </Text>
          ) : null}
          <HelperText type="error" visible={saveFailed} padding="none">
            {t('settings.saveError')}
          </HelperText>
        </Card.Content>
      </Card>

      <Card mode="outlined">
        <Card.Content style={styles.card}>
          <Text variant="titleMedium" accessibilityRole="header">
            {t('widget.settings.add')}
          </Text>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t(canPin ? 'widget.settings.add.body' : IPHONE ? 'widget.settings.add.iphone' : 'widget.settings.add.manual')}
          </Text>
          {canPin ? (
            <View style={styles.row}>
              {KINDS.map((kind) => (
                <Button key={kind} mode="contained-tonal" style={styles.flex} testID={`widgets-add-${kind}`} onPress={() => void pin(kind)}>
                  {t(`widget.name.${kind}`)}
                </Button>
              ))}
            </View>
          ) : null}
          <HelperText type="error" visible={pinFailed} padding="none">
            {t('widget.settings.add.failed')}
          </HelperText>
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  card: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
