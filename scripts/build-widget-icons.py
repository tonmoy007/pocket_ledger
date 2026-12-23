#!/usr/bin/env python3
"""Draws the widgets' icons from the app's own icon font (MaterialCommunityIcons).

A home screen widget cannot use the font, so each icon becomes an Android vector drawable, plus a
Kotlin map from icon name to drawable. Run after CATEGORY_ICONS changes:

    pip install fonttools && python3 scripts/build-widget-icons.py
"""
import json
import re
from pathlib import Path

from fontTools.misc.transform import Transform
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons'
MAIN = ROOT / 'modules/pocket-widgets/android/src/main'
ACTIONS = {'plus': 'plus', 'scan': 'line-scan', 'income': 'arrow-down'}
FALLBACK = 'dots-horizontal-circle'

style = (ROOT / 'src/domain/category/category-style.ts').read_text()
block = re.search(r'CATEGORY_ICONS = \[(.*?)\]', style, re.S).group(1)
icons = re.findall(r"'([a-z0-9-]+)'", block)
defaults = re.findall(r"icon: '([a-z0-9-]+)'", (ROOT / 'src/domain/category/default-categories.ts').read_text())
names = sorted(set(icons) | set(defaults))

codes = json.loads((FONTS / 'glyphmaps/MaterialCommunityIcons.json').read_text())
font = TTFont(FONTS / 'Fonts/MaterialCommunityIcons.ttf')
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
scale = 24 / font['head'].unitsPerEm
ascent = font['hhea'].ascent


def drawable(name: str, icon: str) -> None:
    pen = SVGPathPen(glyphs, ntos=lambda value: f'{value:.2f}'.rstrip('0').rstrip('.'))
    glyphs[cmap[codes[icon]]].draw(TransformPen(pen, Transform(scale, 0, 0, -scale, 0, ascent * scale)))
    (MAIN / f'res/drawable/pocket_widget_icon_{name}.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        f'<!-- {icon}, from MaterialCommunityIcons (Apache-2.0). Made by scripts/build-widget-icons.py. -->\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '  android:width="24dp"\n  android:height="24dp"\n  android:viewportWidth="24"\n  android:viewportHeight="24">\n'
        f'  <path\n    android:fillColor="#FF000000"\n    android:pathData="{pen.getCommands()}" />\n'
        '</vector>\n'
    )


for name, icon in ACTIONS.items():
    drawable(name, icon)
for icon in names:
    drawable('category_' + icon.replace('-', '_'), icon)

lines = ''.join(f'  "{icon}" -> R.drawable.pocket_widget_icon_category_{icon.replace("-", "_")}\n' for icon in names)
(MAIN / 'java/com/tonmoy007/pocketledger/widgets/WidgetIcons.kt').write_text(
    'package com.tonmoy007.pocketledger.widgets\n\n'
    '/** Made by scripts/build-widget-icons.py. A map, not a lookup by name, so no drawable is stripped as unused. */\n'
    'internal fun widgetIcon(name: String): Int = when (name) {\n'
    f'{lines}  else -> R.drawable.pocket_widget_icon_category_{FALLBACK.replace("-", "_")}\n'
    '}\n'
)
print(f'{len(names)} category icons, {len(ACTIONS)} action icons')
