import { z } from 'zod';

import { pageAngle } from '@/domain/receipt/page-angle';
import type { OcrPage } from '@/domain/receipt/types';

const finite = z.number().refine(Number.isFinite);

/** What the native module `ReceiptText` returns (`modules/receipt-text`). */
const visionPageSchema = z.object({
  width: finite,
  height: finite,
  lines: z.array(
    z.object({ text: z.string(), left: finite, top: finite, width: finite, height: finite, angleDeg: finite }),
  ),
});

const NUMBER_WITH_ZE = /^[\d.,]*[Зз][\d.,Зз]*$/;

/** Vision reads a "3" that stands alone as the Cyrillic letter Ze, even when asked for English. */
function repairThree(text: string): string {
  return text
    .split(' ')
    .map((token) => (NUMBER_WITH_ZE.test(token) ? token.replace(/[Зз]/g, '3') : token))
    .join(' ');
}

/** Turns Apple Vision's result into the page the receipt parser reads. Throws on an unexpected shape. */
export function toOcrPage(result: unknown): OcrPage {
  const page = visionPageSchema.parse(result);
  const angleDeg = pageAngle(page.lines);
  return {
    width: page.width,
    height: page.height,
    lines: page.lines.map((line) => ({ ...line, text: repairThree(line.text), angleDeg })),
  };
}
