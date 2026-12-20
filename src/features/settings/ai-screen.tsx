import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Dialog, HelperText, Icon, IconButton, List, Portal, SegmentedButtons, Surface, Switch, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { HELPER_MANIFESTS, NEVER_DOES, type HelperManifest } from '@/ai/helpers/manifests';
import { WORKFLOWS, workflowFor } from '@/ai/workflows/definitions';
import { STARTUP_BUDGET_MS } from '@/ai/workflows/startup-queue';
import { MotionView } from '@/components/motion-view';
import type { WorkflowRun } from '@/db/repositories/workflow-run-repository';
import { helperSwitch, isHelperOn, isWorkflowOn, stepBatteryCutoff, type AiSettings, type HelperMode } from '@/domain/ai/ai-settings';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ModelCard, PhoneLines } from '@/features/settings/model-card';
import { useHelperStats, useSettingsService, useWorkflowRunner } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { useStartupStore } from '@/stores/startup-store';

type Stats = Map<string, { readonly runs: number; readonly kept: number; readonly fellBack: number; readonly averageMs: number }>;

const fade = FadeIn.duration(200).reduceMotion(ReduceMotion.System);
const fadeOut = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

/**
 * Settings › AI on this phone (D-137): the master switch, phone details (off by default, D-132),
 * the on-device model imported from a file (D-167, D-178), the battery cut-off (D-131), then Helpers and Workflows with
 * their switches (D-126, D-128).
 */
