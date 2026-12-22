import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { SkeletonBlock, SkeletonGroup } from '@/components/skeleton';
import type { AskAnswer } from '@/domain/ask/ask-answer';
import type { AskCategory } from '@/domain/ask/ask-parser';
import { ASK_MAX_QUESTION } from '@/domain/ask/ask-spec';
import { usesDefaultLabel } from '@/domain/category/category';
import type { Weekday } from '@/domain/dashboard/dashboard';
import { formatCount, formatDateRange } from '@/localization/format';
import { translate, useTranslation, type TranslationKey } from '@/localization/i18n';
import { TransactionRow } from '@/features/transactions/transactions-screen';
import { useAskService, useLedgerService } from '@/services/use-services';

import { categoryName, type CopyContext } from './insight-copy';
import { useOpenWorking } from './insights-section';
import { useNameBook } from './use-name-book';

type State = { readonly status: 'idle' } | { readonly status: 'working' } | { readonly status: 'error' } | { readonly status: 'done'; readonly answer: AskAnswer };

const EXAMPLES = ['ask.example.1', 'ask.example.2', 'ask.example.3'] as const satisfies readonly TranslationKey[];

/**
 * The Ask box on Reports, below the period's figures (SRS §10.1, UX-013): typed questions only,
 * answered from fixed queries. Every figure opens its entries. The question stays on screen only;
 * it is never saved or logged. `onFocus` lets the screen scroll the box clear of the keyboard.
 */
export function AskBox({ weekStart, money, onFocus }: { weekStart: Weekday; money: (minor: number) => string; onFocus?: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const askService = useAskService();
  const ledger = useLedgerService();
  const openWorking = useOpenWorking();
  const names = useNameBook(null);
  const [question, setQuestion] = useState('');
  const [state, setState] = useState<State>({ status: 'idle' });
  const categories = useRef<AskCategory[]>([]);
  const token = useRef(0);

  useEffect(() => {
    ledger.listExpenseCategories().then(
      (list) => {
        categories.current = list.map((category) => ({
          id: category.id,
          names: usesDefaultLabel(category)
            ? [category.name, translate('en', `categories.${category.id}` as TranslationKey), translate('bn', `categories.${category.id}` as TranslationKey)]
            : [category.name],
        }));
      },
      () => undefined,
    );
  }, [ledger]);

  const settle = (work: Promise<AskAnswer>) => {
    const mine = ++token.current;
    setState({ status: 'working' });
    work.then(
      (answer) => {
        if (mine === token.current) setState({ status: 'done', answer });
      },
      () => {
        if (mine === token.current) setState({ status: 'error' });
      },
    );
  };
  const submit = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    settle(askService.ask(trimmed, categories.current, weekStart));
  };
  const context: CopyContext = { t, language, money, names };

  return (
    <Card mode="contained" testID="ask-box">
      <Card.Content style={styles.content}>
        <Text variant="titleSmall" accessibilityRole="header">
          {t('ask.title')}
        </Text>
        <TextInput
          mode="outlined"
          dense
          value={question}
          maxLength={ASK_MAX_QUESTION}
          placeholder={t('ask.placeholder')}
          onChangeText={setQuestion}
          onSubmitEditing={() => submit(question)}
          onFocus={onFocus}
          returnKeyType="search"
          autoCorrect={false}
          testID="ask-input"
          right={
            question.length > 0 ? (
              <TextInput.Icon
                icon="close"
                accessibilityLabel={t('ask.clear')}
                onPress={() => {
                  setQuestion('');
                  setState({ status: 'idle' });
                }}
              />
            ) : undefined
          }
        />
        <View style={styles.row}>
          <Text variant="labelSmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
            {t('ask.note')}
          </Text>
          <Button mode="contained-tonal" compact icon="magnify" onPress={() => submit(question)} disabled={question.trim().length === 0} testID="ask-submit">
            {t('ask.submit')}
          </Button>
        </View>
        {state.status === 'idle' || (state.status === 'done' && state.answer.status === 'unsupported') ? (
          <View style={styles.chips}>
            {state.status === 'done' ? (
              <Text variant="bodyMedium" testID="ask-unsupported">
                {t('ask.unsupported')}
              </Text>
            ) : null}
            {EXAMPLES.map((key, index) => (
              <Chip
                key={key}
                compact
                onPress={() => {
                  setQuestion(t(key));
                  submit(t(key));
                }}
                testID={`ask-example-${index + 1}`}>
                {t(key)}
              </Chip>
            ))}
          </View>
        ) : null}
        {state.status === 'working' ? (
          <SkeletonGroup label={t('ask.working')} style={styles.content} testID="ask-working">
            <View style={styles.skeleton}>
              <SkeletonBlock width="35%" height={12} />
              <SkeletonBlock width="60%" height={28} radius={10} />
              <SkeletonBlock width="85%" height={12} />
            </View>
          </SkeletonGroup>
        ) : null}
        {state.status === 'error' ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.error }} testID="ask-error">
            {t('ask.error')}
          </Text>
        ) : null}
        {state.status === 'done' && state.answer.status === 'needs_clarification' ? (
          <View style={styles.chips} testID="ask-clarify">
            <Text variant="bodyMedium">{t('ask.clarify')}</Text>
            {state.answer.categoryIds.map((categoryId) => {
              const answer = state.answer;
              return (
                <Chip
                  key={categoryId}
                  compact
                  testID={`ask-clarify-${categoryId}`}
                  onPress={() => {
                    if (answer.status !== 'needs_clarification') return;
                    settle(askService.run({ intent: 'category_spending', range: answer.range, categoryId }, answer.assumedRange));
                  }}>
                  {categoryName(categoryId, context)}
                </Chip>
              );
            })}
          </View>
        ) : null}
        {state.status === 'done' && state.answer.status === 'answer' ? (
          <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.content} testID="ask-answer">
            <AnswerBody answer={state.answer} context={context} onOpen={openWorking} onOpenEntry={(id) => router.push({ pathname: '/transaction/[id]', params: { id } })} />
            {state.answer.assumedRange ? (
              <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('ask.assumed')}
              </Text>
            ) : null}
          </MotionView>
        ) : null}
      </Card.Content>
    </Card>
  );
}

