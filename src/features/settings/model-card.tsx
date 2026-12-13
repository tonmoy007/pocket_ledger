import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Icon, Portal, Surface, Switch, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { appModelFiles, appModelSession } from '@/ai/llm/app-model';
import { readPhoneState } from '@/ai/llm/expo-phone-state';
import { governor, type PhoneState } from '@/ai/llm/governor';
import { runModelCheck } from '@/ai/llm/model-check';
import type { ImportResult, InspectResult } from '@/ai/llm/model-session';
import type { GgufProblem } from '@/ai/models/gguf';
import { checkPlan, displayName, testedModel } from '@/ai/models/imported-model';
import { MotionView } from '@/components/motion-view';
import { SkeletonBlock } from '@/components/skeleton';
import { isModelOn, type AiSettings, type ModelSettings } from '@/domain/ai/ai-settings';
import { formatBytes, formatCount, formatDecimal } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { Language } from '@/domain/settings/settings';
import { useSettingsStore } from '@/stores/settings-store';
import { DURATION } from '@/theme/motion';

type Problem = GgufProblem | Exclude<ImportResult, { ok: true }>['reason'] | 'pick_failed' | 'load_failed' | 'no_answer' | 'too_slow' | 'check_incomplete';
type Picked = Extract<InspectResult, { kind: 'ok' }>;

const IMPORT_STEPS = ['copy', 'verify', 'fingerprint', 'save'] as const;

const fade = FadeIn.duration(DURATION.list).reduceMotion(ReduceMotion.System);
const fadeOut = FadeOut.duration(DURATION.list).reduceMotion(ReduceMotion.System);
const tabular = { fontVariant: ['tabular-nums' as const] };

/** "0.8B" / "135M" parameters, in the reader's digits. */
function paramsText(count: number, language: Language, t: ReturnType<typeof useTranslation>['t']): string {
  if (count >= 1e9) return t('ai.model.paramsB', { count: formatDecimal(count / 1e9, language) });
  return t('ai.model.paramsM', { count: formatCount(Math.max(1, Math.round(count / 1e6)), language) });
}

/**
 * The on-device model card of Settings › AI on this phone (D-178 to D-181; docs/models.md install
 * flow). No model ships with the app: the user picks a .gguf file already on the phone, the app
 * reads its header, shows the size, storage and expected memory against this phone and asks
 * first; then it copies the file in, checks the copy, and runs the 10-second check. Off by
 * default; with it off every helper runs on rules.
 */
