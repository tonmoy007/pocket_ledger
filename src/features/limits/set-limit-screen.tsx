import { SelectChip } from '@/components/select-chip';
import { scaleStep } from '@/domain/money/currency';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, IconButton, List, SegmentedButtons, Switch, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { StateView } from '@/components/state-view';
import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { DEFAULT_ALERTS, LIMIT_STEP_MINOR } from '@/domain/limits/alert-levels';
import { ALERT_LEVELS, type Limit, type LimitAlerts, type LimitPeriod, type LimitScope, type UsualResult } from '@/domain/limits/limits';
import { formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import { groupLabel } from '@/features/categories/group-label';
import { categoryLabel } from '@/features/receipt/category-label';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { LimitError } from '@/services/limit-service';
import { useGroupService, useLedgerService, useLimitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { removedLimitUndo } from './limits-screen';

const EARNINGS_GROUP = 'grp_earnings';

interface Loaded {
  readonly existing: Limit | null;
  readonly categories: readonly Category[];
  readonly groups: readonly CategoryGroup[];
}

/**
 * Set or change a limit (D-114, D-116): starts from your usual (median of the last three months,
 * rounded up to ৳500) and moves in ৳500 steps. Essentials get no suggested number. A limit never
 * blocks saving an entry.
 */
export function SetLimitScreen() {
  const { t, moneyFormat } = useTranslation();
  const limitStep = scaleStep(LIMIT_STEP_MINOR, moneyFormat.currency);
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; categoryId?: string }>();
  const limits = useLimitService();
  const groupsService = useGroupService();
  const ledger = useLedgerService();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [scope, setScope] = useState<LimitScope>('category');
  const [targetId, setTargetId] = useState<string | null>(params.categoryId ?? null);
  const [period, setPeriod] = useState<LimitPeriod>('month');
  const [amount, setAmount] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [alerts, setAlerts] = useState<LimitAlerts>(DEFAULT_ALERTS);
  const [usual, setUsual] = useState<UsualResult | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([params.id ? limits.find(params.id) : Promise.resolve(null), ledger.listExpenseCategories(), groupsService.listGroups()]).then(
      ([existing, categories, groups]) => {
        if (cancelled) return;
        setLoaded({ existing, categories, groups: groups.filter((group) => group.id !== EARNINGS_GROUP) });
        if (existing !== null) {
          setScope(existing.scope);
          setTargetId(existing.targetId);
          setPeriod(existing.period);
          setAmount(formatAmountForInput(existing.amountMinor));
          setAmountTouched(true);
          setAlerts(existing.alerts);
        }
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [params.id, limits, ledger, groupsService]);

  // The usual for this target and period; the amount starts there until the user types one.
  useEffect(() => {
    let cancelled = false;
    if (targetId === null) return;
    const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
    limits.usual({ scope, targetId }, period, weekStart).then(
      (found) => {
        if (cancelled) return;
        setUsual(found);
        if (!amountTouched && found.status === 'ready') setAmount(formatAmountForInput(found.suggestedMinor));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [limits, scope, targetId, period, amountTouched, weekStartSetting]);

  const amountMinor = useMemo(() => parseAmountToMinor(amount), [amount]);
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const editing = loaded?.existing ?? null;

  if (failed) return <StateView tone="error" icon="alert-circle-outline" title={t('learned.error')} />;
  if (loaded === null) return <StateView loading title={t('limits.edit.title')} />;

  const step = (by: 1 | -1) => {
    const base = amountMinor ?? 0;
    const next = Math.max(limitStep, Math.round(base / limitStep) * limitStep + by * limitStep);
    setAmountTouched(true);
    setAmount(formatAmountForInput(next));
  };

  const save = async () => {
    if (targetId === null || amountMinor === null || amountMinor <= 0) {
      setError('limits.error.INVALID_INPUT');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await limits.save({
        id: editing?.id ?? randomUUID(),
        scope,
        targetId,
        period,
        amountMinor,
        alerts,
        expectedUpdatedAt: editing?.updatedAt ?? null,
      });
      router.back();
    } catch (caught) {
      setError(caught instanceof LimitError ? (`limits.error.${caught.code}` as TranslationKey) : 'limits.error.save');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (editing === null) return;
    setBusy(true);
    try {
      const { undoId } = await limits.remove(editing.id);
      removedLimitUndo.undoId = undoId;
      router.back();
    } catch {
      setError('limits.error.save');
    } finally {
      setBusy(false);
    }
  };

  const usualText: string | null =
    usual === null || targetId === null
      ? null
      : usual.status === 'ready'
        ? t(period === 'month' ? 'limits.usual.month' : 'limits.usual.week', { amount: money(usual.usualMinor) })
        : usual.status === 'essential'
          ? t('limits.usual.essential')
          : t('limits.usual.notEnough');

  const targets =
    scope === 'category'
      ? loaded.categories.map((category) => ({ id: category.id, icon: category.icon, label: categoryLabel(category, t, category.name) }))
      : loaded.groups.map((group) => ({ id: group.id, icon: group.icon, label: groupLabel(group, t) }));

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
      testID="set-limit-screen">
      <Text variant="labelLarge">{t('limits.edit.on')}</Text>
      <SegmentedButtons
        value={scope}
        onValueChange={(value) => {
          if (editing !== null || (value !== 'category' && value !== 'group')) return;
          setScope(value);
          setTargetId(null);
          setUsual(null);
        }}
        buttons={[
          { value: 'category', label: t('limits.edit.category'), testID: 'set-limit-scope-category', disabled: editing !== null },
          { value: 'group', label: t('limits.edit.group'), testID: 'set-limit-scope-group', disabled: editing !== null },
        ]}
      />
      <View style={styles.wrap}>
        {targets.map((target) => {
          const selected = target.id === targetId;
          return (
            <SelectChip
              key={target.id}
              icon={selected ? 'check' : target.icon}
              selected={selected}
              mode={selected ? 'flat' : 'outlined'}
              disabled={editing !== null && !selected}
              accessibilityState={{ selected }}
              testID={`set-limit-target-${target.id}`}
              onPress={() => {
                setTargetId(target.id);
                setUsual(null);
              }}>
              {target.label}
            </SelectChip>
          );
        })}
      </View>

      <Text variant="labelLarge">{t('limits.edit.period')}</Text>
      <SegmentedButtons
        value={period}
        onValueChange={(value) => {
          if (value === 'month' || value === 'week') setPeriod(value);
        }}
        buttons={[
          { value: 'month', label: t('limits.period.month'), testID: 'set-limit-period-month' },
          { value: 'week', label: t('limits.period.week'), testID: 'set-limit-period-week' },
        ]}
      />

      <View style={styles.amountRow}>
        <IconButton hitSlop={8} icon="minus" mode="contained-tonal" accessibilityLabel={t('limits.step.down', { amount: money(limitStep) })} testID="set-limit-down" onPress={() => step(-1)} />
        <TextInput
          mode="outlined"
          style={styles.flex}
          label={t('limits.edit.amount')}
          value={amount}
          keyboardType="decimal-pad"
          left={<TextInput.Affix text={moneyFormat.symbol} />}
          testID="set-limit-amount"
          onChangeText={(value) => {
            setAmountTouched(true);
            setAmount(value);
          }}
        />
        <IconButton hitSlop={8} icon="plus" mode="contained-tonal" accessibilityLabel={t('limits.step.up', { amount: money(limitStep) })} testID="set-limit-up" onPress={() => step(1)} />
      </View>
      {usualText !== null ? (
        <HelperText type="info" testID="set-limit-usual">
          {usualText}
        </HelperText>
      ) : null}

      <Text variant="labelLarge">{t('limits.edit.alerts')}</Text>
      {ALERT_LEVELS.map((level) => (
        <List.Item
          key={level}
          title={t(`limits.alert.${level}`)}
          titleNumberOfLines={2}
          testID={`set-limit-alert-${level}`}
          onPress={() => setAlerts((current) => ({ ...current, [level]: !current[level] }))}
          right={() => (
            <Switch value={alerts[level]} onValueChange={(on) => setAlerts((current) => ({ ...current, [level]: on }))} />
          )}
        />
      ))}

      {error ? (
        <HelperText type="error" testID="set-limit-error">
          {t(error)}
        </HelperText>
      ) : null}
      <ActionButton
        kind="leave"
        icon="check"
        label={t('limits.edit.save')}
        busyLabel={t('action.saving')}
        failedLabel={t('action.saveFailed')}
        reason={error !== null ? t(error) : undefined}
        status={busy ? 'busy' : error !== null ? 'failed' : 'idle'}
        disabled={targetId === null}
        testID="set-limit-save"
        onPress={() => void save()}
      />
      {editing !== null ? (
        <Button mode="text" icon="delete-outline" disabled={busy} testID="set-limit-remove" onPress={() => void remove()}>
          {t('limits.edit.remove')}
        </Button>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
});
