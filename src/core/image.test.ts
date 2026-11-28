import { describe, expect, it } from 'vitest';
import { coverBoxes, layoutText, type OcrWord } from './image';
import { detectSync } from './detect';
import { withImageText, type ImageAttachment } from '../ui/chat/images';

const w = (text: string, x: number, conf = 95): OcrWord => ({ text, conf, box: { x0: x, y0: 0, x1: x + 10, y1: 10 } });

describe('image redaction (logic)', () => {
  it('maps detected values back to the word boxes to paint over', () => {
    const lines = [[w('Patient:', 0), w('Ana', 20), w('Ruiz', 40)], [w('Tel', 0), w('+33', 20), w('6', 40), w('12', 60), w('34', 80), w('56', 100), w('78', 120)], [w('Total', 0), w('due', 20)]];
    const { text, at } = layoutText(lines);
    expect(text).toBe('Patient: Ana Ruiz\nTel +33 6 12 34 56 78\nTotal due');
    const boxes = coverBoxes(at, detectSync(text, { policy: null }));
    const xs = boxes.map((b) => b.x0);
    // the name and every group of the phone number, not the labels
    expect(xs).toEqual([20, 40, 20, 40, 60, 80, 100, 120]);
  });

  it('also covers numbers OCR was unsure about', () => {
    const { at } = layoutText([[w('ref', 0), w('8B1O-55', 20, 40)]]);
    expect(coverBoxes(at, []).length).toBe(1);
  });

  it('text-only images join the message as a marked block', () => {
    const img = { mode: 'text', status: 'ready', nanoText: 'Invoice for Ana Ruiz' } as ImageAttachment;
    expect(withImageText('Summarise', [img])).toBe('Summarise\n\n--- image-1 (read on this device by Gemini Nano) ---\nInvoice for Ana Ruiz\n--- end of image-1 ---');
  });
});