function AnswerBody({
  answer,
  context,
  onOpen,
  onOpenEntry,
}: {
  answer: Extract<AskAnswer, { status: 'answer' }>;
  context: CopyContext;
  onOpen: (working: Parameters<ReturnType<typeof useOpenWorking>>[0]) => void;
  onOpenEntry: (id: string) => void;
}) {
  const { t, language, money } = context;
  const { spec, result } = answer;
  const range = formatDateRange(spec.range, language);
  const see = (working: Parameters<typeof onOpen>[0], testID = 'ask-see-entries') => (
    <Button compact icon="format-list-bulleted" onPress={() => onOpen(working)} testID={testID} style={styles.left}>
      {t('insights.seeEntries')}
    </Button>
  );
  switch (result.kind) {
    case 'total': {
      const params = { amount: money(result.figure.totalMinor), count: formatCount(result.figure.count, language), range };
      const text =
        spec.intent === 'category_spending'
          ? t('ask.total.category', { ...params, name: categoryName(spec.categoryId, context) })
          : spec.intent === 'merchant_spending'
            ? t('ask.total.merchant', { ...params, name: spec.merchant })
            : t(spec.intent === 'total_income' ? 'ask.total.income' : 'ask.total.spending', params);
      return (
        <>
          <Text variant="titleMedium" testID="ask-answer-text">
            {text}
          </Text>
          {see(result.figure.working)}
        </>
      );
    }
    case 'largest':
      return (
        <>
          <Text variant="titleSmall" testID="ask-answer-text">
            {result.items.length === 0 ? t('ask.largest.none', { range }) : t('ask.largest', { range })}
          </Text>
          {result.items.map((item, index) => (
            <TransactionRow key={item.id} item={item} first={index === 0} last={index === result.items.length - 1} flush money={money} onOpen={() => onOpenEntry(item.id)} />
          ))}
        </>
      );
    case 'compare': {
      if (spec.intent !== 'compare_periods') return null;
      const change = result.changePercent;
      const tail =
        change === null || change === 0
          ? t('ask.compare.same')
          : t(change > 0 ? 'ask.compare.more' : 'ask.compare.less', { percent: formatCount(Math.abs(change), language) });
      return (
        <>
          <Text variant="titleMedium" testID="ask-answer-text">
            {t('ask.compare', {
              current: money(result.current.totalMinor),
              currentRange: range,
              previous: money(result.previous.totalMinor),
              previousRange: formatDateRange(spec.previous, language),
            })}{' '}
            {tail}
          </Text>
          <View style={styles.row}>
            {see(result.current.working, 'ask-see-current')}
            {see(result.previous.working, 'ask-see-previous')}
          </View>
        </>
      );
    }
    case 'increase':
      return (
        <>
          <Text variant="titleMedium" testID="ask-answer-text">
            {result.categoryId === null
              ? t('ask.increase.none', { range })
              : t('ask.increase', { name: categoryName(result.categoryId, context), current: money(result.currentMinor), previous: money(result.previousMinor), range })}
          </Text>
          {result.working !== null ? see(result.working) : null}
        </>
      );
    default: {
      const never: never = result;
      return never;
    }
  }
}

const styles = StyleSheet.create({
  content: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  skeleton: { gap: 8, paddingVertical: 4 },
  left: { alignSelf: 'flex-start' },
});
