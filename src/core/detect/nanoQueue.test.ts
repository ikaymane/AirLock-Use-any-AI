// Sending a message with files: what Nano is asked, and how often. Nano itself is replaced here.
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Ask {
  prompt: string;
  stopped: boolean;
}
let asked: Ask[] = [];
/** Milliseconds per prompt, and what Nano answers. */
let ms = 20;
let running = 0;
let most = 0;
let answer: (prompt: string) => { text: string; complete: boolean };

vi.mock('../../ai/models', () => ({
  localGenerateStream: async (prompt: string, _schema: unknown, _t: number, stop: (soFar: string) => boolean) => {
    const a: Ask = { prompt, stopped: false };
    asked.push(a);
    running++;
    most = Math.max(most, running);
    try {
    for (let t = 0; t < ms; t += 5) {
      await new Promise((r) => setTimeout(r, 5));
      if (stop('')) {
        a.stopped = true;
        return { text: '{"entities": [', complete: false };
      }
    }
    return answer(prompt);
    } finally {
      running--;
    }
  },
}));

const { detectNano, forgetNano, inNanoQueue } = await import('./nano');
const file = (n: number, body: string) => `--- file-${n}.txt ---\n${body}\n--- end of file-${n}.txt ---`;
const A = 'The meeting is with Ulbett Quorewen.';
const B = 'The report was written by Zorvan Pellik.';
const first = (part: string) => asked.filter((a) => a.prompt.includes(part) && !a.prompt.includes('Ignore')).length;
/** The second reading, begun in the background, is over (no fixed time: a busy machine is slower). */
const secondDone = async () => {
  await vi.waitFor(() => expect([asked.length, running]).toEqual([2, 0]), { timeout: 4000, interval: 10 });
  await new Promise((r) => setTimeout(r, 10));
};
const about = (part: string) => asked.filter((a) => a.prompt.includes(part));

beforeEach(async () => {
  ms = 5;
  while (running) await new Promise((r) => setTimeout(r, 30)); // what the test before left in the background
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
    expect(asked.filter((a) => a.stopped && !a.prompt.includes('Ignore'))).toEqual([]);
    expect([first(A), first(B), about('Who is in these files?').length]).toEqual([1, 1, 2]);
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

describe('second readings', () => {
  it('done in the background, they count when the message is sent', async () => {
    answer = (p) => ({ text: JSON.stringify({ entities: [{ type: 'PERSON', text: p.includes('Ignore') ? 'Pellik' : 'Zorvan' }] }), complete: true });
    await detectNano(`\n\n${file(1, B)}`, { background: true });
    await secondDone();
    const r = await detectNano(`Who wrote it?\n\n${file(1, B)}`);
    expect(r?.second?.map((s) => s.value)).toEqual(['Pellik']);
    expect(asked.filter((a) => a.prompt.includes(B))).toHaveLength(2); // both in the background
  });
  it('files sent without a message are read once', async () => {
    const r = await detectNano(`\n\n${file(1, A)}\n\n${file(2, B)}`);
    expect(r).toMatchObject({ complete: true, second: [] });
    expect(asked).toHaveLength(2);
  });
  it('a long message without files is all read again, by the gate', async () => {
    const long = Array.from({ length: 120 }, (_, i) => `Line ${i} of a long message without any file in it.`).join('\n');
    const r = await detectNano(long);
    expect(asked.length).toBeGreaterThan(1);
    expect(r?.second).toBeNull();
  });
  it('a message typed and paused on is not asked twice again when sent', async () => {
    await detectNano(A, { background: true });
    await secondDone();
    const r = await detectNano(A);
    expect(r?.second).toEqual([]);
    expect(asked).toHaveLength(2);
  });
});

describe('reading an image', () => {
  it('waits for the prompt that runs, and the next one waits for it', async () => {
    most = 0;
    let before = -1;
    let during = -1;
    const a = detectNano(A);
    await new Promise((r) => setTimeout(r, 5));
    const image = inNanoQueue(async () => {
      before = running;
      const n = asked.length;
      await new Promise((r) => setTimeout(r, 30));
      during = asked.length - n;
    });
    await Promise.all([a, image, detectNano(B)]);
    expect({ before, during, most, asked: asked.length }).toEqual({ before: 0, during: 0, most: 1, asked: 2 });
  });
  it('a failure frees the queue', async () => {
    await expect(inNanoQueue(async () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect((await detectNano(A))?.complete).toBe(true);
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
