import { describe, expect, it } from 'vitest';
import { coverBoxes, layoutText, mergeReadings, stillLegible, withBlocks, type OcrWord } from './image';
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

describe('two readings of a page with Arabic', () => {
  const w = (text: string, conf: number, x: number, width = 100) => ({ text, conf, box: { x0: x, y0: 0, x1: x + width, y1: 30 } });

  it('the surer reading of a Latin word wins; Arabic words stay', () => {
    const all = [[w('رقم', 90, 300), w('88123456', 55, 100)]];
    const latin = [[w('AB123456', 92, 102), w('ep', 95, 298)]];
    expect(mergeReadings(all, latin).flat().map((x) => x.text)).toEqual(['رقم', 'AB123456']);
  });
  it('a less sure second reading changes nothing', () => {
    expect(mergeReadings([[w('salma@exemple.ma', 90, 0)]], [[w('salna@exemple.ma', 60, 0)]]).flat().map((x) => x.text)).toEqual(['salma@exemple.ma']);
  });
  it('a label whose value is painted over does not take the next line for it', () => {
    const at = (text: string, x: number, y: number) => ({ text, conf: 95, box: { x0: x, y0: y, x1: x + 90, y1: y + 20 } });
    const lines = [[at('Adresse', 0, 0), at(':', 100, 0)], ['Le', 'règlement', 'est', 'dû', 'à', 'réception'].map((t, i) => at(t, i * 100, 40))];
    const blocks = withBlocks(lines, [{ x0: 200, y0: 0, x1: 400, y1: 20 }]);
    expect(blocks[0].map((x) => x.text)).toEqual(['Adresse', ':', '█']);
    const find = (l: OcrWord[][]) => detectSync(layoutText(l).text, { policy: null });
    expect(find(lines).map((x) => x.type)).toContain('ADDRESS'); // what used to block the image
    expect(stillLegible(find(lines), find(blocks))).toEqual([]);
  });
  it('a name, a number or an email still on the image counts, next to a block or not', () => {
    const at = (text: string, x: number, y: number) => ({ text, conf: 95, box: { x0: x, y0: y, x1: x + 90, y1: y + 20 } });
    const lines = [[at('Client:', 0, 0), at('Salma', 200, 0), at('Ouazzani', 300, 0)], [at('0661234567', 0, 40), at('salma@exemple.ma', 200, 40)]];
    const find = (l: OcrWord[][]) => detectSync(layoutText(l).text, { policy: null });
    const left = stillLegible(find(lines), find(withBlocks(lines, [{ x0: 100, y0: 0, x1: 190, y1: 20 }])));
    expect(left.map((x) => x.type).sort()).toEqual(['EMAIL', 'PERSON', 'PHONE']);
  });
  it('blocks stand where they are read, right to left too', () => {
    const at = (text: string, x: number) => ({ text, conf: 95, box: { x0: x, y0: 0, x1: x + 90, y1: 20 } });
    const out = withBlocks([[at('الاسم:', 300), at('هنا', 100)]], [{ x0: 200, y0: 0, x1: 290, y1: 20 }]);
    expect(out[0].map((x) => x.text)).toEqual(['الاسم:', '█', 'هنا']);
  });
  it('a word only the Latin reading saw is added: it can then be painted over', () => {
    expect(mergeReadings([[w('رقم', 90, 300)]], [[w('0661234567', 88, 0)]]).flat().map((x) => x.text)).toEqual(['رقم', '0661234567']);
  });
});
