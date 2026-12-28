import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, Text, TextInput, TouchableRipple, useTheme } from 'react-native-paper';

import { zakatOf } from '@/domain/habit/occasions';
import { formatAmount, parseAmountToMinor } from '@/domain/money/money';
import { useTranslation, type TranslationKey } from '@/localization/i18n';

interface HubLink {
  readonly key: string;
  readonly icon: string;
  readonly href: Href;
  readonly title: TranslationKey;
  readonly body: TranslationKey;
}

const LINKS: readonly HubLink[] = [
  { key: 'baki', icon: 'notebook-outline', href: '/baki', title: 'hub.baki.title', body: 'hub.baki.body' },
  { key: 'shopping', icon: 'cart-outline', href: '/shopping', title: 'hub.shopping.title', body: 'hub.shopping.body' },
  { key: 'items', icon: 'basket-outline', href: '/shopping/items', title: 'hub.items.title', body: 'hub.items.body' },
  { key: 'wishes', icon: 'timer-sand', href: '/wishes', title: 'hub.wishes.title', body: 'hub.wishes.body' },
  { key: 'occasions', icon: 'calendar-star', href: '/occasions', title: 'hub.occasions.title', body: 'hub.occasions.body' },
  { key: 'rule', icon: 'flag-outline', href: '/rule', title: 'hub.rule.title', body: 'hub.rule.body' },
  { key: 'story', icon: 'book-open-page-variant-outline', href: '/story', title: 'hub.story.title', body: 'hub.story.body' },
  { key: 'how', icon: 'chart-timeline-variant', href: '/how', title: 'hub.how.title', body: 'hub.how.body' },
];

/** The H2 and H3 tools, one tap from Plan. Two columns of quiet tiles. */
export function PlanHub({ only }: { only?: readonly string[] } = {}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const links = only === undefined ? LINKS : LINKS.filter((link) => only.includes(link.key));
  return (
    <View style={styles.grid}>
      {links.map((link) => (
        <Card key={link.key} mode="contained" style={styles.tile} testID={`plan-hub-${link.key}`}>
          <TouchableRipple borderless style={styles.ripple} accessibilityRole="button" accessibilityLabel={t(link.title)} onPress={() => router.push(link.href)}>
            <View style={styles.tileBody}>
              <Icon source={link.icon} size={24} color={theme.colors.primary} />
              <Text variant="titleSmall">{t(link.title)}</Text>
              <Text variant="bodySmall" numberOfLines={2} style={{ color: theme.colors.onSurfaceVariant }}>
                {t(link.body)}
              </Text>
            </View>
          </TouchableRipple>
        </Card>
      ))}
    </View>
  );
}

/**
 * Zakat helper for a giving pot (SRS §23.5.15): 2.5% of what the user types, in whole poisha. It only
 * calculates; it never decides what counts as zakatable wealth and saves nothing.
 */
export function ZakatHelper() {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const [text, setText] = useState('');
  const wealth = parseAmountToMinor(text);
  return (
    <Card mode="contained" testID="plan-zakat">
      <Card.Content style={styles.zakat}>
        <View style={styles.row}>
          <Icon source="hand-heart-outline" size={22} color={theme.colors.primary} />
          <Text variant="titleMedium" style={styles.flex}>
            {t('zakat.title')}
          </Text>
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('zakat.body')}
        </Text>
        <TextInput mode="outlined" dense label={t('zakat.wealth')} value={text} keyboardType="decimal-pad" left={<TextInput.Affix text={moneyFormat.symbol} />} testID="plan-zakat-wealth" onChangeText={setText} />
        {wealth !== null && wealth > 0 ? (
          <Text variant="titleMedium" testID="plan-zakat-result">
            {t('zakat.result', { amount: formatAmount(zakatOf(wealth), moneyFormat) })}
          </Text>
        ) : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('zakat.note')}
        </Text>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '47%', flexGrow: 1 },
  ripple: { borderRadius: 12 },
  tileBody: { padding: 14, gap: 6, minHeight: 112 },
  zakat: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
});
