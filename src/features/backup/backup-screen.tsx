import { useRouter } from 'expo-router';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Button, Dialog, HelperText, Icon, Portal, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import type { LedgerSummary } from '@/db/backup';
import type { BackupErrorCode } from '@/db/errors';
import { checkNewPassphrase } from '@/domain/backup/passphrase';
import { isValidLocalDate, toLocalDate } from '@/domain/date/local-date';
import { Reveal } from '@/features/dashboard/motion';
import { currencyNameKey } from '@/features/currency/currency-labels';
import { categoryLabel } from '@/features/receipt/category-label';
import { confirm as hapticConfirm, warn as hapticWarn } from '@/features/receipt/feedback';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { BackupService, BackupTarget } from '@/services/backup-service';
import type { CleanupCounts } from '@/db/repositories/cleanup-repository';
import { useBackupService, useCleanupService } from '@/services/use-services';

import { backupErrorCode, backupErrorKey } from './backup-errors';
import { csvLabels } from './csv-labels';
import { INITIAL_RESTORE, pickedFileOf, restoreReducer, type RestoreState } from './restore-flow';

type T = ReturnType<typeof useTranslation>['t'];
type Lang = ReturnType<typeof useTranslation>['language'];

const LAYOUT = LinearTransition.duration(220).reduceMotion(ReduceMotion.System);
const APPEAR = FadeIn.duration(220).reduceMotion(ReduceMotion.System);
const LEAVE = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

/**
 * Backup, restore and CSV export (SRS §16.4). Three cards on one screen, each a short path:
 * type a passphrase twice and save or share; pick a file, check it, compare, confirm; export after a warning.
 * Every failure says plainly whether the ledger changed (it never does on failure).
 */
export function BackupScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const service = useBackupService();
  const scroll = useRef<ScrollViewInstance>(null);
  const [highlightBackup, setHighlightBackup] = useState(false);

  useEffect(() => {
    void service.sweep();
  }, [service]);

  const askBackupFirst = useCallback(() => {
    setHighlightBackup(true);
    scroll.current?.scrollTo({ y: 0, animated: true });
  }, []);

  return (
    <ScrollView
      ref={scroll}
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      testID="backup-screen">
      <Reveal index={0}>
        <View style={[styles.hero, { backgroundColor: theme.colors.primaryContainer }]}>
          <Icon source="shield-lock-outline" size={28} color={theme.colors.onPrimaryContainer} />
          <Text variant="bodyMedium" style={[styles.flex, { color: theme.colors.onPrimaryContainer }]}>
            {t('backup.why')}
          </Text>
        </View>
      </Reveal>
      <Reveal index={1}>
        <BackupCard service={service} highlight={highlightBackup} />
      </Reveal>
      <Reveal index={2}>
        <RestoreCard service={service} onBackupFirst={askBackupFirst} />
      </Reveal>
      <Reveal index={3}>
        <CsvCard service={service} />
      </Reveal>
      <Reveal index={4}>
        <CleanupCard />
      </Reveal>
    </ScrollView>
  );
}

function Card({ icon, title, body, highlight = false, testID, children }: {
  icon: string;
  title: string;
  body: string;
  highlight?: boolean;
  testID: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Surface
      mode="flat"
      elevation={0}
      style={[
        styles.card,
        { borderColor: highlight ? theme.colors.primary : theme.colors.outlineVariant, borderWidth: highlight ? 2 : 1 },
      ]}
      testID={testID}>
      <MotionView layout={LAYOUT} style={styles.cardBody}>
        <View style={styles.row}>
          <Icon source={icon} size={22} color={theme.colors.primary} />
          <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
            {title}
          </Text>
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {body}
        </Text>
        {children}
      </MotionView>
    </Surface>
  );
}

