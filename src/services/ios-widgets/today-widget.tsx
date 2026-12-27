import { HStack, Image, Link, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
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
  monospacedDigit,
  privacySensitive,
  shapes,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';

import type { TodayProps } from './timeline';

/**
 * Today (D-200, D-267): spent today and the bar of this month's spending against its income. The
 * iPhone runs this function on its own, outside the app, so it can use nothing from this file but
 * its arguments and the imported views. The small size is one button by Apple's rule: it opens the app.
 */
export function TodayWidget(props: TodayProps, environment: WidgetEnvironment) {
  'widget';
  const { labels } = props;
  const colors = environment.colorScheme === 'dark' ? props.colors.dark : props.colors.light;
  // Tinted and clear home screens draw every colour as one tint, so a filled button must be see-through.
  const tinted = environment.widgetRenderingMode !== undefined && environment.widgetRenderingMode !== 'fullColor';
  const wide = environment.widgetFamily === 'systemMedium';
  const open = props.state === 'open';

  const action = (url: string, label: string, icon: 'plus' | 'doc.text.viewfinder', fill: string, ink: string) => (
    <Link destination={url} modifiers={[accessibilityLabel(label)]}>
      <VStack
        modifiers={[
          frame({ width: 56 }),
          frame({ maxHeight: Infinity }),
          background(tinted ? '#FFFFFF33' : fill, shapes.roundedRectangle({ cornerRadius: 16 })),
        ]}>
        <Image systemName={icon} size={20} color={ink} />
      </VStack>
    </Link>
  );

  const figures = open ? (
    <VStack alignment="leading" spacing={4} modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'leading' })]}>
      <Text modifiers={[font({ textStyle: 'headline' }), foregroundStyle(colors.text), lineLimit(3), minimumScaleFactor(0.8)]}>{labels.openTitle}</Text>
      {wide ? <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(colors.muted), lineLimit(2)]}>{labels.openBody}</Text> : null}
    </VStack>
  ) : (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[
        frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
        accessibilityElement('ignore'),
        accessibilityLabel(props.spoken),
      ]}>
      <Text modifiers={[font({ textStyle: 'footnote', weight: 'medium' }), foregroundStyle(colors.muted), lineLimit(1)]}>{labels.spentToday}</Text>
      <HStack alignment="firstTextBaseline" spacing={2} modifiers={[privacySensitive()]}>
        <Text modifiers={[font({ textStyle: 'headline' }), foregroundStyle(colors.muted), lineLimit(1)]}>{props.symbol}</Text>
        <Text modifiers={[font({ textStyle: 'title', weight: 'bold' }), monospacedDigit(), foregroundStyle(colors.text), lineLimit(1), minimumScaleFactor(0.5)]}>
          {props.digits}
        </Text>
      </HStack>
      {wide || props.smallLine !== '' ? (
        <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(colors.muted), lineLimit(1), minimumScaleFactor(0.7), privacySensitive()]}>
          {wide ? props.line : props.smallLine}
        </Text>
      ) : null}
      <Spacer minLength={0} />
      <ProgressView value={props.fill} modifiers={[tint(colors[props.tone])]} />
      <Text modifiers={[font({ textStyle: 'caption' }), monospacedDigit(), foregroundStyle(colors.muted), lineLimit(1), minimumScaleFactor(0.7)]}>
        {wide ? props.share : props.shareShort}
      </Text>
    </VStack>
  );

  return (
    <HStack spacing={16} modifiers={[containerBackground(colors.surface, 'widget'), dynamicTypeSize({ max: 'xLarge' })]}>
      {figures}
      {wide ? (
        <VStack spacing={8}>
          {action('pocketledger://quick-add?type=expense', labels.addExpense, 'plus', colors.primary, colors.onPrimary)}
          {action('pocketledger://receipt/capture', labels.scanReceipt, 'doc.text.viewfinder', colors.tonal, colors.onTonal)}
        </VStack>
      ) : null}
    </HStack>
  );
}
