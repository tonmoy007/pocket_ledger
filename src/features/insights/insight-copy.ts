import type { CategoryGroup } from '@/domain/category/groups';
import type { Idea } from '@/domain/insights/ideas';
import type { Insight, Patterns } from '@/domain/insights/spending-memory';
import { formatCount, formatDate, formatDateRange, formatWeekdayShort } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

import { categoryLabel } from '../receipt/category-label';
import { groupLabel } from '../categories/group-label';

type Language = 'en' | 'bn';
type Translate = (key: TranslationKey, params?: TranslationParams) => string;

export interface NameBook {
  readonly categories: ReadonlyMap<string, { readonly id: string; readonly name: string; readonly isDefault: boolean }>;
  readonly groups: ReadonlyMap<string, CategoryGroup>;
}

export interface CopyContext {
  readonly t: Translate;
  readonly language: Language;
  readonly money: (minor: number) => string;
  readonly names: NameBook;
}

export function categoryName(id: string, { t, names }: Pick<CopyContext, 't' | 'names'>): string {
  const category = names.categories.get(id);
  return category === undefined ? t('limits.unknown') : categoryLabel(category, t, t('transactions.uncategorized'));
}

export function groupName(id: string, { t, names }: Pick<CopyContext, 't' | 'names'>): string {
  const group = names.groups.get(id);
  return group === undefined ? t('limits.unknown') : groupLabel(group, t);
}

/** Templated text only (SRS §23.4): every word comes from `en` or `bn`, never from a model. */
export function insightText(insight: Insight, context: CopyContext): string {
  const { t, money, language } = context;
  switch (insight.type) {
    case 'weekly_spending': {
      const params = { current: money(insight.currentMinor), usual: money(insight.baselineMinor), percent: formatCount(Math.abs(insight.changePercent ?? 0), language) };
      return t(insight.direction === 'up' ? 'insights.weekly.up' : insight.direction === 'down' ? 'insights.weekly.down' : 'insights.weekly.steady', params);
    }
    case 'category_up':
      return t('insights.category.up', { name: categoryName(insight.categoryId, context), current: money(insight.currentMinor), usual: money(insight.baselineMinor) });
    case 'unusual_expense':
      return t('insights.unusual', {
        name: categoryName(insight.categoryId, context),
        amount: money(insight.amountMinor),
        date: formatDate(insight.date, language),
        usual: money(insight.medianMinor),
      });
    default: {
      const never: never = insight;
      return never;
    }
  }
}

/** How the figure was found, shown under it (SRS §9.3: evidence, not a confidence score). */
export function insightEvidence(insight: Insight, { t, language }: Pick<CopyContext, 't' | 'language'>): string {
  if (insight.evidence.weeksOfHistory !== undefined) return t('insights.evidence.weeks', { weeks: formatCount(insight.evidence.weeksOfHistory, language) });
  return t('insights.evidence.entries', { count: formatCount(insight.evidence.entryCount, language), range: formatDateRange(insight.evidence.range, language) });
}

function joinTwo(names: readonly string[], t: Translate): string {
  const [a, b] = names;
  if (a === undefined) return '';
  return b === undefined ? a : t('ideas.and', { a, b });
}

export function ideaText(idea: Idea, context: CopyContext): string {
  const { t, money, language } = context;
  switch (idea.type) {
    case 'pace':
      return t('ideas.pace', { name: groupName(idea.groupId, context), current: money(idea.currentMinor), usual: money(idea.usualMinor), day: formatCount(idea.day, language) });
    case 'budget':
      return t('ideas.budget', { name: categoryName(idea.categoryId, context), usual: money(idea.usualMinor), suggested: money(idea.suggestedMinor) });
    case 'hidden':
      return t('ideas.hidden', {
        inside: joinTwo(idea.insideCategoryIds.map((id) => categoryName(id, context)), t),
        name: categoryName(idea.categoryId, context),
        amount: money(idea.insideMinor),
      });
    case 'kind':
      return t('ideas.kind', { kind: t(`ideas.kind.${idea.kind}` as TranslationKey), current: money(idea.currentMinor), usual: money(idea.usualMinor) });
    default: {
      const never: never = idea;
      return never;
    }
  }
}

/** The plain patterns, each line one figure. */
export function patternLines(patterns: Patterns, context: CopyContext): string[] {
  const { t, money, language } = context;
  const lines = [
    t('insights.patterns.perDay', { amount: money(patterns.averagePerDayMinor) }),
    `${t('insights.patterns.perWeek', { amount: money(patterns.averagePerWeekMinor) })} · ${t('insights.patterns.perMonth', { amount: money(patterns.averagePerMonthMinor) })}`,
  ];
  if (patterns.busiestWeekday !== null) lines.push(t('insights.patterns.busiest', { day: formatWeekdayShort(patterns.busiestWeekday, language) }));
  if (patterns.topCategories.length > 0) {
    lines.push(t('insights.patterns.topCategories', { list: patterns.topCategories.map((item) => categoryName(item.categoryId, context)).join(', ') }));
  }
  if (patterns.topMerchants.length > 0) lines.push(t('insights.patterns.topMerchants', { list: patterns.topMerchants.map((item) => item.name).join(', ') }));
  return lines;
}