/** The purge policy (M4b), shown to the user: nothing is removed until they confirm. */
function CleanupCard() {
  const { t, language } = useTranslation();
  const cleanup = useCleanupService();
  const [counts, setCounts] = useState<CleanupCounts | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<{ kind: 'idle' } | { kind: 'working' } | { kind: 'done'; counts: CleanupCounts } | { kind: 'failed' }>({ kind: 'idle' });

  useEffect(() => {
    cleanup.preview().then(setCounts, () => setCounts(null));
  }, [cleanup, status]);

  const empty = counts === null || counts.entries + counts.links + counts.history === 0;
  const run = () => {
    setConfirming(false);
    setStatus({ kind: 'working' });
    cleanup.cleanUp().then(
      // The button plays the haptic for the result (D-188).
      (removed) => setStatus({ kind: 'done', counts: removed }),
      () => setStatus({ kind: 'failed' }),
    );
  };
  const n = (value: number) => formatCount(value, language);
  return (
    <Card icon="delete-clock-outline" title={t('cleanup.title')} body={t('cleanup.body')} testID="cleanup-card">
      <Text variant="bodyMedium" testID="cleanup-counts">
        {empty ? t('cleanup.nothing') : t('cleanup.counts', { entries: n(counts.entries), links: n(counts.links), history: n(counts.history) })}
      </Text>
      <ActionButton
        kind="job"
        mode="outlined"
        icon="broom"
        label={t('cleanup.action')}
        busyLabel={t('action.working')}
        failedLabel={t('common.retry')}
        status={status.kind === 'working' ? 'busy' : status.kind === 'failed' ? 'failed' : status.kind === 'done' ? 'done' : 'idle'}
        disabled={empty}
        doneLabel={t('action.removed')}
        testID="cleanup-start"
        onPress={() => setConfirming(true)}
      />
      {status.kind === 'done' ? (
        <Notice tone="ok" text={t('cleanup.done', { entries: n(status.counts.entries), history: n(status.counts.history) })} testID="cleanup-done" />
      ) : null}
      {status.kind === 'failed' ? <Notice tone="error" text={t('cleanup.error')} testID="cleanup-error" /> : null}
      <Portal>
        <Dialog visible={confirming} onDismiss={() => setConfirming(false)} testID="cleanup-confirm">
          <Dialog.Title>{t('cleanup.confirm.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('cleanup.confirm.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirming(false)}>{t('common.cancel')}</Button>
            <Button onPress={run} testID="cleanup-confirm-yes">
              {t('cleanup.action')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Card>
  );
}

function Notice({ tone, text, testID }: { tone: 'ok' | 'error' | 'warn'; text: string; testID?: string }) {
  const theme = useTheme();
  const colors = {
    ok: { bg: theme.colors.secondaryContainer, fg: theme.colors.onSecondaryContainer, icon: 'check-circle-outline' },
    error: { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer, icon: 'alert-circle-outline' },
    warn: { bg: theme.colors.tertiaryContainer, fg: theme.colors.onTertiaryContainer, icon: 'information-outline' },
  }[tone];
  return (
    <MotionView
      entering={APPEAR}
      exiting={LEAVE}
      style={[styles.notice, { backgroundColor: colors.bg }]}
      accessibilityLiveRegion="polite"
      testID={testID}>
      <Icon source={colors.icon} size={18} color={colors.fg} />
      <Text variant="bodyMedium" style={[styles.flex, { color: colors.fg }]}>
        {text}
      </Text>
    </MotionView>
  );
}

function PassphraseInput({ label, value, onChange, testID, error }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testID: string;
  error?: boolean;
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <TextInput
      mode="outlined"
      label={label}
      value={value}
      onChangeText={onChange}
      secureTextEntry={!visible}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      textContentType="none"
      importantForAutofill="no"
      error={error}
      testID={testID}
      right={
        <TextInput.Icon
          icon={visible ? 'eye-off' : 'eye'}
          accessibilityLabel={t(visible ? 'backup.passphrase.hide' : 'backup.passphrase.show')}
          onPress={() => setVisible((current) => !current)}
        />
      }
    />
  );
}

type BackupStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'working'; readonly target: BackupTarget }
  | { readonly kind: 'done'; readonly target: BackupTarget; readonly count: number; readonly fileName: string | null }
  | { readonly kind: 'failed'; readonly target: BackupTarget; readonly code: BackupErrorCode | 'generic' };

