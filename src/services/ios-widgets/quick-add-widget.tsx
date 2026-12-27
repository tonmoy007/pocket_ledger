import { HStack, Image, Link, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityLabel,
  background,
  containerBackground,
  dynamicTypeSize,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  shapes,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';

import type { QuickAddProps } from './timeline';

/**
 * Quick add (D-201, D-267): Expense, Scan and Income, and the first saved items under them. Never a
 * figure. Like `TodayWidget`, it runs outside the app. The small size is one button by Apple's rule:
 * it adds an expense.
 */
export function QuickAddWidget(props: QuickAddProps, environment: WidgetEnvironment) {
  'widget';
  const { labels, items } = props;
  const colors = environment.colorScheme === 'dark' ? props.colors.dark : props.colors.light;
  // Tinted and clear home screens draw every colour as one tint, so a filled button must be see-through.
  const tinted = environment.widgetRenderingMode !== undefined && environment.widgetRenderingMode !== 'fullColor';
  const root = [containerBackground(colors.surface, 'widget'), dynamicTypeSize({ max: 'xLarge' })];

  const button = (label: string, icon: 'plus' | 'doc.text.viewfinder' | 'arrow.down.left', fill: string, ink: string) => (
    <VStack
      spacing={6}
      modifiers={[
        frame({ maxWidth: Infinity, maxHeight: Infinity }),
        background(tinted ? '#FFFFFF33' : fill, shapes.roundedRectangle({ cornerRadius: 16 })),
      ]}>
      <Image systemName={icon} size={22} color={ink} />
      <Text modifiers={[font({ textStyle: 'footnote', weight: 'semibold' }), foregroundStyle(ink), lineLimit(1), minimumScaleFactor(0.7), padding({ horizontal: 4 })]}>
        {label}
      </Text>
    </VStack>
  );

  if (environment.widgetFamily !== 'systemMedium') {
    return (
      <VStack
        modifiers={[...root, widgetURL('pocketledger://quick-add?type=expense'), accessibilityElement('ignore'), accessibilityLabel(labels.addExpense)]}>
        {button(labels.expense, 'plus', colors.primary, colors.onPrimary)}
      </VStack>
    );
  }

  return (
    <VStack spacing={8} modifiers={root}>
      <HStack spacing={8}>
        <Link destination="pocketledger://quick-add?type=expense" modifiers={[accessibilityLabel(labels.addExpense)]}>
          {button(labels.expense, 'plus', colors.primary, colors.onPrimary)}
        </Link>
        <Link destination="pocketledger://receipt/capture" modifiers={[accessibilityLabel(labels.scanReceipt)]}>
          {button(labels.scan, 'doc.text.viewfinder', colors.tonal, colors.onTonal)}
        </Link>
        <Link destination="pocketledger://quick-add?type=income" modifiers={[accessibilityLabel(labels.addIncome)]}>
          {button(labels.income, 'arrow.down.left', colors.tonal, colors.onTonal)}
        </Link>
      </HStack>
      {items.length > 0 ? (
        <HStack spacing={8}>
          {items.map((item) => (
            <Link key={item.url} destination={item.url}>
              <Text
                modifiers={[
                  font({ textStyle: 'footnote', weight: 'medium' }),
                  foregroundStyle(tinted ? colors.text : colors.onTonal),
                  lineLimit(1),
                  padding({ horizontal: 8 }),
                  frame({ maxWidth: Infinity, minHeight: 44 }),
                  background(tinted ? '#FFFFFF33' : colors.tonal, shapes.roundedRectangle({ cornerRadius: 14 })),
                ]}>
                {item.name}
              </Text>
            </Link>
          ))}
        </HStack>
      ) : null}
    </VStack>
  );
}
