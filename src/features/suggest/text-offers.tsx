import { useMemo } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Chip } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { offerDescriptions, offerPayees } from '@/domain/transaction/past-texts';
import { useTranslation } from '@/localization/i18n';
import { DURATION } from '@/theme/motion';

import type { EntryTexts } from './use-entry-texts';

const ENTER = FadeIn.duration(DURATION.filter).reduceMotion(ReduceMotion.System);
const MAX_OFFERS = 6;

/** A line of texts under a field; a tap fills the field. Draws nothing without offers. */
export function TextOffers({ texts, label, testID, onPick }: { texts: readonly string[]; label: string; testID: string; onPick: (text: string) => void }) {
  if (texts.length === 0) return null;
  return (
    <MotionView entering={ENTER}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row} accessibilityLabel={label} testID={testID}>
        {texts.map((text, index) => (
          <Chip key={text} mode="outlined" style={styles.chip} testID={`${testID}-${index}`} onPress={() => onPick(text)}>
            {text}
          </Chip>
        ))}
      </ScrollView>
    </MotionView>
  );
}

interface OffersProps {
  readonly history: EntryTexts;
  readonly text: string;
  /** The category the user chose; null while it is only a guess. */
  readonly categoryId?: string | null;
  readonly testID: string;
  readonly onPick: (text: string) => void;
}

/** Shops and people paid before (D-275). */
export function PayeeOffers({ history, text, categoryId = null, testID, onPick }: OffersProps) {
  const { t } = useTranslation();
  const texts = useMemo(() => offerPayees(history.entries, { text, categoryId, today: history.today, limit: MAX_OFFERS }), [history, text, categoryId]);
  return <TextOffers texts={texts} label={t('entry.offers.payee')} testID={testID} onPick={onPick} />;
}

/** What earlier entries were for, what was written for this payee first (D-275). */
export function DescriptionOffers({ history, text, merchant, categoryId = null, testID, onPick }: OffersProps & { readonly merchant: string }) {
  const { t } = useTranslation();
  const texts = useMemo(
    () => offerDescriptions(history.entries, { text, merchant, categoryId, today: history.today, limit: MAX_OFFERS }),
    [history, text, merchant, categoryId],
  );
  return <TextOffers texts={texts} label={t('entry.offers.description')} testID={testID} onPick={onPick} />;
}

const styles = StyleSheet.create({
  row: { gap: 8 },
  chip: { maxWidth: 240 },
});
