// Sending a message with files: what Nano is asked, and how often. Nano itself is replaced here.
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Ask {
  prompt: string;
  stopped: boolean;
}
let asked: Ask[] = [];
/** Milliseconds per prompt, and what Nano answers. */
let ms = 20;
let answer: (prompt: string) => { text: string; complete: boolean };

vi.mock('../../ai/models', () => ({
  localGenerateStream: async (prompt: string, _schema: unknown, _t: number, stop: (soFar: string) => boolean) => {
    const a: Ask = { prompt, stopped: false };
    asked.push(a);
    for (let t = 0; t < ms; t += 5) {
      await new Promise((r) => setTimeout(r, 5));
      if (stop('')) {
        a.stopped = true;
        return { text: '{"entities": [', complete: false };
      }
    }
    return answer(prompt);
  },
}));

const { detectNano, forgetNano } = await import('./nano');
const file = (n: number, body: string) => `--- file-${n}.txt ---\n${body}\n--- end of file-${n}.txt ---`;
const A = 'The meeting is with Ulbett Quorewen.';
const B = 'The report was written by Zorvan Pellik.';
const about = (part: string) => asked.filter((a) => a.prompt.includes(part));

beforeEach(() => {
  forgetNano();
  asked = [];
  ms = 20;
  answer = (p) => ({ text: JSON.stringify({ entities: ['Ulbett Quorewen', 'Zorvan Pellik'].filter((n) => p.includes(n)).map((text) => ({ type: 'PERSON', text })) }), complete: true });
});

describe('a message sent while Nano still reads its files', () => {
  it('the reading of a file it needs is not interrupted, and no file is read again for the second opinion', async () => {
    ms = 60;
    const background = [detectNano(`\n\n${file(1, A)}`, { background: true }), detectNano(`\n\n${file(1, B)}`, { background: true })];
    await new Promise((r) => setTimeout(r, 15));
    const r = await detectNano(`Who is in these files?\n\n${file(1, A)}\n\n${file(2, B)}`);
    await Promise.all(background);
    expect(r?.complete).toBe(true);
    expect(r?.spans.map((s) => s.value).sort()).toEqual(['Ulbett Quorewen', 'Zorvan Pellik']);
    expect(r?.second).toEqual([]); // known: the gate asks Nano nothing more
    expect(asked.filter((a) => a.stopped)).toEqual([]);
    expect([about(A).length, about(B).length, about('Who is in these files?').length]).toEqual([2, 2, 2]);
  });

  it('a file it does not need gives way', async () => {
    ms = 60;
    const other = detectNano(`\n\n${file(1, B)}`, { background: true });
    await new Promise((r) => setTimeout(r, 15));
    const r = await detectNano('Hello there, how are you today?');
    expect(r?.complete).toBe(true);
    expect(about(B)[0].stopped).toBe(true);
    await other;
  });

  it('a message without files: the second opinion stays with the gate', async () => {
    const r = await detectNano(A);
    expect(r?.second).toBeNull();
    expect(asked).toHaveLength(1);
  });
});

describe('an answer cut short twice', () => {
  it('is used again for the same text, not asked a third time', async () => {
    answer = () => ({ text: '{"entities": [{"type": "PERSON", "text": "Ulbett Quorewen"}, {"type"', complete: false });
    const first = await detectNano(A);
    expect(first).toMatchObject({ complete: false });
    expect(asked).toHaveLength(2);
    const again = await detectNano(A);
    expect(again?.complete).toBe(false); // never shown as a full reading
    expect(again?.spans.map((s) => s.value)).toContain('Ulbett Quorewen');
    expect(asked).toHaveLength(2);
  });
});
