import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Dialog, HelperText, Icon, Portal, Surface, Switch, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { appModelFiles, appModelSession } from '@/ai/llm/app-model';
import { readPhoneState } from '@/ai/llm/expo-phone-state';
import { governor, type PhoneState } from '@/ai/llm/governor';
import { runModelCheck } from '@/ai/llm/model-check';
import type { ImportResult, InspectResult } from '@/ai/llm/model-session';
import type { GgufProblem } from '@/ai/models/gguf';
import { checkPlan, displayName, testedModel } from '@/ai/models/imported-model';
import { MotionView } from '@/components/motion-view';
import { isModelOn, type AiSettings, type ModelSettings } from '@/domain/ai/ai-settings';
import { formatBytes, formatCount, formatDecimal } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { Language } from '@/domain/settings/settings';
import { useSettingsStore } from '@/stores/settings-store';
import { DURATION } from '@/theme/motion';

type Problem = GgufProblem | Exclude<ImportResult, { ok: true }>['reason'] | 'pick_failed' | 'load_failed' | 'no_answer' | 'too_slow' | 'check_incomplete';
type Picked = Extract<InspectResult, { kind: 'ok' }>;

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
export function ModelCard({ ai, save }: { ai: AiSettings; save: (next: AiSettings) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const session = appModelSession();
  const files = appModelFiles();
  const status = useSyncExternalStore(session.subscribe, session.status);
  const model = session.installed();
  const [phone, setPhone] = useState<PhoneState | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState<'reading' | 'checking' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [leftover, setLeftover] = useState(0);
  const on = isModelOn(ai) && model !== null && ai.model?.modelId === model.id;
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
  const saveModel = useCallback((next: ModelSettings | undefined) => {
    saveRef.current({ ...useSettingsStore.getState().ai, model: next });
  }, []);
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
    const last = current()?.modelId === model.id ? (current()?.check ?? null) : null;
    if (!value) {
      saveModel({ on: false, modelId: model.id, check: last });
      void session.unload();
      return;
    }
    if (last === null) {
      void check(true);
      return;
    }
    saveModel({ on: true, modelId: model.id, check: last });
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

  const free = files.freeBytes();
  const plan = picked?.plan ?? null;
  const planVerdict = plan === null ? null : checkPlan(plan, { totalRamBytes: phone?.totalRamBytes ?? null, freeBytes: free });

  return (
    <Surface style={[styles.card, { borderColor: theme.colors.outlineVariant }]} elevation={0} testID="ai-model">
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="titleMedium">{t('ai.model.title')}</Text>
          {model !== null ? (
            <MotionView entering={fade} exiting={fadeOut}>
              <Text variant="bodyMedium" style={tabular} testID="ai-model-name">
                {t('ai.model.name', { name: model.name, size: bytes(model.sizeBytes) })}
              </Text>
              <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]} testID="ai-model-shape">
                {t('ai.model.shape', { params: paramsText(model.parameterCount, language, t), type: model.mainType, arch: model.architecture })}
              </Text>
            </MotionView>
          ) : null}
        </View>
        <Switch
          value={on}
          // Turning it off is always allowed; turning it on needs the helpers on, a model and enough memory.
          disabled={working || (!on && (!ai.helpersOn || model === null || tooHeavy))}
          onValueChange={toggle}
          testID="ai-model-switch"
          accessibilityLabel={t('ai.model.switch')}
        />
      </View>
      {tested !== null ? (
        <View style={styles.row} testID="ai-model-tested">
          <Icon source="check-decagram-outline" size={16} color={theme.colors.primary} />
          <Text variant="labelMedium" style={{ color: theme.colors.primary }}>
            {t('ai.model.tested')}
          </Text>
        </View>
      ) : null}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('ai.model.body')}
      </Text>
      <Text variant="bodyMedium" testID="ai-model-status">
        {tooHeavy && phone !== null && model !== null
          ? t('ai.model.tooHeavy', { ram: phone.totalRamBytes === null ? '?' : bytes(phone.totalRamBytes), need: bytes(model.minRamBytes) })
          : t(`ai.model.status.${status}` as TranslationKey)}
      </Text>
      {paused !== null ? (
        <Text variant="bodySmall" testID="ai-model-paused">
          {t(`ai.model.paused.${paused}` as TranslationKey)}
        </Text>
      ) : null}
      {working ? (
        <MotionView entering={fade} exiting={fadeOut} style={styles.row} testID="ai-model-working">
          <ActivityIndicator size="small" />
          <Text variant="bodySmall">
            {status === 'importing' ? t('ai.model.status.importing') : busy === 'reading' ? t('ai.model.reading') : t('ai.model.checking')}
          </Text>
        </MotionView>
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
      {problem !== null ? (
        <HelperText type="error" testID="ai-model-error">
          {t(`ai.model.error.${problem}` as TranslationKey, { size: bytes(picked?.plan.needFreeBytes ?? model?.sizeBytes ?? 0) })}
        </HelperText>
      ) : null}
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
              <View style={styles.gap}>
                <Text variant="titleSmall" testID="ai-model-confirm-name">
                  {t('ai.model.confirm.file', { name: displayName(picked.info, picked.picked.name) })}
                </Text>
                <Text variant="bodySmall" style={[tabular, { color: theme.colors.onSurfaceVariant }]}>
                  {t('ai.model.shape', { params: paramsText(picked.info.parameterCount, language, t), type: picked.info.mainType, arch: picked.info.architecture })}
                </Text>
                <Text variant="bodyMedium" style={tabular} testID="ai-model-confirm-size">
                  {t('ai.model.confirm.size', { size: bytes(picked.info.fileBytes), before: bytes(free), after: bytes(Math.max(0, free - picked.info.fileBytes)) })}
                </Text>
                <Text variant="bodyMedium" style={tabular} testID="ai-model-confirm-memory">
                  {t('ai.model.confirm.memory', {
                    peak: bytes(plan.expectedPeakBytes),
                    ram: phone?.totalRamBytes == null ? '?' : bytes(phone.totalRamBytes),
                    need: bytes(plan.minRamBytes),
                  })}
                </Text>
                {model !== null ? <Text variant="bodyMedium">{t('ai.model.confirm.replaces', { name: model.name })}</Text> : null}
                <Text variant="bodyMedium">{t('ai.model.confirm.on')}</Text>
                <Text variant="bodyMedium">{t('ai.model.confirm.battery')}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {picked.info.license !== null ? t('ai.model.confirm.licence', { licence: picked.info.license }) : t('ai.model.confirm.noLicence')}
                </Text>
                {planVerdict !== null && !planVerdict.ok ? (
                  <HelperText type="error" testID="ai-model-confirm-blocked">
                    {t(`ai.model.confirm.blocked.${planVerdict.reason}` as TranslationKey, { size: bytes(plan.needFreeBytes) })}
                  </HelperText>
                ) : null}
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

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 16, gap: 8, borderWidth: StyleSheet.hairlineWidth * 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  gap: { gap: 8, paddingVertical: 8 },
  scroll: { maxHeight: 420, paddingHorizontal: 24 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
});
