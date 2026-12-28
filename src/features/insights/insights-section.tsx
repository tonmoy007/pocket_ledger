import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { useStateToast } from '@/components/use-state-toast';
import type { Weekday } from '@/domain/dashboard/dashboard';
import type { Idea } from '@/domain/insights/ideas';
import type { Insight } from '@/domain/insights/spending-memory';
import { workingParam, type Working } from '@/domain/insights/working';
import { formatCount, formatDateRange } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { InsightView, Traced } from '@/services/insight-service';
import { useInsightService } from '@/services/use-services';

import { ideaText, insightEvidence, insightText, patternLines, type CopyContext } from './insight-copy';
import { useNameBook } from './use-name-book';

type LoadState = { readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly view: InsightView };

const enter = FadeIn.duration(220).reduceMotion(ReduceMotion.System);
const leave = FadeOut.duration(160).reduceMotion(ReduceMotion.System);
const layout = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);

export function useOpenWorking(): (working: Working) => void {
  const router = useRouter();
  return useCallback((working: Working) => router.push({ pathname: '/insight/working', params: { w: workingParam(working) } }), [router]);
}

/**
 * Spending Memory and the ideas on Reports (SRS §9.3, D-111). Independent of the report period: it
 * always reads the weeks up to today. Every figure opens its entries; "Not now" changes no data.
 */
