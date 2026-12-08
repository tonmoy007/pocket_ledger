import { FeaturePlaceholder } from '@/components/feature-placeholder';

export default function ScanTab() {
  return (
    <FeaturePlaceholder
      icon="line-scan"
      testID="scan-screen"
      titleKey="scan.title"
      bodyKey="scan.body"
      noteKey="scan.bengaliLimitation"
    />
  );
}
