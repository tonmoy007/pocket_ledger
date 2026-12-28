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

/**
 * The H2 and H3 tools, one tap from Plan. Two columns of the same width (D-281): each row holds two
 * tiles that share it equally, whatever their texts, and one left over takes the row, laid out flat.
 */
export function PlanHub({ only }: { only?: readonly string[] } = {}) {
  const links = only === undefined ? LINKS : LINKS.filter((link) => only.includes(link.key));
  const rows: HubLink[][] = [];
  for (let index = 0; index < links.length; index += 2) rows.push(links.slice(index, index + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row.map((link) => link.key).join('-')} style={styles.tiles}>
          {row.map((link) => (
            <HubTile key={link.key} link={link} wide={row.length === 1} />
          ))}
        </View>
      ))}
    </View>
  );
}

function HubTile({ link, wide }: { link: HubLink; wide: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  return (
    <TouchableRipple
      borderless
      style={[styles.tile, { borderColor: theme.colors.outlineVariant }]}
      accessibilityRole="button"
      accessibilityLabel={`${t(link.title)}, ${t(link.body)}`}
      testID={`plan-hub-${link.key}`}
      onPress={() => router.push(link.href)}>
      <View style={[styles.tileBody, wide ? styles.wide : null]}>
        <View style={[styles.tileIcon, { backgroundColor: theme.colors.secondaryContainer }]}>
          <Icon source={link.icon} size={20} color={theme.colors.onSecondaryContainer} />
        </View>
        <View style={wide ? styles.flex : null}>
          <Text variant="titleSmall">{t(link.title)}</Text>
          <Text variant="bodySmall" numberOfLines={2} style={{ color: theme.colors.onSurfaceVariant }}>
            {t(link.body)}
          </Text>
        </View>
        {wide ? <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} /> : null}
      </View>
    </TouchableRipple>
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
    <Card mode="outlined" style={{ borderColor: theme.colors.outlineVariant }} testID="plan-zakat">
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
  grid: { gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderWidth: 1, borderRadius: 12 },
  tileBody: { padding: 12, gap: 8 },
  wide: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tileIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  zakat: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
});