function BackupCard({ service, highlight }: { service: BackupService; highlight: boolean }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [touched, setTouched] = useState(false);
  const [status, setStatus] = useState<BackupStatus>({ kind: 'idle' });

  const problem = touched ? checkNewPassphrase(passphrase, confirmation) : null;

  // Each button shows only its own result; both wait while either works.
  const statusOf = (target: BackupTarget) =>
    status.kind === 'idle' || status.target !== target ? 'idle' : status.kind === 'working' ? 'busy' : status.kind;
  const working = status.kind === 'working';

  const create = async (target: BackupTarget) => {
    if (working) return;
    setTouched(true);
    if (checkNewPassphrase(passphrase, confirmation) !== null) return;
    setStatus({ kind: 'working', target });
    try {
      const result = await service.createBackup(passphrase, confirmation, target);
      // Cancelled: the passphrase stays, so the user can try again or share instead.
      if (result.status === 'invalid_passphrase' || result.status === 'cancelled') {
        setStatus({ kind: 'idle' });
        return;
      }
      // The passphrase is never kept: clear it as soon as the file exists.
      setPassphrase('');
      setConfirmation('');
      setTouched(false);
      // The button plays the haptic for the result (D-188).
      setStatus({
        kind: 'done',
        target,
        count: result.summary.transactionCount,
        fileName: result.status === 'saved' ? result.fileName : null,
      });
    } catch (error) {
      setStatus({ kind: 'failed', target, code: backupErrorCode(error) });
    }
  };

  return (
    <Card
      icon="cloud-lock-outline"
      title={t('backup.create.title')}
      body={t('backup.create.body')}
      highlight={highlight}
      testID="backup-create-card">
      <PassphraseInput
        label={t('backup.passphrase')}
        value={passphrase}
        onChange={setPassphrase}
        error={problem === 'TOO_SHORT'}
        testID="backup-passphrase"
      />
      <PassphraseInput
        label={t('backup.passphrase.confirm')}
        value={confirmation}
        onChange={setConfirmation}
        error={problem === 'MISMATCH'}
        testID="backup-passphrase-confirm"
      />
      <HelperText type={problem === null ? 'info' : 'error'} visible testID="backup-passphrase-help">
        {problem === 'TOO_SHORT'
          ? t('backup.passphrase.tooShort')
          : problem === 'MISMATCH'
            ? t('backup.passphrase.mismatch')
            : t('backup.passphrase.hint')}
      </HelperText>
      <View style={[styles.inlineWarning, { borderColor: theme.colors.outlineVariant }]}>
        <Icon source="key-alert-outline" size={18} color={theme.colors.onSurfaceVariant} />
        <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
          {t('backup.passphrase.warning')}
        </Text>
      </View>
      {service.canSaveToPhone ? (
        <ActionButton
          kind="job"
          mode="contained"
          icon="content-save-outline"
          label={t('backup.save.action')}
          busyLabel={t('backup.create.working')}
          failedLabel={t('action.saveFailed')}
          status={statusOf('phone')}
          disabled={working && status.target !== 'phone'}
          doneLabel={t('action.saved')}
          testID="backup-save"
          onPress={() => void create('phone')}
        />
      ) : null}
      <ActionButton
        kind="job"
        mode={service.canSaveToPhone ? 'outlined' : 'contained'}
        icon={service.canSaveToPhone ? 'share-variant-outline' : 'lock'}
        label={t(service.canSaveToPhone ? 'backup.share.action' : 'backup.create.action')}
        busyLabel={t('backup.create.working')}
        failedLabel={t('action.backupFailed')}
        status={statusOf('share')}
        disabled={working && status.target !== 'share'}
        doneLabel={t('action.backupDone')}
        testID="backup-create"
        onPress={() => void create('share')}
      />
      {status.kind === 'done' ? (
        <Notice
          tone="ok"
          text={
            status.fileName === null
              ? t('backup.create.done', { count: formatCount(status.count, language) })
              : t('backup.save.done', { name: status.fileName, count: formatCount(status.count, language) })
          }
          testID="backup-create-done"
        />
      ) : null}
      {status.kind === 'failed' ? (
        <Notice tone="error" text={t(backupErrorKey(status.code))} testID="backup-create-error" />
      ) : null}
    </Card>
  );
}

