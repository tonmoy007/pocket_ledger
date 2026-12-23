import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View, type ListViewToken } from 'react-native';
import { Button, Card, Icon, Text, useTheme, type MD3Theme } from 'react-native-paper';
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import type { ScoredFact } from '@/domain/habit/weekly-story';
import { formatAmount } from '@/domain/money/money';
import { categoryName } from '@/features/insights/insight-copy';
import { useNameBook } from '@/features/insights/use-name-book';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { useTranslation } from '@/localization/i18n';
import { LoopError, type RuleSuggestion, type StoryView } from '@/services/loop-service';
import { useLoopService, useWorkflowRunner } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { systemClock } from '@/utils/clock';

import { factIcon, factTitle } from './story-copy';
import { useLoaded } from './use-loaded';

type Page = { readonly kind: 'fact'; readonly fact: ScoredFact; readonly index: number } | { readonly kind: 'choice' };

/**
 * Shaptahik Golpo (SRS §23.5.8): three swipeable facts, then "Pick one for next week" (Nijer Niyom).
 * At least one fact is positive or neutral when one exists; the facts carry no shame wording.
 */
export function StoryScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const loop = useLoopService();
  const workflows = useWorkflowRunner();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
  const load = useCallback(() => loop.story(weekStart), [loop, weekStart]);
  const { state, reload } = useLoaded(load);
  const names = useNameBook(state.status);
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const list = useRef<FlatList<Page>>(null);
  const logged = useRef(false);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  const story: StoryView | null = state.status === 'ready' ? state.value : null;
  useEffect(() => {
    if (story === null || story.status !== 'ready' || logged.current) return;
    logged.current = true;
    const keys = story.facts.map((fact) => fact.key);
    // The weekly_story workflow (D-128) journals the two steps; the story never waits on it.
    workflows
      .runAll('weekly_story', 'week_start', [async () => undefined, async () => loop.storyShown(story.weekFrom, keys)])
      .then((outcome) => (outcome === 'off' ? loop.storyShown(story.weekFrom, keys) : undefined))
      .catch(() => undefined);
  }, [story, loop, workflows]);

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setPage(first.index);
  }, []);

  if (state.status === 'loading') return <StateView loading title={t('story.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('story.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (state.value.status === 'not_enough') {
    return <StateView icon="book-open-page-variant-outline" title={t('story.notEnough.title')} body={t('story.notEnough.body')} testID="story-not-enough" />;
  }
  const ready = state.value;
  const pages: Page[] = [...ready.facts.map((fact, index) => ({ kind: 'fact' as const, fact, index })), { kind: 'choice' as const }];
  const context = { t, language, money, names };

  const pick = (suggestion: RuleSuggestion) => {
    const input = { id: randomUUID(), ruleType: 'weekly_cap', categoryId: suggestion.categoryId, merchant: null, capMinor: suggestion.capMinor, startsOn: toLocalDate(systemClock()) };
    loop.startRule(input, { weekFrom: ready.weekFrom }).then(
      () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        router.replace('/rule');
      },
      (error: unknown) => {
        if (error instanceof LoopError && error.code === 'RULE_ACTIVE') setMessage(t('story.choice.ruleActive'));
        else setMessage(t('rule.error.save'));
      },
    );
  };

  return (
    <View style={[styles.fill, { backgroundColor: theme.colors.background }]} testID="story-screen">
      <FlatList
        ref={list}
        data={pages}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(item) => (item.kind === 'fact' ? item.fact.key : 'choice')}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        renderItem={({ item }) => (
          <View style={[styles.page, { width }]}>
            {item.kind === 'fact' ? (
              <MotionView entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)} style={styles.flexCenter}>
                <Card mode="contained" style={[styles.card, { backgroundColor: toneColor(item.fact.tone, theme) }]} testID={`story-fact-${item.index}`}>
                  <Card.Content style={styles.cardContent}>
                    <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
                      {t('story.factOf', { n: item.index + 1, total: ready.facts.length })}
                    </Text>
                    <Icon source={factIcon(item.fact.fact)} size={40} color={theme.colors.primary} />
                    <Text variant="headlineSmall" style={styles.factText}>
                      {factTitle(item.fact.fact, context)}
                    </Text>
                  </Card.Content>
                </Card>
              </MotionView>
            ) : (
              <View style={styles.choice} testID="story-choice">
                <Text variant="headlineSmall">{t('story.choice.title')}</Text>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('story.choice.body')}
                </Text>
                {ready.suggestions.map((suggestion) => (
                  <Button
                    key={suggestion.categoryId}
                    mode="contained-tonal"
                    icon="flag-outline"
                    contentStyle={styles.choiceButton}
                    testID={`story-pick-${suggestion.categoryId}`}
                    onPress={() => pick(suggestion)}>
                    {t('story.choice.cap', { name: categoryName(suggestion.categoryId, context), amount: money(suggestion.capMinor) })}
                  </Button>
                ))}
                <Button mode="outlined" icon="pencil-outline" contentStyle={styles.choiceButton} testID="story-own-rule" onPress={() => router.replace('/rule')}>
                  {t('story.choice.own')}
                </Button>
                <Button testID="story-done" onPress={() => router.back()}>
                  {t('story.choice.skip')}
                </Button>
                {message !== null ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="story-message">
                    {message}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
        )}
      />
      <View style={styles.footer}>
        <View style={styles.dots} accessibilityLabel={t('story.factOf', { n: Math.min(page + 1, pages.length), total: pages.length })}>
          {pages.map((item, index) => (
            <Dot key={item.kind === 'fact' ? item.fact.key : 'choice'} active={index === page} />
          ))}
        </View>
        {page < pages.length - 1 ? (
          <Button
            mode="contained"
            icon="arrow-right"
            contentStyle={styles.reverse}
            testID="story-next"
            onPress={() => {
              Haptics.selectionAsync().catch(() => undefined);
              list.current?.scrollToIndex({ index: page + 1, animated: true });
            }}>
            {t('story.next')}
          </Button>
        ) : null}
      </View>
    </View>
  );
}

function toneColor(tone: ScoredFact['tone'], theme: MD3Theme): string {
  return tone === 'positive' ? theme.colors.primaryContainer : tone === 'neutral' ? theme.colors.secondaryContainer : theme.colors.surfaceVariant;
}

function Dot({ active }: { active: boolean }) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const style = useAnimatedStyle(() => ({
    width: reduceMotion ? (active ? 20 : 8) : withTiming(active ? 20 : 8, { duration: 200 }),
    opacity: reduceMotion ? (active ? 1 : 0.4) : withTiming(active ? 1 : 0.4, { duration: 200 }),
  }));
  return <Animated.View style={[styles.dot, { backgroundColor: theme.colors.primary }, style]} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, padding: 20, justifyContent: 'center' },
  flexCenter: { flex: 1, justifyContent: 'center' },
  card: { borderRadius: 28 },
  cardContent: { gap: 16, paddingVertical: 28 },
  factText: { fontWeight: '600' },
  choice: { gap: 12 },
  choiceButton: { minHeight: 48, justifyContent: 'flex-start' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, minHeight: 72 },
  dots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot: { height: 8, borderRadius: 4 },
  reverse: { flexDirection: 'row-reverse' },
});