export function ModelCard({ ai, save }: { ai: AiSettings; save: (next: AiSettings) => Promise<boolean> }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const session = appModelSession();
  const files = appModelFiles();
  const status = useSyncExternalStore(session.subscribe, session.status);
  const step = useSyncExternalStore(session.subscribe, session.importStep);
  const model = session.installed();
  const [phone, setPhone] = useState<PhoneState | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState<'reading' | 'checking' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [leftover, setLeftover] = useState(0);
  const [details, setDetails] = useState(false);
  const [confirmDetails, setConfirmDetails] = useState(false);
  const savedOn = isModelOn(ai) && model !== null && ai.model?.modelId === model.id;
  // Optimistic UI: the switch moves on the tap; a failed save puts it back.
  const [optimisticOn, setOptimisticOn] = useState<boolean | null>(null);
  const on = optimisticOn ?? savedOn;
  const bytes = (value: number) => formatBytes(value, language);

  useFocusEffect(
    useCallback(() => {
      readPhoneState().then(setPhone, () => setPhone(null));
      setLeftover(files.leftoverBytes());
    }, [files]),
  );

  const verdict = phone === null || model === null ? null : governor(phone, { batteryCutoff: ai.batteryCutoff, minRamBytes: model.minRamBytes });
  const tooHeavy = verdict !== null && !verdict.allowed && (verdict.reason === 'too_little_ram' || verdict.reason === 'ram_unknown');

  // Writes only the model part, onto the settings as they are now: a check takes seconds and the
  // user may change other switches meanwhile.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  const saveModel = useCallback((next: ModelSettings | undefined) => saveRef.current({ ...useSettingsStore.getState().ai, model: next }), []);
  const current = () => useSettingsStore.getState().ai.model;

  /** Runs the 10-second check. `turnOn`: right after an import, which turns the model on when it passes. */
  const check = async (turnOn: boolean) => {
    const target = session.installed();
    if (target === null) return;
    const before = current();
    const wasOn = before?.on === true && before.modelId === target.id && before.check !== null;
    const lastGood = before?.modelId === target.id ? before.check : null;
    setBusy('checking');
    const result = await runModelCheck(session, () => new Date());
    setBusy(null);
    if (result.ok) {
      saveModel({ on: turnOn || current()?.on === true, modelId: target.id, check: result.check });
      return;
    }
    if (wasOn && !turnOn && result.reason === 'no_answer') {
      // An answer cut short (the app went to the background, or one slow run) does not undo a model
      // that already passed: it stays as it was, and the user can check again. A load that fails
      // or is too slow turns it off like a first import.
      setProblem('check_incomplete');
      return;
    }
    setProblem(result.reason);
    saveModel({ on: false, modelId: target.id, check: lastGood });
    await session.unload();
  };

  const choose = async () => {
    setProblem(null);
    setBusy('reading');
    let result: InspectResult;
    try {
      result = await session.inspect();
    } catch {
      setBusy(null);
      setProblem('pick_failed');
      return;
    }
    setBusy(null);
    if (result.kind === 'canceled') return;
    if (result.kind === 'problem') {
      setProblem(result.problem);
      return;
    }
    readPhoneState().then(setPhone, () => undefined);
    setConfirmDetails(false);
    setPicked(result);
  };

  const importPicked = async () => {
    const chosen = picked;
    setPicked(null);
    if (chosen === null) return;
    setProblem(null);
    // The old model is replaced: its switch goes off until the new one passes its check.
    saveModel(undefined);
    const result = await session.importModel(chosen.picked, chosen.info, phone?.totalRamBytes ?? null);
    setLeftover(files.leftoverBytes());
    if (!result.ok) {
      setProblem(result.reason);
      return;
    }
    saveModel({ on: false, modelId: result.model.id, check: null });
    await check(true);
  };

  const toggle = (value: boolean) => {
    setProblem(null);
    if (model === null) return;
    setOptimisticOn(value);
    const settle = (saved: Promise<boolean>) => void saved.finally(() => setOptimisticOn(null));
    const last = current()?.modelId === model.id ? (current()?.check ?? null) : null;
    if (!value) {
      settle(saveModel({ on: false, modelId: model.id, check: last }));
      void session.unload();
      return;
    }
    if (last === null) {
      // Never checked: the switch shows on while the check runs; the check's result decides.
      void check(true).finally(() => setOptimisticOn(null));
      return;
    }
    settle(saveModel({ on: true, modelId: model.id, check: last }));
  };

  const remove = async () => {
    setRemoving(false);
    saveModel(undefined);
    await session.remove().catch(() => setProblem('copy_failed'));
    setLeftover(files.leftoverBytes());
  };

  const freeLeftover = async () => {
    // Leftovers belong to no record: removing them never touches the model in use.
    if (model === null) await session.remove().catch(() => undefined);
    setLeftover(files.leftoverBytes());
  };

  useEffect(() => {
    // A model that vanished (storage cleared) turns the switch off rather than pretending.
    if (status === 'none' && ai.model !== undefined) saveModel(undefined);
  }, [ai.model, saveModel, status]);

  const lastCheck = model !== null && ai.model?.modelId === model.id ? ai.model.check : null;
  const paused = on && verdict !== null && !verdict.allowed && (verdict.reason === 'battery_low' || verdict.reason === 'battery_saver') ? verdict.reason : null;
  const working = busy !== null || status === 'importing';
  const tested = model === null ? null : testedModel(model.sha256);

  const progressText =
    status === 'importing' && step !== null
      ? t(`ai.model.step.${step}` as TranslationKey, { step: formatCount(IMPORT_STEPS.indexOf(step) + 1, language), of: formatCount(IMPORT_STEPS.length, language) })
      : status === 'importing'
        ? t('ai.model.status.importing')
        : t('ai.model.reading');

  const free = files.freeBytes();
  const plan = picked?.plan ?? null;
  const planVerdict = plan === null ? null : checkPlan(plan, { totalRamBytes: phone?.totalRamBytes ?? null, freeBytes: free });

  return (
    <Surface style={[styles.card, { borderColor: theme.colors.outlineVariant }]} elevation={0} testID="ai-model">
      {/* Group 1: what it is and the switch. */}
      <View style={styles.group}>
        <View style={styles.row}>
          <Text variant="titleMedium" style={styles.flex}>
            {t('ai.model.title')}
          </Text>
          <Switch
            value={on}
            // Turning it off is always allowed; turning it on needs the helpers on, a model and enough memory.
            disabled={working || (!on && (!ai.helpersOn || model === null || tooHeavy))}
            onValueChange={toggle}
            testID="ai-model-switch"
            accessibilityLabel={t('ai.model.switch')}
          />
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('ai.model.body')}
        </Text>
      </View>

      {/* Group 2: the model, its key figures and its state. Skeletons stand in while a file is read or copied. */}
      {busy === 'reading' || status === 'importing' ? (
        <MotionView entering={fade} exiting={fadeOut} style={styles.group} testID="ai-model-working" accessibilityLabel={progressText}>
          <SkeletonBlock width="55%" height={16} />
          <View style={styles.stats}>
            <View style={styles.stat}>
              <SkeletonBlock width={88} height={28} />
              <SkeletonBlock width={72} height={12} />
            </View>
            <View style={styles.stat}>
              <SkeletonBlock width={88} height={28} />
              <SkeletonBlock width={72} height={12} />
            </View>
          </View>
          <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]} testID="ai-model-step">
            {progressText}
          </Text>
        </MotionView>
      ) : model !== null ? (
        <MotionView entering={fade} exiting={fadeOut} style={styles.group}>
          <View style={styles.row}>
            <Text variant="titleSmall" style={styles.flex} numberOfLines={1} testID="ai-model-name">
              {model.name}
            </Text>
            {tested !== null ? (
              <View style={styles.badge} testID="ai-model-tested" accessibilityLabel={t('ai.model.tested')}>
                <Icon source="check-decagram-outline" size={14} color={theme.colors.primary} />
                <Text variant="labelSmall" style={{ color: theme.colors.primary }}>
                  {t('ai.model.tested')}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={styles.stats}>
            <Stat value={bytes(model.sizeBytes)} label={t('ai.model.stat.storage')} testID="ai-model-size" />
            <Stat value={`≈ ${bytes(model.expectedPeakBytes)}`} label={t('ai.model.stat.memory')} />
          </View>
          <Text variant="bodyMedium" testID="ai-model-status">
            {tooHeavy && phone !== null
              ? t('ai.model.tooHeavy', { ram: phone.totalRamBytes === null ? '?' : bytes(phone.totalRamBytes), need: bytes(model.minRamBytes) })
              : t(`ai.model.status.${status}` as TranslationKey)}
          </Text>
          {paused !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="ai-model-paused">
              {t(`ai.model.paused.${paused}` as TranslationKey)}
            </Text>
          ) : null}
          {busy === 'checking' ? (
            <View style={styles.tight} testID="ai-model-checking" accessibilityLabel={t('ai.model.checking')}>
              <SkeletonBlock width="80%" height={12} />
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('ai.model.checking')}
              </Text>
            </View>
          ) : null}
        </MotionView>
      ) : (
        <Text variant="bodyMedium" testID="ai-model-status">
          {t('ai.model.status.none')}
        </Text>
      )}

      {problem !== null ? (
        <HelperText type="error" padding="none" testID="ai-model-error">
          {t(`ai.model.error.${problem}` as TranslationKey, { size: bytes(picked?.plan.needFreeBytes ?? model?.sizeBytes ?? 0) })}
        </HelperText>
      ) : null}

      {/* Group 3: actions. The empty state's one next step is the tonal Choose button. */}
      <View style={styles.actions}>
        <Button
          mode={model === null ? 'contained-tonal' : 'text'}
          icon="file-upload-outline"
          disabled={working}
          onPress={() => void choose()}
          testID="ai-model-choose"
        >
          {model === null ? t('ai.model.choose') : t('ai.model.replace')}
        </Button>
        {model !== null ? (
          <>
            <Button
              mode="text"
              disabled={working || !ai.helpersOn}
              onPress={() => {
                setProblem(null);
                void check(false);
              }}
              testID="ai-model-check-again"
            >
              {t('ai.model.checkAgain')}
            </Button>
            <Button mode="text" disabled={working} onPress={() => setRemoving(true)} testID="ai-model-remove">
              {t('ai.model.remove')}
            </Button>
          </>
        ) : null}
      </View>

      {/* Advanced: the file's shape and the last check, collapsed by default. */}
      {model !== null && !working ? (
        <View style={styles.tight}>
          <Button
            mode="text"
            compact
            icon={details ? 'chevron-up' : 'chevron-down'}
            contentStyle={styles.detailsToggle}
            style={styles.detailsButton}
            onPress={() => setDetails((value) => !value)}
            testID="ai-model-details"
            accessibilityState={{ expanded: details }}
          >
            {details ? t('ai.model.hideDetails') : t('ai.model.details')}
          </Button>
          {details ? (
            <MotionView entering={fade} exiting={fadeOut} style={styles.tight}>
              <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]} testID="ai-model-shape">
                {t('ai.model.shape', { params: paramsText(model.parameterCount, language, t), type: model.mainType, arch: model.architecture })}
              </Text>
              {phone !== null ? (
                <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]}>
                  {t('ai.model.stat.need', { need: bytes(model.minRamBytes), ram: phone.totalRamBytes === null ? '?' : bytes(phone.totalRamBytes) })}
                </Text>
              ) : null}
              {lastCheck !== null ? (
                <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]} testID="ai-model-check">
                  {t('ai.model.check', {
                    load: formatDecimal(lastCheck.loadMs / 1000, language),
                    speed: formatCount(Math.round(lastCheck.tokensPerSecond), language),
                    answer: formatCount(lastCheck.answerMs, language),
                  })}
                </Text>
              ) : null}
            </MotionView>
          ) : null}
        </View>
      ) : null}

      {leftover > 0 && model === null && !working ? (
        <View style={styles.row} testID="ai-model-leftover">
          <Text variant="bodySmall" style={[styles.flex, tabular, { color: theme.colors.onSurfaceVariant }]}>
            {t('ai.model.leftover', { size: bytes(leftover) })}
          </Text>
          <Button mode="text" compact onPress={() => void freeLeftover()} testID="ai-model-leftover-free">
            {t('ai.model.leftoverFree', { size: bytes(leftover) })}
          </Button>
        </View>
      ) : null}

      <Portal>
        <Dialog visible={picked !== null} onDismiss={() => setPicked(null)} testID="ai-model-confirm">
          <Dialog.Title>{t('ai.model.confirmTitle')}</Dialog.Title>
          {picked !== null && plan !== null ? (
            <Dialog.ScrollArea style={styles.scroll}>
              <View style={styles.dialogBody}>
                <Text variant="titleSmall" numberOfLines={2} testID="ai-model-confirm-name">
                  {t('ai.model.confirm.file', { name: displayName(picked.info, picked.picked.name) })}
                </Text>
                {/* The two figures the decision rests on, large; everything else smaller. */}
                <View style={styles.stats}>
                  <Stat value={bytes(picked.info.fileBytes)} label={t('ai.model.stat.storage')} testID="ai-model-confirm-size" />
                  <Stat value={`≈ ${bytes(plan.expectedPeakBytes)}`} label={`${t('ai.model.stat.memory')} · ${t('ai.model.stat.estimate')}`} testID="ai-model-confirm-memory" />
                </View>
                <View style={styles.tight}>
                  <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]}>
                    {t('ai.model.stat.need', { need: bytes(plan.minRamBytes), ram: phone?.totalRamBytes == null ? '?' : bytes(phone.totalRamBytes) })}
                  </Text>
                  <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]}>
                    {t('ai.model.stat.free', { after: bytes(Math.max(0, free - picked.info.fileBytes)) })}
                  </Text>
                </View>
                {planVerdict !== null && !planVerdict.ok ? (
                  <HelperText type="error" padding="none" testID="ai-model-confirm-blocked">
                    {t(`ai.model.confirm.blocked.${planVerdict.reason}` as TranslationKey, { size: bytes(plan.needFreeBytes) })}
                  </HelperText>
                ) : null}
                <View style={styles.tight}>
                  {model !== null ? <Text variant="bodyMedium">{t('ai.model.confirm.replaces', { name: model.name })}</Text> : null}
                  <Text variant="bodyMedium">{t('ai.model.confirm.on')}</Text>
                </View>
                <View style={styles.tight}>
                  <Button
                    mode="text"
                    compact
                    icon={confirmDetails ? 'chevron-up' : 'chevron-down'}
                    contentStyle={styles.detailsToggle}
                    style={styles.detailsButton}
                    onPress={() => setConfirmDetails((value) => !value)}
                    testID="ai-model-confirm-details"
                    accessibilityState={{ expanded: confirmDetails }}
                  >
                    {confirmDetails ? t('ai.model.hideDetails') : t('ai.model.details')}
                  </Button>
                  {confirmDetails ? (
                    <MotionView entering={fade} exiting={fadeOut} style={styles.tight}>
                      <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]}>
                        {t('ai.model.shape', { params: paramsText(picked.info.parameterCount, language, t), type: picked.info.mainType, arch: picked.info.architecture })}
                      </Text>
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {t('ai.model.confirm.battery')}
                      </Text>
                    </MotionView>
                  ) : null}
                  {/* A missing licence is a caution, so it stays out of the collapsed part. */}
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {picked.info.license !== null ? t('ai.model.confirm.licence', { licence: picked.info.license }) : t('ai.model.confirm.noLicence')}
                  </Text>
                </View>
              </View>
            </Dialog.ScrollArea>
          ) : null}
          <Dialog.Actions>
            <Button onPress={() => setPicked(null)} testID="ai-model-confirm-cancel">
              {t('common.cancel')}
            </Button>
            <Button mode="contained" disabled={planVerdict === null || !planVerdict.ok} onPress={() => void importPicked()} testID="ai-model-confirm-go">
              {t('ai.model.confirm.go')}
            </Button>
          </Dialog.Actions>
        </Dialog>
        <Dialog visible={removing} onDismiss={() => setRemoving(false)} testID="ai-model-remove-dialog">
          <Dialog.Title>{t('ai.model.removeTitle')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('ai.model.removeBody', { size: bytes(model?.sizeBytes ?? 0) })}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRemoving(false)}>{t('common.cancel')}</Button>
            <Button onPress={() => void remove()} testID="ai-model-remove-confirm">
              {t('ai.model.remove')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Surface>
  );
}

