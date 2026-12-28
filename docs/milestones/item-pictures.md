# Item pictures and the new item list (2026-12-29)

Owner request: "item list item icons not shown plan a better design", then "are they not the same items which i buy? if we can generate image set also it will be good", and to update the Items tabs on Home and in Reports too. Decisions D-296 and D-297. No migration, no new dependency. No total changed.

**Status: built, with unit and integration tests. Looked at in a browser preview: the app's own screens on a real SQLite database with made-up entries, light and dark, English and Bangla, one of them 320 wide. Nothing was run on a phone or an emulator.**

Why pictures were missing: the entry's item list never drew them, and 75 of the 166 bundled items had no icon at all.

| Where | What |
|---|---|
| `assets/item-pictures/` | 144 pictures, 120 px, about 660 KB. Sources and licence in `source/` |
| `src/domain/shopping/item-pictures.ts` | Which picture an item gets when the user picked none |
| `src/features/shopping/item-picture.tsx` | The one component that draws an item, on every screen |
| `src/features/shopping/use-item-images.ts` | The user's own photos, for lists that do not read them already |
| `src/features/shopping/item-row.tsx`, `use-item-sheet.tsx` | The row and the sheet behind a tap |

To add a picture: put its SVG in `source/`, run `scripts/render-item-pictures.mjs`, and add the name to `item-pictures.ts` and `picture-files.ts`. A test fails when one of them is missing.

Left out: the heading of All items ("X of Y spent on groceries") still counts groceries only while the list below holds items of every category.

## To check on the phone

1. Open an expense with items: every known item has its picture.
2. Change a picture in All items. The entry, the edit form, the receipt and the Items tabs on Home and in Reports show the new one.
3. The same with a photo of your own.
4. Tap an item in an expense: change its category, open its prices, change its picture.
5. An icon picked before this update is still there.
