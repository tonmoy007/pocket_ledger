import type { StoryFact } from '@/domain/habit/weekly-story';
import { formatCount } from '@/localization/format';
import { categoryName, groupName, type CopyContext } from '@/features/insights/insight-copy';

/** Templated story text only (SRS §23.4): every word comes from `en` or `bn`. */
export function factTitle(fact: StoryFact, context: CopyContext): string {
  const { t, money, language } = context;
  switch (fact.type) {
    case 'week_total':
      return t(`story.fact.week.${fact.direction}`, {
        current: money(fact.currentMinor),
        usual: money(fact.baselineMinor),
        percent: formatCount(Math.abs(fact.changePercent ?? 0), language),
      });
    case 'category_up':
      return t('story.fact.categoryUp', { name: categoryName(fact.categoryId, context), current: money(fact.currentMinor), usual: money(fact.baselineMinor) });
    case 'unusual':
      return t('story.fact.unusual', { name: categoryName(fact.categoryId, context), amount: money(fact.amountMinor), usual: money(fact.medianMinor) });
    case 'group_pace':
      return t('story.fact.groupPace', { name: groupName(fact.groupId, context), current: money(fact.currentMinor), usual: money(fact.usualMinor) });
    case 'worth_it':
      return t('story.fact.worthIt', { name: categoryName(fact.categoryId, context), worth: formatCount(fact.worth, language), total: formatCount(fact.total, language) });
    case 'rule_held':
      return t('story.fact.ruleHeld', { kept: formatCount(fact.keptDays, language), days: formatCount(fact.days, language) });
    case 'counted':
      return t('story.fact.counted', { count: formatCount(fact.checks, language) });
    case 'bills_paid':
      return t('story.fact.billsPaid', { count: formatCount(fact.count, language) });
    case 'top_category':
      return t('story.fact.topCategory', { name: categoryName(fact.categoryId, context), count: formatCount(fact.count, language) });
    default: {
      const never: never = fact;
      return never;
    }
  }
}

export function factIcon(fact: StoryFact): string {
  switch (fact.type) {
    case 'week_total':
      return fact.direction === 'down' ? 'trending-down' : fact.direction === 'up' ? 'trending-up' : 'trending-neutral';
    case 'category_up':
      return 'chart-line-variant';
    case 'unusual':
      return 'star-four-points-outline';
    case 'group_pace':
      return 'speedometer';
    case 'worth_it':
      return 'thumb-up-outline';
    case 'rule_held':
      return 'flag-checkered';
    case 'counted':
      return 'wallet-outline';
    case 'bills_paid':
      return 'calendar-check-outline';
    case 'top_category':
      return 'shape-outline';
    default: {
      const never: never = fact;
      return never;
    }
  }
}
