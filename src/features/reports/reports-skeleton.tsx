import { StyleSheet, View } from 'react-native';

import { SkeletonBlock, SkeletonGroup } from '@/components/skeleton';
import { useTranslation } from '@/localization/i18n';

/** Reports while its first figures load (docs/ui-rules.md §7): the period, the summary, the Ask box and the chart, in their own shapes. */
export function ReportsSkeleton() {
  const { t } = useTranslation();
  return (
    <SkeletonGroup label={t('reports.title')} testID="reports-loading">
      <View style={styles.wrap}>
        <SkeletonBlock width="50%" height={24} radius={8} style={styles.title} />
        <SkeletonBlock height={240} radius={20} />
        <SkeletonBlock height={48} radius={24} />
        <SkeletonBlock height={280} radius={12} />
      </View>
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  title: { alignSelf: 'center', marginVertical: 12 },
});
