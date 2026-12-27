import { z } from 'zod';

import { withTilt, withoutSidewaysText } from '@/domain/receipt/page-angle';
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

/** Cyrillic capitals drawn exactly like Latin ones. */
const LOOKALIKES: Readonly<Record<string, string>> = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X' };

/** Vision reads some capitals as Cyrillic letters of the same shape: a short logo, or one letter in a word. */
function repairLookalikes(text: string): string {
  return text
    .split(' ')
    .map((word) => ([...word].every((letter) => letter in LOOKALIKES || !/\p{Script=Cyrillic}/u.test(letter)) ? [...word].map((letter) => LOOKALIKES[letter] ?? letter).join('') : word))
    .join(' ');
}

/** "0.00" read from the wrong side: "00'0", "00°0", "00 0". */
const TURNED_ZERO = /^[0Oo]{2}\D{0,2}[0Oo]$/;

/**
 * Vision reads some short numbers upside down. An empty discount can be turned back safely, and it
 * holds the columns of its row together. Other digits cannot ("06" is as likely 90 as 06), so those
 * pieces are left out with the sideways text and the line is marked for the user to check.
 */
function turnZeros<Line extends { readonly text: string; readonly angleDeg: number }>(lines: readonly Line[]): Line[] {
  return lines.map((line) => (Math.abs(line.angleDeg) > 90 && TURNED_ZERO.test(line.text.trim()) ? { ...line, text: '0.00', angleDeg: 0 } : line));
}

/** Turns Apple Vision's result into the page the receipt parser reads. Throws on an unexpected shape. */
export function toOcrPage(result: unknown): OcrPage {
  const page = visionPageSchema.parse(result);
  // Every line gets the tilt of the paper below, so sideways text has to go while its own is known.
  const lines = withTilt(withoutSidewaysText(turnZeros(page.lines)), page.width);
  return {
    width: page.width,
    height: page.height,
    lines: lines.map((line) => ({ ...line, text: repairLookalikes(repairThree(line.text)) })),
  };
}
