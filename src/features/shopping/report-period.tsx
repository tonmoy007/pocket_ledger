import { SegmentedButtons } from 'react-native-paper';

import { ITEM_REPORT_PERIODS, type ItemReportPeriod } from '@/domain/shopping/item-report';
import { useTranslation } from '@/localization/i18n';

export function ReportPeriodButtons({ value, onChange }: { value: ItemReportPeriod; onChange: (period: ItemReportPeriod) => void }) {
  const { t } = useTranslation();
  return (
    <SegmentedButtons
      value={value}
      onValueChange={(next) => {
        const period = ITEM_REPORT_PERIODS.find((option) => option === next);
        if (period !== undefined) onChange(period);
      }}
      buttons={ITEM_REPORT_PERIODS.map((option) => ({ value: option, label: t(`shopping.report.period.${option}`), testID: `shopping-period-${option}` }))}
    />
  );
}
