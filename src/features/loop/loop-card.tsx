import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, IconButton, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import type { LocalDate } from '@/domain/date/local-date';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { shortDate } from '@/features/bills/bill-text';
import { useTranslation } from '@/localization/i18n';
import type { ExtraLoopCard, WorthItem } from '@/services/loop-service';
import { useLoopService } from '@/services/use-services';

import { count, equivalentText, occasionName } from './loop-text';

const ENTER = FadeIn.duration(240).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(160).reduceMotion(ReduceMotion.System);
const LAYOUT = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);

function tap() {
  Haptics.selectionAsync().catch(() => undefined);
}

/**
 * The habit loop's H2 and H3 cards on Home (SRS §23.6): weekly story, occasion fund, Worth it?, a
 * rule's week ending, a wish's two days, a family or giving pot, money lent a while ago. One at a
 * time; "Not now" writes no ledger data (AGENTS.md invariant 11).
 */
export function LoopCard({
  card,
  today,
  money,
  onDone,
}: {
  card: ExtraLoopCard;
  today: LocalDate;
  money: (minor: number) => string;
  /** The card was answered or put away: Home loads the next one. */
  onDone: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const loop = useLoopService();
  const date = (value: LocalDate) => shortDate(value, language, today);
  const later = (key: string) => {
    loop.dismissCard(key).then(onDone, onDone);
  };
  const fg = theme.colors.onTertiaryContainer;

  let icon: string;
  let title: string;
  let body: string | null = null;
  let testID: string;
  let actions: { label: string; mode: 'text' | 'contained'; icon?: string; testID: string; onPress: () => void }[];
  let extra: React.ReactNode = null;

  switch (card.kind) {
    case 'story':
      icon = 'book-open-page-variant-outline';
      title = t('story.card.title');
      body = t('story.card.body');
      testID = 'home-story-card';
      actions = [
        { label: t('common.notNow'), mode: 'text', testID: 'home-story-later', onPress: () => later(`story:${card.weekFrom}`) },
        { label: t('story.card.action'), mode: 'contained', icon: 'book-open-variant', testID: 'home-story-open', onPress: () => router.push('/story') },
      ];
      break;
    case 'occasion': {
      const name = occasionName(card.bundledKey, card.name, t);
      icon = 'party-popper';
      title = t(card.weeks === 1 ? 'occasion.card.title.one' : 'occasion.card.title', { name, weeks: count(card.weeks, language) });
      body = t('occasion.card.body', { date: date(card.date) });
      testID = 'home-occasion-card';
      actions = [
        { label: t('common.notNow'), mode: 'text', testID: 'home-occasion-later', onPress: () => later(`occasion:${card.occasionId}`) },
        {
          label: t('occasion.card.action'),
          mode: 'contained',
          icon: 'piggy-bank-outline',
          testID: 'home-occasion-open',
          onPress: () => router.push({ pathname: '/occasions/fund', params: { id: card.occasionId } }),
        },
      ];
      break;
    }
    case 'worth_it':
      icon = 'thumbs-up-down-outline';
      title = t('worth.card.title');
      body = t('worth.card.body');
      testID = 'home-worth-card';
      actions = [{ label: t('worth.card.skip'), mode: 'text', testID: 'home-worth-skip', onPress: () => later(`worth:${card.date}`) }];
      extra = <WorthRows items={card.items} money={money} onAllAnswered={() => later(`worth:${card.date}`)} />;
      break;
    case 'wish': {
      const parts = card.equivalents.map((item) => equivalentText(item, t, language));
      icon = 'timer-sand';
      title = t('wish.card.title', { name: card.wish.name, amount: money(card.wish.amountMinor) });
      body = parts.length === 0 ? t('wish.card.bodyPlain') : t('wish.card.body', { compare: parts.join(t('wish.card.or')) });
      testID = 'home-wish-card';
      actions = [
        { label: t('wish.remove'), mode: 'text', testID: 'home-wish-remove', onPress: () => void loop.answerWish(card.wish.id, 'remove').then(onDone, onDone) },
        { label: t('wish.notNow'), mode: 'text', testID: 'home-wish-later', onPress: () => void loop.answerWish(card.wish.id, 'not_now').then(onDone, onDone) },
        {
          label: t('wish.bought'),
          mode: 'contained',
          icon: 'cart-check',
          testID: 'home-wish-bought',
          onPress: () =>
            router.push({
              pathname: '/transaction/new',
              params: { amount: amountInputText(card.wish.amountMinor), description: card.wish.name, wishId: card.wish.id },
            }),
        },
      ];
      break;
    }
    case 'family_pot':
      icon = card.potKind === 'giving' ? 'hand-heart-outline' : 'home-heart';
      title = t('family.card.title', { name: card.potName, amount: money(card.plannedMinor) });
      body = card.matchDate === null ? t('family.card.body') : t('family.card.looksSent', { date: date(card.matchDate) });
      testID = 'home-family-card';
      actions = [
        { label: t('family.card.notYet'), mode: 'text', testID: 'home-family-later', onPress: () => later(`pot_later:${card.potId}`) },
        card.matchDate === null
          ? {
              label: t('family.card.add'),
              mode: 'contained',
              icon: 'plus',
              testID: 'home-family-add',
              onPress: () => {
                loop.familySent(card.potId, card.month).then(onDone, onDone);
                router.push({
                  pathname: '/transaction/new',
                  params: { amount: amountInputText(card.plannedMinor), description: card.potName, ...(card.potKind === 'family' ? { categoryId: 'cat_family' } : {}) },
                });
              },
            }
          : { label: t('family.card.done'), mode: 'contained', icon: 'check', testID: 'home-family-done', onPress: () => void loop.familySent(card.potId, card.month).then(onDone, onDone) },
      ];
      break;
    case 'baki': {
      const weeks = Math.floor(card.ageDays / 7);
      icon = 'account-cash-outline';
      title = t(weeks === 1 ? 'baki.card.title.one' : 'baki.card.title', { name: card.name, amount: money(card.openMinor), weeks: count(weeks, language) });
      body = t('baki.card.body');
      testID = 'home-baki-card';
      actions = [
        { label: t('common.notNow'), mode: 'text', testID: 'home-baki-later', onPress: () => later(`baki:${card.partyId}`) },
        { label: t('baki.card.action'), mode: 'contained', icon: 'chevron-right', testID: 'home-baki-open', onPress: () => router.push({ pathname: '/baki/[id]', params: { id: card.partyId } }) },
      ];
      break;
    }
    case 'rule_end':
      icon = 'flag-checkered';
      title = t('rule.end.title');
      body = t('rule.end.body', { kept: card.keptDays, days: card.days });
      testID = 'home-rule-end-card';
      actions = [
        { label: t('rule.end.drop'), mode: 'text', testID: 'home-rule-drop', onPress: () => void loop.endRule('drop').then(onDone, onDone) },
        { label: t('rule.end.change'), mode: 'text', testID: 'home-rule-change', onPress: () => router.push({ pathname: '/rule', params: { change: '1' } }) },
        { label: t('rule.end.keep'), mode: 'contained', icon: 'repeat', testID: 'home-rule-keep', onPress: () => void loop.endRule('keep').then(onDone, onDone) },
      ];
      break;
    default: {
      const never: never = card;
      return never;
    }
  }

  return (
    <MotionView entering={ENTER} exiting={EXIT} layout={LAYOUT}>
      <Card mode="contained" style={{ backgroundColor: theme.colors.tertiaryContainer }} testID={testID}>
        <Card.Content style={styles.content}>
          <View style={styles.row}>
            <Icon source={icon} size={20} color={fg} />
            <Text variant="titleSmall" style={[styles.flex, { color: fg }]}>
              {title}
            </Text>
          </View>
          {body !== null ? (
            <Text variant="bodySmall" style={{ color: fg }}>
              {body}
            </Text>
          ) : null}
          {extra}
          <View style={styles.actions}>
            {actions.map((action) => (
              <Button
                key={action.testID}
                compact
                labelStyle={styles.actionLabel}
                mode={action.mode}
                icon={action.icon}
                textColor={action.mode === 'text' ? fg : undefined}
                testID={action.testID}
                onPress={() => {
                  tap();
                  action.onPress();
                }}>
                {action.label}
              </Button>
            ))}
          </View>
        </Card.Content>
      </Card>
    </MotionView>
  );
}

/** Up to three of yesterday's purchases, each with two buttons. Untagged is a normal state. */
function WorthRows({ items, money, onAllAnswered }: { items: readonly WorthItem[]; money: (minor: number) => string; onAllAnswered: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const loop = useLoopService();
  const [answers, setAnswers] = useState<ReadonlyMap<string, boolean>>(new Map());
  const fg = theme.colors.onTertiaryContainer;

  const answer = (id: string, worthIt: boolean) => {
    tap();
    loop.tag(id, worthIt).then(
      () => {
        const next = new Map(answers).set(id, worthIt);
        setAnswers(next);
        if (items.every((item) => next.has(item.id))) setTimeout(onAllAnswered, 600);
      },
      () => undefined,
    );
  };

  return (
    <View style={styles.rows}>
      {items.map((item) => {
        const given = answers.get(item.id);
        return (
          <MotionView key={item.id} layout={LAYOUT} style={[styles.worthRow, { backgroundColor: theme.colors.surface }]} testID={`home-worth-row-${item.id}`}>
            <View style={styles.flex}>
              <Text variant="bodyMedium" numberOfLines={1}>
                {item.merchant ?? item.description ?? t('worth.card.purchase')}
              </Text>
              <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {money(item.amountMinor)}
              </Text>
            </View>
            {given === undefined ? (
              <>
                <IconButton
                  hitSlop={8}
                  icon="thumb-up-outline"
                  mode="contained-tonal"
                  size={20}
                  accessibilityLabel={t('worth.yes')}
                  testID={`home-worth-yes-${item.id}`}
                  onPress={() => answer(item.id, true)}
                />
                <IconButton
                  hitSlop={8}
                  icon="thumb-down-outline"
                  size={20}
                  accessibilityLabel={t('worth.no')}
                  testID={`home-worth-no-${item.id}`}
                  onPress={() => answer(item.id, false)}
                />
              </>
            ) : (
              <MotionView entering={ENTER} style={styles.row}>
                <Icon source={given ? 'thumb-up' : 'thumb-down'} size={18} color={fg} />
                <Text variant="labelLarge" style={{ color: theme.colors.onSurface }}>
                  {t(given ? 'worth.yes' : 'worth.no')}
                </Text>
              </MotionView>
            )}
          </MotionView>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Short on purpose (D-282): title, one line, buttons 36 high whose touch area is 48.
  content: {
    gap: 4,
    paddingVertical: 10,
  },
  actionLabel: {
    marginVertical: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 4,
  },
  rows: {
    gap: 6,
  },
  worthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingLeft: 12,
    paddingVertical: 2,
    gap: 4,
  },
});