function rangeText(summary: Pick<LedgerSummary, 'firstDate' | 'lastDate'>, t: T, language: Lang): string | null {
  const { firstDate, lastDate } = summary;
  if (firstDate === null || lastDate === null || !isValidLocalDate(firstDate) || !isValidLocalDate(lastDate)) return null;
  return t('backup.restore.range', { from: formatDate(firstDate, language), to: formatDate(lastDate, language) });
}

function SummaryColumn({ title, summary, writtenAt, testID }: {
  title: string;
  summary: LedgerSummary;
  writtenAt?: string;
  testID: string;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const range = rangeText(summary, t, language);
  const written = writtenAt === undefined ? null : new Date(writtenAt);
  return (
    <View style={[styles.column, { backgroundColor: theme.colors.surfaceVariant }]} testID={testID}>
      <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {title}
      </Text>
      <Text variant="titleLarge">
        {summary.transactionCount === 0
          ? t('backup.restore.empty')
          : t('backup.restore.entries', { count: formatCount(summary.transactionCount, language) })}
      </Text>
      {range !== null ? <Text variant="bodySmall">{range}</Text> : null}
      {summary.receiptCount > 0 ? (
        <Text variant="bodySmall">{t('backup.restore.receipts', { count: formatCount(summary.receiptCount, language) })}</Text>
      ) : null}
      {written !== null && !Number.isNaN(written.getTime()) ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('backup.restore.written', { date: formatDate(toLocalDate(written), language) })}
        </Text>
      ) : null}
    </View>
  );
}

