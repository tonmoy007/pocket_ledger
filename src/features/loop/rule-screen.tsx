import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, SegmentedButtons, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion, ZoomIn } from 'react-native-reanimated';

import { SelectChip } from '@/components/select-chip';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { ManagedCategory } from '@/domain/category/category';
import { fitsType } from '@/domain/category/category';
import { dayOfWeek, toLocalDate } from '@/domain/date/local-date';
import { RULE_TYPES, type HabitRule, type RuleType } from '@/domain/habit/rules';
import { formatAmount, parseAmountToMinor } from '@/domain/money/money';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { categoryLabel } from '@/features/receipt/category-label';
import { PayeeOffers } from '@/features/suggest/text-offers';
import { useEntryTexts } from '@/features/suggest/use-entry-texts';
import { formatCount, formatDate, formatWeekdayShort } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { LoopError } from '@/services/loop-service';
import { useCategoryService, useLoopService } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

import { useLoaded } from './use-loaded';

const RULE_ICON: Readonly<Record<RuleType, string>> = {
  per_purchase_cap: 'tag-outline',
  daily_cap: 'calendar-today',
  weekly_cap: 'calendar-week',
  no_spend_day: 'cancel',
};

/**
 * Nijer Niyom (SRS §23.5.9): one rule the user writes for themselves, for one week. Progress is a
 * rolling count, never a streak; a day that did not hold is shown plainly, with no message.
 * Essentials are never offered.
 */