export function InsightsSection({ weekStart, money }: { weekStart: Weekday; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insights = useInsightService();
  const openWorking = useOpenWorking();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [version, setVersion] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [allIdeas, setAllIdeas] = useState(false);
  const request = useRef(0);
  const names = useNameBook(version);

  const load = useCallback(() => {
    const token = ++request.current;
    insights.load(weekStart).then(
      (view) => {
        if (token === request.current) setState({ status: 'ready', view });
      },
      () => {
        if (token === request.current) setState({ status: 'error' });
      },
    );
    setVersion((value) => value + 1);
  }, [insights, weekStart]);
  useFocusEffect(load);

  useStateToast(
    hidden ? { key: 'hidden', message: t('insights.notNow.done'), tone: 'neutral', duration: 3000, testID: 'insights-hidden-snackbar' } : null,
    () => setHidden(false),
  );

  if (state.status === 'loading') return null;
  if (state.status === 'error') {
    return (
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="insights-error">
        {t('insights.loadError')}
      </Text>
    );
  }

  const context: CopyContext = { t, language, money, names };
  const { view } = state;
  const notNow = (key: string) => {
    setState((current) =>
      current.status !== 'ready'
        ? current
        : { status: 'ready', view: { ...current.view, insights: current.view.insights.filter((x) => x.key !== key), ideas: current.view.ideas.filter((x) => x.key !== key) } },
    );
    insights.dismiss(key).then(() => setHidden(true), load);
  };
  const patterns = view.memory.patterns;

  return (
    <View style={styles.section} testID="insights-section">
      <Text variant="titleMedium" accessibilityRole="header">
        {t('insights.title')}
      </Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('insights.subtitle')}
      </Text>
      {patterns.status === 'not_enough_data' ? (
        <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }} testID="insights-not-enough">
          <Card.Content style={styles.row}>
            <Icon source="sprout-outline" size={20} />
            <Text variant="bodyMedium" style={styles.flex}>
              {t('insights.notEnough')}
            </Text>
          </Card.Content>
        </Card>
      ) : (
        <Card
          mode="outlined"
          style={{ borderColor: theme.colors.outlineVariant }}
          testID="insights-patterns"
          accessibilityHint={t('insights.seeEntries')}
          onPress={() => openWorking({ type: 'expense', from: patterns.range.from, to: patterns.range.to, categoryIds: null, merchantKey: null, transactionIds: null })}>
          <Card.Content style={styles.content}>
            {patternLines(patterns, context).map((line, index) => (
              <Text key={index} variant={index === 0 ? 'titleSmall' : 'bodyMedium'}>
                {line}
              </Text>
            ))}
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('insights.patterns.evidence', { count: formatCount(patterns.entryCount, language), range: formatDateRange(patterns.range, language) })}
            </Text>
          </Card.Content>
        </Card>
      )}
      {patterns.status === 'ready' && !view.memory.insights.some((insight) => insight.type === 'weekly_spending') ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="insights-weekly-not-enough">
          {t('insights.weekly.notEnough')}
        </Text>
      ) : null}
      {view.insights.map((traced) => (
        <MotionView key={traced.key} entering={enter} exiting={leave} layout={layout}>
          <InsightCard traced={traced} context={context} onOpen={() => openWorking(traced.working)} onNotNow={() => notNow(traced.key)} />
        </MotionView>
      ))}
      {view.ideas.length > 0 ? (
        <View style={styles.section} testID="ideas-section">
          <Text variant="titleMedium" accessibilityRole="header">
            {t('ideas.title')}
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('ideas.subtitle')}
          </Text>
          {(allIdeas ? view.ideas : view.ideas.slice(0, 1)).map((traced) => (
            <MotionView key={traced.key} entering={enter} exiting={leave} layout={layout}>
              <IdeaCard
                traced={traced}
                context={context}
                onOpen={() => openWorking(traced.working)}
                onNotNow={() => notNow(traced.key)}
                onAction={(idea) => {
                  if (idea.type === 'budget') router.push({ pathname: '/settings/limit', params: { categoryId: idea.categoryId } });
                }}
              />
            </MotionView>
          ))}
          {!allIdeas && view.ideas.length > 1 ? (
            <Button compact icon="chevron-down" style={styles.more} testID="ideas-more" onPress={() => setAllIdeas(true)}>
              {t('plan.subs.more', { n: formatCount(view.ideas.length - 1, language) })}
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const INSIGHT_ICON: Readonly<Record<Insight['type'], string>> = {
  weekly_spending: 'calendar-week',
  category_up: 'trending-up',
  unusual_expense: 'star-four-points-outline',
};

export function InsightCard({
  traced,
  context,
  onOpen,
  onNotNow,
  testID = `insight-${traced.item.type}`,
}: {
  traced: Traced<Insight>;
  context: CopyContext;
  onOpen: () => void;
  onNotNow: () => void;
  testID?: string;
}) {
  const theme = useTheme();
  const { t } = context;
  return (
    <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }} testID={testID}>
      <Card.Content style={styles.content}>
        <View style={styles.row}>
          <Icon source={INSIGHT_ICON[traced.item.type]} size={20} />
          <Text variant="bodyMedium" style={styles.flex} testID={`${testID}-text`}>
            {insightText(traced.item, context)}
          </Text>
        </View>
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {insightEvidence(traced.item, context)}
        </Text>
        <View style={styles.actions}>
          <Button compact onPress={onNotNow} testID={`${testID}-not-now`}>
            {t('insights.notNow')}
          </Button>
          <Button compact mode="contained-tonal" labelStyle={styles.label} onPress={onOpen} testID={`${testID}-open`}>
            {t('insights.seeEntries')}
          </Button>
        </View>
      </Card.Content>
    </Card>
  );
}

const IDEA_ICON: Readonly<Record<Idea['type'], string>> = { pace: 'speedometer', budget: 'gauge', kind: 'cookie-outline' };

function IdeaCard({
  traced,
  context,
  onOpen,
  onNotNow,
  onAction,
}: {
  traced: Traced<Idea>;
  context: CopyContext;
  onOpen: () => void;
  onNotNow: () => void;
  onAction: (idea: Idea) => void;
}) {
  const theme = useTheme();
  const { t } = context;
  const idea = traced.item;
  const testID = `idea-${idea.type}`;
  const fromReceipts = idea.type === 'kind';
  return (
    <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }} testID={testID}>
      <Card.Content style={styles.content}>
        {fromReceipts ? (
          <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('ideas.insideReceipts')}
          </Text>
        ) : null}
        <View style={styles.row}>
          <Icon source={IDEA_ICON[idea.type]} size={20} />
          <Text variant="bodyMedium" style={styles.flex} testID={`${testID}-text`}>
            {ideaText(idea, context)}
          </Text>
        </View>
        <View style={styles.actions}>
          <Button compact onPress={onNotNow} testID={`${testID}-not-now`}>
            {t('insights.notNow')}
          </Button>
          <Button compact onPress={onOpen} testID={`${testID}-open`}>
            {t('insights.seeEntries')}
          </Button>
          {idea.type === 'budget' ? (
            <Button compact mode="contained-tonal" labelStyle={styles.label} onPress={() => onAction(idea)} testID={`${testID}-action`}>
              {t('ideas.budget.action')}
            </Button>
          ) : null}
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  content: { gap: 6, paddingVertical: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 4, marginTop: 2 },
  label: { marginHorizontal: 12 },
  more: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
});
