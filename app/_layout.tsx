import { Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PaperProvider, Portal } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DatabaseProvider } from '@/db/database-provider';
import { DatabaseErrorView, DatabaseLoadingView, SettingsHydrator } from '@/features/startup/startup-views';
import { WorkflowHost } from '@/features/startup/workflow-host';
import { WidgetHost } from '@/features/widgets/widget-host';
import { useTranslation } from '@/localization/i18n';
import { useAppTheme } from '@/theme/theme';

/**
 * iOS 26+ draws the header see-through and lets the screen start behind it, which hid the top of
 * every form. `headerTransparent: false` keeps it solid, with the screen below it, as on Android.
 * The back button is the arrow alone, so it never shows a route name (iOS only option).
 */
const HEADER_OPTIONS = { headerTransparent: false, headerBackButtonDisplayMode: 'minimal' } as const;

/**
 * Settings opened by the swipe on Home (iOS) comes in from the left, and a swipe to the left goes
 * back. Opened from the gear, it behaves like every other screen.
 */
function settingsOptions(params: unknown) {
  const swiped = typeof params === 'object' && params !== null && 'via' in params && params.via === 'swipe';
  return swiped ? ({ animation: 'slide_from_left', animationMatchesGesture: true, fullScreenGestureEnabled: true } as const) : {};
}

export default function RootLayout() {
  const { paperTheme, navigationTheme, isDark } = useAppTheme();
  const { t } = useTranslation();

  return (
    <GestureHandlerRootView style={styles.root}>
    <SafeAreaProvider>
      <PaperProvider theme={paperTheme}>
        <ThemeProvider value={navigationTheme}>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <DatabaseProvider
            renderLoading={() => <DatabaseLoadingView />}
            renderError={(error, retry) => <DatabaseErrorView error={error} onRetry={retry} />}>
            <SettingsHydrator>
              {/* Portals (bottom sheets, dialogs) mount here, inside the database, so a sheet
                  that saves can use it. Paper's own host sits above DatabaseProvider. */}
              <Portal.Host>
              <WorkflowHost />
              <WidgetHost />
              <Stack screenOptions={HEADER_OPTIONS}>
                {/* The title is never shown. iOS names the back button after it for VoiceOver. */}
                <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('common.back') }} />
                <Stack.Screen name="settings/index" options={({ route }) => ({ title: t('settings.title'), ...settingsOptions(route.params) })} />
                <Stack.Screen name="settings/categories" options={{ title: t('manage.title') }} />
                <Stack.Screen name="settings/backup" options={{ title: t('backup.title') }} />
                <Stack.Screen name="settings/limits" options={{ title: t('limits.title') }} />
                <Stack.Screen name="settings/limit" options={{ title: t('limits.edit.title') }} />
                <Stack.Screen name="settings/quick-add" options={{ title: t('quickAdd.title') }} />
                <Stack.Screen name="settings/widgets" options={{ title: t('widget.settings.title') }} />
                <Stack.Screen name="settings/currency" options={{ title: t('currency.title') }} />
                <Stack.Screen name="settings/learned" options={{ title: t('learned.title') }} />
                <Stack.Screen name="settings/ai" options={{ title: t('ai.title') }} />
                <Stack.Screen name="insight/working" options={{ title: t('working.title') }} />
                <Stack.Screen name="bills/index" options={{ title: t('bills.title') }} />
                <Stack.Screen name="bills/edit" options={{ title: t('bills.edit.title') }} />
                <Stack.Screen name="today" options={{ title: t('today.title') }} />
                <Stack.Screen name="pocket-check" options={{ title: t('pocket.title') }} />
                <Stack.Screen name="plan/split" options={{ title: t('split.title') }} />
                <Stack.Screen name="baki/index" options={{ title: t('baki.title') }} />
                <Stack.Screen name="baki/new" options={{ title: t('baki.entry.title') }} />
                <Stack.Screen name="baki/[id]" options={{ title: t('baki.party.title') }} />
                <Stack.Screen name="wishes" options={{ title: t('wish.title') }} />
                <Stack.Screen name="shopping/index" options={{ title: t('shopping.title') }} />
                <Stack.Screen name="shopping/items" options={{ title: t('shopping.items.title') }} />
                <Stack.Screen name="shopping/match" options={{ title: t('shopping.match.title') }} />
                <Stack.Screen name="shopping/item/[id]" options={{ title: t('shopping.item.title') }} />
                <Stack.Screen name="shopping/report/[id]" options={{ title: t('shopping.report.title') }} />
                <Stack.Screen name="story" options={{ title: t('story.title') }} />
                <Stack.Screen name="rule" options={{ title: t('rule.title') }} />
                <Stack.Screen name="occasions/index" options={{ title: t('occasion.title') }} />
                <Stack.Screen name="occasions/fund" options={{ title: t('occasion.fund.title') }} />
                <Stack.Screen name="how" options={{ title: t('how.title') }} />
                <Stack.Screen name="settings/beta" options={{ title: t('beta.title') }} />
                <Stack.Screen name="receipt/capture" options={{ headerShown: false, title: t('capture.title') }} />
                <Stack.Screen name="receipt/review" options={{ title: t('review.title') }} />
                <Stack.Screen name="receipt/split" options={{ title: t('split.receipt.title') }} />
                <Stack.Screen name="receipt/[id]" options={{ title: t('receipt.title') }} />
                <Stack.Screen name="transaction/new" options={{ title: t('entry.title') }} />
                <Stack.Screen name="transaction/[id]/index" options={{ title: t('detail.title') }} />
                <Stack.Screen name="transaction/[id]/edit" options={{ title: t('edit.title') }} />
              </Stack>
              </Portal.Host>
            </SettingsHydrator>
          </DatabaseProvider>
        </ThemeProvider>
      </PaperProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