export function RuleScreen() {
  const params = useLocalSearchParams<{ change?: string; categoryId?: string; cap?: string }>();
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const loop = useLoopService();
  const categoryService = useCategoryService();
  const load = useCallback(() => loop.rule(), [loop]);
  const { state, reload } = useLoaded(load);
  const [editing, setEditing] = useState(params.change === '1' || typeof params.categoryId === 'string');
  const [categories, setCategories] = useState<readonly ManagedCategory[]>([]);
  const money = (minor: number) => formatAmount(minor, moneyFormat);

  useEffect(() => {
    categoryService.listManaged().then(
      (list) => setCategories(list.filter((category) => !category.hidden && fitsType(category.type, 'expense') && category.spendClass !== 'essential' && category.id !== 'cat_untracked')),
      () => setCategories([]),
    );
  }, [categoryService]);

  if (state.status === 'loading') return <StateView loading title={t('rule.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('rule.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { rule, progress, today } = state.value;
  const targetName = (item: HabitRule) => {
    if (item.merchant !== null) return item.merchant;
    const category = categories.find((candidate) => candidate.id === item.categoryId);
    return category === undefined ? t('limits.unknown') : categoryLabel(category, t, category.name);
  };

  if (editing || rule === null) {
    return (
      <RuleEditor
        categories={categories}
        replacing={rule}
        initialCategoryId={typeof params.categoryId === 'string' ? params.categoryId : (rule?.categoryId ?? null)}
        initialCap={typeof params.cap === 'string' ? params.cap : rule?.capMinor != null ? amountInputText(rule.capMinor) : ''}
        initialType={rule?.ruleType ?? 'weekly_cap'}
        onSaved={() => {
          setEditing(false);
          reload();
        }}
        onCancel={rule === null ? null : () => setEditing(false)}
      />
    );
  }

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="rule-screen">
      <MotionView entering={FadeIn.duration(240).reduceMotion(ReduceMotion.System)}>
        <Card mode="contained" style={{ backgroundColor: theme.colors.primaryContainer }}>
          <Card.Content style={styles.cardContent}>
            <View style={styles.row}>
              <Icon source={RULE_ICON[rule.ruleType]} size={24} color={theme.colors.onPrimaryContainer} />
              <Text variant="labelLarge" style={{ color: theme.colors.onPrimaryContainer }}>
                {t('rule.mine')}
              </Text>
            </View>
            <Text variant="headlineSmall" style={{ color: theme.colors.onPrimaryContainer }} testID="rule-text">
              {t(`rule.text.${rule.ruleType}`, { name: targetName(rule), amount: rule.capMinor === null ? '' : money(rule.capMinor) })}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onPrimaryContainer }}>
              {t('rule.until', { date: formatDate(rule.endsOn, language) })}
            </Text>
          </Card.Content>
        </Card>
      </MotionView>

      {progress !== null ? (
        <View style={styles.section}>
          <Text variant="titleMedium" testID="rule-count">
            {progress.daysSoFar === 0 ? t('rule.progress.notStarted') : t('rule.progress.count', { kept: formatCount(progress.keptDays, language), days: formatCount(progress.daysSoFar, language) })}
          </Text>
          <View style={styles.days}>
            {Array.from({ length: 7 }, (_, index) => {
              const day = progress.days[index];
              const date = day?.date ?? null;
              return (
                <View key={index} style={styles.dayColumn}>
                  {day === undefined ? (
                    <View style={[styles.day, { borderColor: theme.colors.outlineVariant }]} />
                  ) : (
                    <MotionView
                      entering={ZoomIn.delay(index * 40).duration(200).reduceMotion(ReduceMotion.System)}
                      style={[styles.day, { backgroundColor: day.kept ? theme.colors.primary : theme.colors.surfaceVariant, borderColor: day.kept ? theme.colors.primary : theme.colors.outline }]}
                      accessibilityLabel={t(day.kept ? 'rule.day.held' : 'rule.day.notHeld')}>
                      {day.kept ? <Icon source="check" size={16} color={theme.colors.onPrimary} /> : null}
                    </MotionView>
                  )}
                  <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {date === null ? ' ' : formatWeekdayShort(dayOfWeek(date), language)}
                  </Text>
                </View>
              );
            })}
          </View>
          {rule.ruleType === 'weekly_cap' && rule.capMinor !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('rule.weekSpent', { spent: money(progress.weekSpentMinor), cap: money(rule.capMinor) })}
            </Text>
          ) : null}
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('rule.progress.note')}
          </Text>
        </View>
      ) : null}

      {progress?.finished === true ? (
        <Card mode="outlined">
          <Card.Content style={styles.cardContent}>
            <Text variant="titleMedium">{t('rule.end.title')}</Text>
            <View style={styles.actions}>
              <Button testID="rule-drop" onPress={() => void loop.endRule('drop').then(reload, () => undefined)}>
                {t('rule.end.drop')}
              </Button>
              <Button testID="rule-change" onPress={() => setEditing(true)}>
                {t('rule.end.change')}
              </Button>
              <Button mode="contained" icon="repeat" testID="rule-keep" onPress={() => void loop.endRule('keep').then(reload, () => undefined)}>
                {t('rule.end.keep')}
              </Button>
            </View>
          </Card.Content>
        </Card>
      ) : (
        <View style={styles.actions}>
          <Button testID="rule-stop" onPress={() => void loop.endRule('drop').then(reload, () => undefined)}>
            {t('rule.stop')}
          </Button>
          <Button mode="contained-tonal" icon="refresh" testID="rule-fresh" onPress={() => setEditing(true)}>
            {t('rule.fresh')}
          </Button>
        </View>
      )}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('rule.today', { date: formatDate(today, language) })}
      </Text>
    </ScrollView>
  );
}