export function AiScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const settingsService = useSettingsService();
  const ai = useSettingsStore((state) => state.ai);
  const runner = useWorkflowRunner();
  const helperStats = useHelperStats();
  const startup = useStartupStore((state) => state.summary);
  const [stats, setStats] = useState<Stats>(new Map());
  const [runs, setRuns] = useState<readonly WorkflowRun[]>([]);
  const [open, setOpen] = useState<HelperManifest | null>(null);
  const [saveError, setSaveError] = useState(false);

  useFocusEffect(
    useCallback(() => {
      helperStats.summary().then(setStats, () => undefined);
      runner.recent(8).then(setRuns, () => undefined);
    }, [helperStats, runner]),
  );

  /** Resolves true once saved, false when the save failed (the error line shows then). */
  const saveTracked = (next: AiSettings): Promise<boolean> => {
    setSaveError(false);
    return settingsService.setAiSettings(next).then(
      () => true,
      () => {
        setSaveError(true);
        return false;
      },
    );
  };
  const save = (next: AiSettings) => {
    void saveTracked(next);
  };
  const count = (value: number) => formatCount(value, language);

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="ai-screen">
      <Surface mode="flat" elevation={0} style={[styles.card, { borderColor: theme.colors.outlineVariant }]}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="titleMedium">{t('ai.master')}</Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('ai.master.body')}
            </Text>
          </View>
          <Switch value={ai.helpersOn} onValueChange={(helpersOn) => save({ ...ai, helpersOn })} testID="ai-master" accessibilityLabel={t('ai.master')} />
        </View>
        <View style={[styles.note, { backgroundColor: theme.colors.secondaryContainer }]}>
          <Icon source="information-outline" size={20} color={theme.colors.onSecondaryContainer} />
          <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSecondaryContainer }]} testID="ai-no-model">
            {t('ai.noModel')}
          </Text>
        </View>
      </Surface>
      {saveError ? (
        <HelperText type="error" testID="ai-save-error">
          {t('ai.saveError')}
        </HelperText>
      ) : null}

      <ModelCard ai={ai} save={saveTracked} />

      <Surface mode="flat" elevation={0} style={[styles.card, { borderColor: theme.colors.outlineVariant }]}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="titleSmall">{t('ai.phoneDetails')}</Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('ai.phoneDetails.body')}
            </Text>
          </View>
          <Switch
            value={ai.showPhoneDetails}
            onValueChange={(showPhoneDetails) => save({ ...ai, showPhoneDetails })}
            testID="ai-phone-details"
            accessibilityLabel={t('ai.phoneDetails')}
          />
        </View>
        {ai.showPhoneDetails ? (
          <MotionView entering={fade} exiting={fadeOut} style={styles.gap} testID="ai-phone-profile">
            <Text variant="labelLarge">{t('ai.phone.title')}</Text>
            <Text variant="bodyMedium">{t('ai.phone.system', { os: Platform.OS === 'ios' ? 'iOS' : 'Android', version: String(Platform.Version) })}</Text>
            <PhoneLines />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('ai.phone.later')}
            </Text>
          </MotionView>
        ) : null}
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="titleSmall" testID="ai-battery-label">
              {t('ai.battery', { percent: count(ai.batteryCutoff) })}
            </Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('ai.battery.body')}
            </Text>
          </View>
          <IconButton
            hitSlop={8}
            icon="minus"
            mode="outlined"
            accessibilityLabel={t('ai.battery.down')}
            disabled={ai.batteryCutoff <= 5}
            onPress={() => save({ ...ai, batteryCutoff: stepBatteryCutoff(ai.batteryCutoff, -1) })}
            testID="ai-battery-down"
          />
          <IconButton
            hitSlop={8}
            icon="plus"
            mode="outlined"
            accessibilityLabel={t('ai.battery.up')}
            disabled={ai.batteryCutoff >= 50}
            onPress={() => save({ ...ai, batteryCutoff: stepBatteryCutoff(ai.batteryCutoff, 1) })}
            testID="ai-battery-up"
          />
        </View>
      </Surface>

      <View style={styles.gap}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('ai.helpers')}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('ai.helpers.body')}
        </Text>
      </View>
      <Surface mode="flat" elevation={0} style={[styles.list, { borderColor: theme.colors.outlineVariant }]} testID="ai-helpers">
        {HELPER_MANIFESTS.map((manifest) => {
          const later = manifest.status === 'later';
          const on = isHelperOn(ai, manifest.id);
          const mode = helperSwitch(ai, manifest.id).mode;
          return (
            <List.Item
              key={manifest.id}
              title={t(`helper.${manifest.id}.name` as TranslationKey)}
              description={later ? t('ai.later') : t(mode === 'rules_only' ? 'ai.mode.rules_only' : 'ai.mode.model_when_ready')}
              left={(props) => <List.Icon {...props} icon={manifest.icon} />}
              onPress={() => setOpen(manifest)}
              testID={`ai-helper-${manifest.id}`}
              right={() =>
                later ? (
                  <Chip compact>{t('ai.later')}</Chip>
                ) : (
                  <Switch
                    value={on}
                    disabled={!ai.helpersOn}
                    accessibilityLabel={t(`helper.${manifest.id}.name` as TranslationKey)}
                    onValueChange={(value) => save({ ...ai, helpers: { ...ai.helpers, [manifest.id]: { on: value, mode } } })}
                    testID={`ai-helper-${manifest.id}-switch`}
                  />
                )
              }
            />
          );
        })}
      </Surface>

      <View style={styles.gap}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('ai.workflows')}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('ai.workflows.body')}
        </Text>
      </View>
      <Surface mode="flat" elevation={0} style={[styles.list, { borderColor: theme.colors.outlineVariant }]} testID="ai-workflows">
        {WORKFLOWS.map((workflow) => (
          <List.Item
            key={workflow.id}
            title={t(`workflow.${workflow.id}.name` as TranslationKey)}
            description={t(`workflow.${workflow.id}.body` as TranslationKey)}
            descriptionNumberOfLines={3}
            left={(props) => <List.Icon {...props} icon={workflow.icon} />}
            testID={`ai-workflow-${workflow.id}`}
            right={() =>
              workflow.status === 'later' ? (
                <Chip compact>{t('ai.later')}</Chip>
              ) : (
                <Switch
                  value={isWorkflowOn(ai, workflow.id)}
                  accessibilityLabel={t(`workflow.${workflow.id}.name` as TranslationKey)}
                  onValueChange={(value) => save({ ...ai, workflows: { ...ai.workflows, [workflow.id]: value } })}
                  testID={`ai-workflow-${workflow.id}-switch`}
                />
              )
            }
          />
        ))}
      </Surface>

      <Text variant="titleSmall" accessibilityRole="header">
        {t('ai.recent')}
      </Text>
      <View testID="ai-recent-runs">
        {runs.length === 0 ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('ai.recent.empty')}
          </Text>
        ) : (
          runs.map((run) => (
            <List.Item
              key={run.id}
              title={t(`workflow.${run.workflowId}.name` as TranslationKey)}
              description={`${t(`run.status.${run.status}` as TranslationKey)} · ${t('run.step', { step: count(Math.min(run.stepIndex, run.stepCount)), count: count(run.stepCount) })}`}
              left={(props) => <List.Icon {...props} icon={workflowFor(run.workflowId).icon} />}
            />
          ))
        )}
      </View>
      {startup !== null ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="ai-startup-time">
          {t(startup.ms > STARTUP_BUDGET_MS ? 'ai.startup.over' : 'ai.startup', { ms: count(startup.ms) })}
        </Text>
      ) : null}

      <Portal>
        <Dialog visible={open !== null} onDismiss={() => setOpen(null)} testID="ai-helper-sheet">
          {open !== null ? (
            <HelperSheet
              manifest={open}
              ai={ai}
              stats={stats.get(open.id)}
              onMode={(mode) => save({ ...ai, helpers: { ...ai.helpers, [open.id]: { on: helperSwitch(ai, open.id).on, mode } } })}
              onClose={() => setOpen(null)}
            />
          ) : null}
        </Dialog>
      </Portal>
    </ScrollView>
  );
}

