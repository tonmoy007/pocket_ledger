// Draws assets/item-pictures/source/*.svg as the 120 px PNGs the app ships (D-296).
// Needs Playwright with Chromium, which is not a dependency of this repo:
//   npx -y -p playwright node scripts/render-item-pictures.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const folder = join(import.meta.dirname, '..', 'assets', 'item-pictures');
const SIZE = 120;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
for (const file of readdirSync(join(folder, 'source')).filter((name) => name.endsWith('.svg'))) {
  const svg = readFileSync(join(folder, 'source', file), 'utf8').replace(/width="\d+" height="\d+"/, `width="${SIZE}" height="${SIZE}" style="display:block"`);
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({ path: join(folder, file.replace(/\.svg$/, '.png')), omitBackground: true });
}
await browser.close();