function RuleEditor({
  categories,
  replacing,
  initialCategoryId,
  initialCap,
  initialType,
  onSaved,
  onCancel,
}: {
  categories: readonly ManagedCategory[];
  replacing: HabitRule | null;
  initialCategoryId: string | null;
  initialCap: string;
  initialType: RuleType;
  onSaved: () => void;
  onCancel: (() => void) | null;
}) {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const loop = useLoopService();
  const [ruleType, setRuleType] = useState<RuleType>(initialType);
  const [target, setTarget] = useState<'category' | 'shop'>(replacing?.merchant != null ? 'shop' : 'category');
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId);
  const [shop, setShop] = useState(replacing?.merchant ?? '');
  const pastTexts = useEntryTexts('expense');
  const [cap, setCap] = useState(initialCap);
  const [error, setError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [hintFor, setHintFor] = useState<{ readonly categoryId: string; readonly text: string } | null>(null);

  // A suggested weekly cap from the user's own usual week, never stricter than their history.
  useEffect(() => {
    if (categoryId === null || target !== 'category') return;
    let cancelled = false;
    loop.ruleSuggestion(categoryId).then(
      (suggestion) => {
        if (!cancelled && suggestion !== null) setHintFor({ categoryId, text: t('rule.editor.usual', { amount: formatAmount(suggestion.usualWeekMinor, moneyFormat) }) });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [categoryId, target, loop, t, moneyFormat]);

  const hint = target === 'category' && hintFor !== null && hintFor.categoryId === categoryId ? hintFor.text : null;
  const capMinor = parseAmountToMinor(cap);
  const needsCap = ruleType !== 'no_spend_day';
  const capOk = !needsCap || (capMinor !== null && capMinor > 0);
  const targetOk = target === 'category' ? categoryId !== null : shop.trim().length > 0;

  const save = () => {
    setShowErrors(true);
    if (!capOk || !targetOk) return;
    const input = {
      id: randomUUID(),
      ruleType,
      categoryId: target === 'category' ? categoryId : null,
      merchant: target === 'shop' ? shop.trim() : null,
      capMinor: needsCap ? capMinor : null,
      startsOn: toLocalDate(systemClock()),
    };
    loop.startRule(input, { replace: true }).then(
      () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        onSaved();
      },
      (caught: unknown) => setError(t(caught instanceof LoopError && caught.code === 'ESSENTIAL' ? 'rule.error.essential' : 'rule.error.save')),
    );
  };

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="rule-editor">
      <Text variant="titleLarge">{t('rule.editor.title')}</Text>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('rule.editor.body')}
      </Text>

      <View style={styles.section}>
        <Text variant="titleSmall">{t('rule.editor.type')}</Text>
        <View style={styles.chips}>
          {RULE_TYPES.map((type) => (
            <SelectChip key={type} icon={RULE_ICON[type]} selected={ruleType === type} testID={`rule-type-${type}`} onPress={() => setRuleType(type)}>
              {t(`rule.type.${type}`)}
            </SelectChip>
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <Text variant="titleSmall">{t('rule.editor.target')}</Text>
        <SegmentedButtons
          value={target}
          onValueChange={(value) => setTarget(value === 'shop' ? 'shop' : 'category')}
          buttons={[
            { value: 'category', label: t('rule.editor.category'), icon: 'shape-outline', testID: 'rule-target-category' },
            { value: 'shop', label: t('rule.editor.shop'), icon: 'storefront-outline', testID: 'rule-target-shop' },
          ]}
        />
        {target === 'category' ? (
          <View style={styles.chips}>
            {categories.map((category) => (
              <SelectChip key={category.id} icon={category.icon} selected={categoryId === category.id} testID={`rule-category-${category.id}`} onPress={() => setCategoryId(category.id)}>
                {categoryLabel(category, t, category.name)}
              </SelectChip>
            ))}
          </View>
        ) : (
          <>
            <TextInput mode="outlined" dense label={t('rule.editor.shopName')} value={shop} maxLength={120} testID="rule-shop" onChangeText={setShop} />
            <PayeeOffers history={pastTexts} text={shop} testID="rule-shop-offers" onPick={setShop} />
          </>
        )}
        {showErrors && !targetOk ? <HelperText type="error">{t('rule.editor.targetNeeded')}</HelperText> : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('rule.editor.essentials')}
        </Text>
      </View>

      {needsCap ? (
        <View style={styles.section}>
          <TextInput
            mode="outlined"
            label={t(`rule.editor.cap.${ruleType}`)}
            value={cap}
            keyboardType="decimal-pad"
            left={<TextInput.Affix text={moneyFormat.symbol} />}
            error={showErrors && !capOk}
            testID="rule-cap"
            onChangeText={setCap}
          />
          {hint !== null ? <HelperText type="info">{hint}</HelperText> : null}
        </View>
      ) : null}

      {error !== null ? <HelperText type="error">{error}</HelperText> : null}
      <View style={styles.actions}>
        {onCancel !== null ? <Button onPress={onCancel}>{t('common.cancel')}</Button> : null}
        <Button mode="contained" icon="flag-outline" testID="rule-save" onPress={save}>
          {t('rule.editor.save')}
        </Button>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 20 },
  cardContent: { gap: 8 },
  section: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  dayColumn: { alignItems: 'center', gap: 4 },
  day: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
});