function HelperSheet({
  manifest,
  ai,
  stats,
  onMode,
  onClose,
}: {
  manifest: HelperManifest;
  ai: AiSettings;
  stats: { readonly runs: number; readonly kept: number; readonly fellBack: number } | undefined;
  onMode: (mode: HelperMode) => void;
  onClose: () => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const count = (value: number) => formatCount(value, language);
  return (
    <>
      <Dialog.Title>{t(`helper.${manifest.id}.name` as TranslationKey)}</Dialog.Title>
      <Dialog.ScrollArea>
        <ScrollView contentContainerStyle={styles.sheet}>
          <Text variant="bodyMedium">{t(`helper.${manifest.id}.purpose` as TranslationKey)}</Text>
          <Text variant="labelLarge">{t('ai.reads')}</Text>
          <Text variant="bodyMedium">{manifest.reads.map((tool) => t(`tool.${tool}` as TranslationKey)).join(', ')}</Text>
          <Text variant="labelLarge">{t('ai.suggests')}</Text>
          <Text variant="bodyMedium">{t(`suggest.${manifest.suggests}` as TranslationKey)}</Text>
          <Text variant="labelLarge">{t('ai.never')}</Text>
          <Text variant="bodyMedium">{NEVER_DOES.map((item) => t(`never.${item}` as TranslationKey)).join(' · ')}</Text>
          {manifest.status === 'ready' ? (
            <>
              <Text variant="labelLarge">{t('ai.mode')}</Text>
              <SegmentedButtons
                value={helperSwitch(ai, manifest.id).mode}
                onValueChange={(value) => onMode(value === 'rules_only' ? 'rules_only' : 'model_when_ready')}
                buttons={[
                  { value: 'model_when_ready', label: t('ai.mode.model_when_ready'), testID: 'ai-helper-mode-model' },
                  { value: 'rules_only', label: t('ai.mode.rules_only'), testID: 'ai-helper-mode-rules' },
                ]}
              />
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="ai-helper-stats">
                {stats === undefined || stats.runs === 0
                  ? t('ai.stats.none')
                  : t('ai.stats', { runs: count(stats.runs), kept: count(stats.kept), fellBack: count(stats.fellBack) })}
              </Text>
            </>
          ) : (
            <Chip compact style={styles.start}>
              {t('ai.later')}
            </Chip>
          )}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button onPress={onClose} testID="ai-helper-sheet-close">
          {t('common.close')}
        </Button>
      </Dialog.Actions>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  card: { borderRadius: 16, padding: 16, gap: 12, borderWidth: 1 },
  list: { borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  gap: { gap: 4 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 12, padding: 12 },
  sheet: { gap: 8, paddingVertical: 8 },
  start: { alignSelf: 'flex-start' },
});
