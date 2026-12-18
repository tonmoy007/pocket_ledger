import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import type { WorkflowRun } from '@/db/repositories/workflow-run-repository';
import { useScanFlow } from '@/features/receipt/use-scan-flow';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useReceiptServices, useWorkflowRunner } from '@/services/use-services';
import { useStartupStore } from '@/stores/startup-store';

function photosOf(run: WorkflowRun): string[] {
  const photos = run.refs.photos;
  return Array.isArray(photos) ? photos.filter((item): item is string => typeof item === 'string') : [];
}

/** The first resumable run, or null. Home reads it to decide whether the slot is the resume card (UX-021). */
export function useResumeRun(version: number): { run: WorkflowRun | null; clear: () => void } {
  const runner = useWorkflowRunner();
  const startup = useStartupStore((state) => state.summary);
  const [run, setRun] = useState<WorkflowRun | null>(null);
  useEffect(() => {
    let cancelled = false;
    runner.resumable().then(
      (runs) => {
        if (!cancelled) setRun(runs[0] ?? null);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [runner, version, startup]);
  return { run, clear: () => setRun(null) };
}

/**
 * The resume card (D-135): a receipt scan the app stopped during (closed or killed before Save).
 * Continue reads the same photos again and opens the review; Discard ends the run and removes the
 * app's temporary copies. No entry was saved, so nothing in the ledger changes either way.
 */
export function HomeResumeCard({ run, onDone }: { run: WorkflowRun; onDone: () => void }) {
  const { t, language } = useTranslation();
  const runner = useWorkflowRunner();
  const flow = useScanFlow();
  const { images } = useReceiptServices();

  const photos = photosOf(run);
  return (
    <MotionView entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)} exiting={FadeOut.duration(160).reduceMotion(ReduceMotion.System)}>
      <Card mode="outlined" testID="home-resume-card">
        <Card.Content style={styles.content}>
          <View style={styles.row}>
            <Icon source="receipt-text-clock-outline" size={20} />
            <Text variant="titleSmall" style={styles.flex}>
              {t('resume.title')}
            </Text>
          </View>
          <Text variant="bodyMedium">{t('resume.body', { count: formatCount(photos.length, language) })}</Text>
        </Card.Content>
        <Card.Actions>
          <Button
            testID="home-resume-discard"
            onPress={() => {
              onDone();
              void runner.finish(run.id, 'discarded', 'user').then(() => images.discard(photos)).catch(() => undefined);
            }}>
            {t('resume.discard')}
          </Button>
          <Button
            mode="contained-tonal"
            testID="home-resume-continue"
            onPress={() => {
              onDone();
              void runner.finish(run.id, 'discarded', 'resumed').catch(() => undefined);
              // The journal keeps prepared copies: upright, in order. The new scan starts its own run.
              flow.start(photos, { reorder: false, from: 'tab' });
            }}>
            {t('resume.continue')}
          </Button>
        </Card.Actions>
      </Card>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  content: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
});