/** A key figure: the number large and tabular, its label small and muted below (visual hierarchy). */
function Stat({ value, label, testID }: { value: string; label: string; testID?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`} testID={testID}>
      <Text variant="headlineSmall" style={tabular}>
        {value}
      </Text>
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {label}
      </Text>
    </View>
  );
}

/** The phone profile lines of D-132, read only while that screen is open. */
export function PhoneLines() {
  const { t, language } = useTranslation();
  const [phone, setPhone] = useState<PhoneState | null>(null);
  useFocusEffect(
    useCallback(() => {
      const read = () => readPhoneState().then(setPhone, () => undefined);
      read();
      const timer = setInterval(read, 2000);
      return () => clearInterval(timer);
    }, []),
  );
  if (phone === null) return null;
  const percent = phone.batteryLevel === null ? null : formatCount(Math.round(phone.batteryLevel * 100), language);
  return (
    <>
      {phone.totalRamBytes !== null ? <Text variant="bodyMedium">{t('ai.phone.memory', { ram: formatBytes(phone.totalRamBytes, language) })}</Text> : null}
      {percent !== null ? <Text variant="bodyMedium">{t(phone.charging ? 'ai.phone.charging' : 'ai.phone.battery', { percent })}</Text> : null}
    </>
  );
}

/** Proximity: 4 inside a group, 16 between groups. */
const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 16, gap: 16, borderWidth: StyleSheet.hairlineWidth * 2 },
  group: { gap: 8 },
  tight: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  stats: { flexDirection: 'row', gap: 24 },
  stat: { gap: 2 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dialogBody: { gap: 16, paddingVertical: 12 },
  scroll: { maxHeight: 460, paddingHorizontal: 24 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginHorizontal: -12 },
  detailsButton: { alignSelf: 'flex-start', marginHorizontal: -12 },
  // Icon after the label, so the chevron sits where the eye ends the word.
  detailsToggle: { flexDirection: 'row-reverse' },
});