function RestoreCard({ service, onBackupFirst }: { service: BackupService; onBackupFirst: () => void }) {
  const { t, language, moneyFormat } = useTranslation();
  const router = useRouter();
  const [state, dispatch] = useReducer(restoreReducer, INITIAL_RESTORE);
  const [passphrase, setPassphrase] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const latest = useRef<RestoreState>(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  // The private copy of a picked file is deleted when the user leaves without restoring.
  useEffect(
    () => () => {
      const file = pickedFileOf(latest.current);
      if (file !== null && latest.current.step !== 'restoring') void service.discard(file);
    },
    [service],
  );

  const pick = async () => {
    setPicking(true);
    try {
      const previous = pickedFileOf(state);
      const file = await service.pickBackupFile();
      if (file === null) return;
      if (previous !== null && previous.path !== file.path) await service.discard(previous);
      setPassphrase('');
      dispatch({ type: 'picked', file });
    } catch (error) {
      dispatch({ type: 'pick_failed', error: backupErrorCode(error) });
    } finally {
      setPicking(false);
    }
  };

  const check = async () => {
    if (state.step !== 'picked') return;
    dispatch({ type: 'check' });
    try {
      dispatch({ type: 'checked', result: await service.inspect(state.file, passphrase) });
    } catch (error) {
      dispatch({ type: 'check_failed', error: backupErrorCode(error) });
      hapticWarn();
    }
  };

  const restore = async () => {
    if (state.step !== 'ready') return;
    setConfirmOpen(false);
    dispatch({ type: 'confirm' });
    try {
      const backup = await service.restore(state.file, passphrase);
      setPassphrase('');
      dispatch({ type: 'restored', backup });
      hapticConfirm();
    } catch (error) {
      setPassphrase('');
      dispatch({ type: 'restore_failed', error: backupErrorCode(error) });
      hapticWarn();
    }
  };

  const reset = async () => {
    const file = pickedFileOf(state);
    if (file !== null) await service.discard(file);
    setPassphrase('');
    dispatch({ type: 'reset' });
  };

  return (
    <Card icon="backup-restore" title={t('backup.restore.title')} body={t('backup.restore.body')} testID="backup-restore-card">
      {state.step === 'idle' || state.step === 'failed' || state.step === 'done' ? (
        <MotionView entering={APPEAR} style={styles.stack}>
          {state.step === 'done' ? (
            <Notice
              tone="ok"
              text={t('backup.restore.done', { count: formatCount(state.backup.transactionCount, language) })}
              testID="backup-restore-done"
            />
          ) : null}
          {state.step === 'failed' ? (
            <Notice tone="error" text={t(backupErrorKey(state.error))} testID="backup-restore-error" />
          ) : null}
          {state.step === 'done' ? (
            <Button mode="contained" icon="home" testID="backup-restore-home" onPress={() => router.dismissTo('/')}>
              {t('tabs.home')}
            </Button>
          ) : (
            <ActionButton
              kind="job"
              mode="contained-tonal"
              icon="file-search-outline"
              label={t('backup.restore.choose')}
              busyLabel={t('action.reading')}
              status={picking ? 'busy' : 'idle'}
              testID="backup-restore-choose"
              onPress={() => void pick()}
            />
          )}
        </MotionView>
      ) : null}

      {state.step === 'picked' || state.step === 'checking' ? (
        <MotionView entering={APPEAR} style={styles.stack}>
          <Text variant="bodyMedium" numberOfLines={1} ellipsizeMode="middle" testID="backup-restore-file">
            {t('backup.restore.chosen', { name: state.file.name })}
          </Text>
          <PassphraseInput
            label={t('backup.restore.passphrase')}
            value={passphrase}
            onChange={setPassphrase}
            error={state.step === 'picked' && state.error !== null}
            testID="backup-restore-passphrase"
          />
          {state.step === 'picked' && state.error !== null ? (
            <Notice tone="error" text={t(backupErrorKey(state.error))} testID="backup-restore-check-error" />
          ) : null}
          <View style={styles.actions}>
            <Button
              mode="text"
              disabled={state.step === 'checking'}
              testID="backup-restore-other"
              onPress={() => void pick()}>
              {t('backup.restore.other')}
            </Button>
            <ActionButton
              kind="job"
              mode="contained"
              icon="lock-open-outline"
              label={t('backup.restore.check')}
              busyLabel={t('backup.restore.checking')}
              status={state.step === 'checking' ? 'busy' : 'idle'}
              disabled={passphrase.length === 0}
              testID="backup-restore-check"
              onPress={() => void check()}
            />
          </View>
        </MotionView>
      ) : null}

      {state.step === 'ready' || state.step === 'restoring' ? (
        <MotionView entering={APPEAR} style={styles.stack}>
          <View style={styles.compare}>
            <SummaryColumn
              title={t('backup.restore.incoming')}
              summary={state.backup}
              writtenAt={state.backup.writtenAt}
              testID="backup-restore-incoming"
            />
            <SummaryColumn title={t('backup.restore.current')} summary={state.current} testID="backup-restore-current" />
          </View>
          {state.backup.currency !== moneyFormat.currency ? (
            <Notice
              tone="warn"
              text={t('backup.restore.otherCurrency', { incoming: t(currencyNameKey(state.backup.currency)), current: t(currencyNameKey(moneyFormat.currency)) })}
              testID="backup-restore-other-currency"
            />
          ) : null}
          {state.current.transactionCount > 0 ? (
            <View style={styles.stack}>
              <Notice tone="warn" text={t('backup.restore.backupFirst.body')} />
              <Button mode="outlined" icon="cloud-lock-outline" testID="backup-restore-backup-first" onPress={onBackupFirst}>
                {t('backup.restore.backupFirst')}
              </Button>
            </View>
          ) : null}
          <View style={styles.actions}>
            <Button mode="text" disabled={state.step === 'restoring'} testID="backup-restore-cancel" onPress={() => void reset()}>
              {t('common.cancel')}
            </Button>
            <ActionButton
              kind="confirm"
              mode="contained"
              icon="backup-restore"
              label={t('backup.restore.confirm')}
              busyLabel={t('backup.restore.working')}
              status={state.step === 'restoring' ? 'busy' : 'idle'}
              testID="backup-restore-confirm"
              onPress={() => setConfirmOpen(true)}
            />
          </View>
        </MotionView>
      ) : null}

      <Portal>
        <Dialog visible={confirmOpen && state.step === 'ready'} onDismiss={() => setConfirmOpen(false)} testID="backup-restore-dialog">
          <Dialog.Icon icon="alert-outline" />
          <Dialog.Title>{t('backup.restore.confirm.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {state.step === 'ready'
                ? t('backup.restore.confirm.body', {
                    current: formatCount(state.current.transactionCount, language),
                    incoming: formatCount(state.backup.transactionCount, language),
                  })
                : ''}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmOpen(false)} testID="backup-restore-dialog-cancel">
              {t('common.cancel')}
            </Button>
            <Button onPress={() => void restore()} testID="backup-restore-dialog-confirm">
              {t('backup.restore.confirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Card>
  );
}

function CsvCard({ service }: { service: BackupService }) {
  const { t, language } = useTranslation();
  const [warningOpen, setWarningOpen] = useState(false);
  const [status, setStatus] = useState<
    { kind: 'idle' } | { kind: 'working' } | { kind: 'done'; count: number } | { kind: 'failed' }
  >({ kind: 'idle' });

  const exportCsv = async () => {
    setWarningOpen(false);
    setStatus({ kind: 'working' });
    try {
      const count = await service.exportCsv(csvLabels(t), (category) =>
        categoryLabel(category, t, t('backup.csv.noCategory')),
      );
      // The button plays the haptic for the result (D-188).
      setStatus({ kind: 'done', count });
    } catch {
      setStatus({ kind: 'failed' });
    }
  };

  return (
    <Card icon="file-delimited-outline" title={t('backup.csv.title')} body={t('backup.csv.body')} testID="backup-csv-card">
      <ActionButton
        kind="job"
        mode="contained-tonal"
        icon="export-variant"
        label={t('backup.csv.action')}
        busyLabel={t('backup.csv.working')}
        failedLabel={t('action.exportFailed')}
        status={status.kind === 'working' ? 'busy' : status.kind === 'failed' ? 'failed' : status.kind === 'done' ? 'done' : 'idle'}
        doneLabel={t('action.exported')}
        testID="backup-csv-export"
        onPress={() => setWarningOpen(true)}
      />
      {status.kind === 'done' ? (
        <Notice tone="ok" text={t('backup.csv.done', { count: formatCount(status.count, language) })} testID="backup-csv-done" />
      ) : null}
      {status.kind === 'failed' ? <Notice tone="error" text={t('backup.csv.failed')} testID="backup-csv-error" /> : null}
      <Portal>
        <Dialog visible={warningOpen} onDismiss={() => setWarningOpen(false)} testID="backup-csv-dialog">
          <Dialog.Icon icon="lock-open-alert-outline" />
          <Dialog.Title>{t('backup.csv.warning.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('backup.csv.warning.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setWarningOpen(false)} testID="backup-csv-dialog-cancel">
              {t('common.cancel')}
            </Button>
            <Button onPress={() => void exportCsv()} testID="backup-csv-dialog-confirm">
              {t('backup.csv.warning.confirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20 },
  card: { borderRadius: 20 },
  cardBody: { padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  stack: { gap: 12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12 },
  inlineWarning: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, borderWidth: 1 },
  compare: { flexDirection: 'row', gap: 8 },
  column: { flex: 1, gap: 4, padding: 12, borderRadius: 14 },
});
