import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Dialog, HelperText, Portal, Surface, Switch, Text, useTheme } from 'react-native-paper';

import { appModelSession } from '@/ai/llm/app-model';
import { readPhoneState } from '@/ai/llm/expo-phone-state';
import { governor, type PhoneState } from '@/ai/llm/governor';
import { runModelCheck } from '@/ai/llm/model-check';
import type { CopyResult } from '@/ai/llm/model-session';
import { Paths } from 'expo-file-system';
import { SkeletonBlock, SkeletonGroup } from '@/components/skeleton';
import { isModelOn, type AiSettings, type ModelSettings } from '@/domain/ai/ai-settings';
import { formatBytes, formatCount, formatDecimal } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useSettingsStore } from '@/stores/settings-store';

type Problem = Exclude<CopyResult, { ok: true }>['reason'] | 'load_failed' | 'no_answer' | 'too_slow' | 'check_incomplete';

/**
 * The on-device model card of Settings › AI on this phone (D-166, D-167; docs/models.md install
 * flow): device check, a comparison and confirmation before anything is copied, the one-time
 * copy, the 10-second check, and Remove. Off by default; with it off every helper runs on rules.
 */
export function ModelCard({ ai, save }: { ai: AiSettings; save: (next: AiSettings) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const session = appModelSession();
  const status = useSyncExternalStore(session.subscribe, session.status);
  const [phone, setPhone] = useState<PhoneState | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const model = session.model;
  const on = isModelOn(ai);
  const bytes = (value: number) => formatBytes(value, language);

  useFocusEffect(
    useCallback(() => {
      readPhoneState().then(setPhone, () => setPhone(null));
    }, []),
  );

  const verdict = phone === null ? null : governor(phone, { batteryCutoff: ai.batteryCutoff, minRamBytes: model.minRamBytes });
  const tooHeavy = verdict !== null && !verdict.allowed && (verdict.reason === 'too_little_ram' || verdict.reason === 'ram_unknown');

  // Writes only the model part, onto the settings as they are now: a check takes seconds and the
  // user may change other switches meanwhile.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  const saveModel = useCallback((next: ModelSettings) => {
    saveRef.current({ ...useSettingsStore.getState().ai, model: next });
  }, []);
  const current = () => useSettingsStore.getState().ai.model;

  /** Runs the 10-second check. `turnOn`: the first set-up, which turns the model on when it passes. */
  const check = async (turnOn: boolean) => {
    const before = current();
    const wasOn = before?.on === true && before.modelId === model.id && before.check !== null;
    const lastGood = before?.modelId === model.id ? before.check : null;
    setWorking(true);
    const result = await runModelCheck(session, () => new Date());
    setWorking(false);
    if (result.ok) {
      saveModel({ on: turnOn || current()?.on === true, modelId: model.id, check: result.check });
      return;
    }
    if (wasOn && !turnOn && result.reason === 'no_answer') {
      // An answer cut short (the app went to the background, or one slow run) does not undo a model
      // that already passed: it stays as it was, and the user can check again. A load that fails
      // or is too slow turns it off like a first set-up.
      setProblem('check_incomplete');
      return;
    }
    setProblem(result.reason);
    saveModel({ on: false, modelId: model.id, check: lastGood });
    await session.unload();
  };

  const setUp = async () => {
    setConfirm(false);
    setProblem(null);
    setWorking(true);
    const copied = await session.copyIn();
    setWorking(false);
    if (!copied.ok) {
      setProblem(copied.reason);
      return;
    }
    await check(true);
  };

  const toggle = (value: boolean) => {
    setProblem(null);
    const last = current()?.modelId === model.id ? (current()?.check ?? null) : null;
    if (!value) {
      saveModel({ on: false, modelId: model.id, check: last });
      void session.unload();
      return;
    }
    if (status === 'not_copied') {
      setConfirm(true);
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
    saveModel({ on: false, modelId: model.id, check: null });
    await session.remove().catch(() => setProblem('copy_failed'));
  };

  useEffect(() => {
    // A copy that vanished (storage cleared) turns the switch off rather than pretending.
    if (on && status === 'not_copied') saveModel({ on: false, modelId: model.id, check: null });
  }, [model.id, on, saveModel, status]);

  const free = Paths.availableDiskSpace;
  const lastCheck = ai.model?.modelId === model.id ? ai.model.check : null;
  const paused = on && verdict !== null && !verdict.allowed && (verdict.reason === 'battery_low' || verdict.reason === 'battery_saver') ? verdict.reason : null;

  return (
    <Surface style={styles.card} elevation={1} testID="ai-model">
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="titleMedium">{t('ai.model.title')}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="ai-model-name">
            {t('ai.model.name', { name: model.name, size: bytes(model.sizeBytes) })}
          </Text>
        </View>
        <Switch
          value={on}
          // Turning it off is always allowed; turning it on needs the helpers on, the file and enough memory.
          disabled={working || (!on && (!ai.helpersOn || status === 'not_in_build' || status === 'copying' || tooHeavy))}
          onValueChange={toggle}
          testID="ai-model-switch"
          accessibilityLabel={t('ai.model.switch')}
        />
      </View>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('ai.model.body')}
      </Text>
      <Text variant="bodyMedium" testID="ai-model-status">
        {tooHeavy && phone !== null
          ? t('ai.model.tooHeavy', { ram: phone.totalRamBytes === null ? '?' : bytes(phone.totalRamBytes), need: bytes(model.minRamBytes) })
          : t(`ai.model.status.${status}` as TranslationKey)}
      </Text>
      {paused !== null ? (
        <Text variant="bodySmall" testID="ai-model-paused">
          {t(`ai.model.paused.${paused}` as TranslationKey)}
        </Text>
      ) : null}
      {working ? (
        <View style={styles.row} testID="ai-model-working">
          <SkeletonGroup label={status === 'copying' ? t('ai.model.status.copying') : t('ai.model.checking')}>
            <SkeletonBlock width={28} height={8} radius={4} />
          </SkeletonGroup>
          <Text variant="bodySmall">{status === 'copying' ? t('ai.model.status.copying') : t('ai.model.checking')}</Text>
        </View>
      ) : null}
      {lastCheck !== null ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="ai-model-check">
          {t('ai.model.check', {
            load: formatDecimal(lastCheck.loadMs / 1000, language),
            speed: formatCount(Math.round(lastCheck.tokensPerSecond), language),
            answer: formatCount(lastCheck.answerMs, language),
          })}
        </Text>
      ) : null}
      {problem !== null ? (
        <HelperText type="error" testID="ai-model-error">
          {t(`ai.model.error.${problem}` as TranslationKey, { size: bytes(model.minFreeBytes) })}
        </HelperText>
      ) : null}
      {status !== 'not_in_build' && status !== 'not_copied' && status !== 'copying' ? (
        <View style={styles.actions}>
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
        </View>
      ) : null}

      <Portal>
        <Dialog visible={confirm} onDismiss={() => setConfirm(false)} testID="ai-model-confirm">
          <Dialog.Title>{t('ai.model.confirmTitle')}</Dialog.Title>
          <Dialog.Content style={styles.gap}>
            <Text variant="bodyMedium">
              {t('ai.model.confirm.size', { size: bytes(model.sizeBytes), before: bytes(free), after: bytes(Math.max(0, free - model.sizeBytes)) })}
            </Text>
            <Text variant="bodyMedium">
              {t('ai.model.confirm.ram', { ram: phone?.totalRamBytes == null ? '?' : bytes(phone.totalRamBytes), need: bytes(model.minRamBytes) })}
            </Text>
            <Text variant="bodyMedium">{t('ai.model.confirm.on')}</Text>
            <Text variant="bodyMedium">{t('ai.model.confirm.battery')}</Text>
            <Text variant="bodySmall">{t('ai.model.confirm.licence', { licence: model.license })}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirm(false)} testID="ai-model-confirm-cancel">
              {t('common.cancel')}
            </Button>
            <Button mode="contained" onPress={() => void setUp()} testID="ai-model-confirm-go">
              {t('ai.model.confirm.go')}
            </Button>
          </Dialog.Actions>
        </Dialog>
        <Dialog visible={removing} onDismiss={() => setRemoving(false)} testID="ai-model-remove-dialog">
          <Dialog.Title>{t('ai.model.removeTitle')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('ai.model.removeBody', { size: bytes(model.sizeBytes) })}</Text>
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
  card: { borderRadius: 16, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  gap: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap' },
});
