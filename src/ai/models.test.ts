import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Node resolves firebase/ai to its server build, which has no on-device adapter: the browser build is the one shipped.
const BROWSER = '../../node_modules/@firebase/ai/dist/esm/index.esm.js';
/** Which build of the SDK the next import of models.ts gets (a fresh registration: vi.mock keeps its first answer). */
const useSdk = (path: string, over: (real: any) => object = () => ({})) =>
  vi.doMock('firebase/ai', async () => {
    const real: any = await import(/* @vite-ignore */ path);
    return { ...real, ...over(real) };
  });

type Reply = { chunks?: string[]; stall?: boolean; everyMs?: number };
let reply: Reply;
let created: { opts: any; destroyed: boolean }[];
let prompts: { input: any; opts: any }[];
let createStalls = false;

/** A stand-in for Chrome's LanguageModel with the parts of its contract that matter here. */
const FakeLM = {
  availability: async () => 'available',
  async create(opts: any) {
    if (createStalls) await new Promise((_, rej) => opts.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    opts.signal?.throwIfAborted();
    const rec = { opts, destroyed: false };
    created.push(rec);
    // Chrome 158 does not destroy a session when the signal given to create() aborts later (measured)
    return {
      destroy: () => (rec.destroyed = true),
      promptStreaming: (input: any, o: any) => {
        prompts.push({ input, opts: o });
        const r = reply;
        return new ReadableStream<string>({
          start(c) {
            o?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
            void (async () => {
              try {
                for (const x of r.chunks ?? []) {
                  if (r.everyMs) await new Promise((f) => setTimeout(f, r.everyMs));
                  c.enqueue(x);
                }
                if (!r.stall) c.close();
              } catch {
                // already aborted
              }
            })();
          },
        });
      },
    };
  },
};

const never = () => false;
const models = () => import('./models');
let network: ReturnType<typeof vi.fn>;
const unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => void unhandled.push(e);
const wire = () => network.mock.calls.filter(([u]) => !String(u).startsWith('data:'));

beforeEach(() => {
  vi.resetModules();
  useSdk(BROWSER);
  reply = { chunks: ['ok'] };
  created = [];
  prompts = [];
  createStalls = false;
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
  network = vi.fn(async (url: any) => {
    if (String(url).startsWith('data:')) return { blob: async () => new Blob(['x'], { type: 'image/png' }) };
    throw new Error(`network call to ${url}`);
  });
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('LanguageModel', FakeLM);
  vi.stubGlobal('createImageBitmap', async () => ({ bitmap: true }));
});
afterEach(async () => {
  await new Promise((f) => setTimeout(f, 20));
  process.off('unhandledRejection', onUnhandled);
  vi.unstubAllGlobals();
  expect(unhandled).toEqual([]);
});

describe('Gemini Nano through Firebase AI Logic (ONLY_ON_DEVICE)', () => {
  it('streams a whole answer, passes the schema and the prompt, and touches no network', async () => {
    reply = { chunks: ['{"entities":', '[]}', ' 😀'] };
    const schema = { type: 'object' };
    const r = await (await models()).localGenerateStream('find Salma', schema, 1000, never);
    expect(r).toEqual({ text: '{"entities":[]} 😀', complete: true });
    expect(prompts[0].opts.responseConstraint).toBe(schema);
    expect(JSON.stringify(prompts[0].input)).toContain('find Salma');
    expect(created[0].opts.expectedInputs).toEqual([{ type: 'text', languages: ['en'] }]);
    expect(wire()).toEqual([]);
  });

  it('a prompt that never answers times out, is cancelled in Chrome, and its session is freed', async () => {
    reply = { stall: true };
    await expect((await models()).localGenerateStream('x', null, 60, never)).rejects.toThrow('Gemini Nano timed out');
    expect(prompts[0].opts.signal.aborted).toBe(true);
    await vi.waitFor(() => expect(created[0].destroyed).toBe(true));
  });

  it('a session Chrome never creates times out too', async () => {
    createStalls = true;
    await expect((await models()).localGenerateStream('x', null, 60, never)).rejects.toThrow('Gemini Nano timed out');
    expect(prompts).toEqual([]);
  });

  it('what was written before the time ran out is kept', async () => {
    reply = { chunks: ['{"type":"PERSON"', ',"te'], stall: true };
    expect(await (await models()).localGenerateStream('x', null, 120, never)).toEqual({ text: '{"type":"PERSON","te', complete: false });
    await vi.waitFor(() => expect(created[0].destroyed).toBe(true));
  });

  it('stop() cuts a runaway answer at once', async () => {
    reply = { chunks: Array(200).fill('again '), everyMs: 5 };
    const t = Date.now();
    const r = await (await models()).localGenerateStream('x', null, 5000, (s) => s.length > 30);
    expect(r.complete).toBe(false);
    expect(r.text.length).toBeLessThan(60);
    expect(Date.now() - t).toBeLessThan(1500);
    expect(prompts[0].opts.signal.aborted).toBe(true);
  });

  it('stop() works before the first word (a message goes before background reading)', async () => {
    reply = { stall: true };
    expect(await (await models()).localGenerateStream('x', null, 5000, () => true)).toEqual({ text: '', complete: false });
    await vi.waitFor(() => expect(created[0].destroyed).toBe(true));
  });

  it('the next prompt works after a cancelled one', async () => {
    const m = await models();
    reply = { stall: true };
    await m.localGenerateStream('x', null, 50, never).catch(() => {});
    reply = { chunks: ['fine'] };
    expect((await m.localGenerateStream('y', null, 1000, never)).text).toBe('fine');
  });

  it('one session per prompt; the last one is kept so Chrome does not unload Nano, the others are freed', async () => {
    const m = await models();
    for (let i = 0; i < 4; i++) await m.localGenerateStream('x', null, 1000, never);
    expect(created.map((c) => c.destroyed)).toEqual([true, true, true, false]);
  });

  it('an empty answer is a complete empty answer', async () => {
    reply = { chunks: [] };
    expect(await (await models()).localGenerateStream('x', null, 1000, never)).toEqual({ text: '', complete: true });
  });

  it('an error inside Chrome is reported as it is', async () => {
    vi.stubGlobal('LanguageModel', { availability: async () => 'available', create: async () => Promise.reject(new Error('not enough memory')) });
    await expect((await models()).localGenerateStream('x', null, 1000, never)).rejects.toThrow('not enough memory');
  });

  it('reads an image on the device: decoded locally, image input declared', async () => {
    reply = { chunks: ['INVOICE\n---\nA form.'] };
    const text = await (await models()).localReadImage(new Blob([new Uint8Array(70_000)], { type: 'image/png' }));
    expect(text).toBe('INVOICE\n---\nA form.');
    expect(created[0].opts.expectedInputs.map((x: any) => x.type)).toEqual(['text', 'image']);
    expect(prompts[0].input[0].content.map((x: any) => x.type)).toEqual(['text', 'image']);
    expect(wire()).toEqual([]);
  });

  it('half a reading of an image is an error, not a text', async () => {
    reply = { chunks: ['INVO'], stall: true };
    await expect((await models()).localReadImage(new Blob(['x'], { type: 'image/png' }), 120)).rejects.toThrow('timed out reading the image');
  });

  it('warm-up never throws', async () => {
    vi.stubGlobal('LanguageModel', { availability: async () => 'unavailable' });
    (await models()).warmLocal();
  });
});

describe('raw text never reaches the cloud', () => {
  it('no Prompt API in this browser: refused before anything is sent', async () => {
    vi.stubGlobal('LanguageModel', undefined);
    const m = await models();
    await expect(m.localGenerateStream('Salma Ouazzani', null, 500, never)).rejects.toThrow('not available in this browser');
    await expect(m.localReadImage(new Blob(['x'], { type: 'image/png' }), 500)).rejects.toThrow('not available in this browser');
    await expect(m.enableOnDevice()).rejects.toThrow('not available in this browser');
    expect(network).not.toHaveBeenCalled();
  });

  it('a build of the SDK without an on-device adapter (its server build) is refused too', async () => {
    useSdk(BROWSER, (real) => ({ getAI: (...a: unknown[]) => Object.assign(real.getAI(...a), { chromeAdapterFactory: undefined }) }));
    await expect((await models()).localGenerateStream('Salma Ouazzani', null, 500, never)).rejects.toThrow('not available in this browser');
    expect(network).not.toHaveBeenCalled();
  });

  it('Nano unavailable, or gone between two prompts: an error, never the cloud', async () => {
    const m = await models();
    for (const answer of ['unavailable', undefined]) {
      vi.stubGlobal('LanguageModel', { availability: async () => answer, create: async () => Promise.reject(new Error('gone')) });
      await expect(m.localGenerateStream('Salma Ouazzani', null, 500, never)).rejects.toThrow();
    }
    expect(network).not.toHaveBeenCalled();
  });

  it('an answer that was not written on the device is refused', async () => {
    useSdk(BROWSER, (real) => ({
      getGenerativeModel: () => ({
        chromeAdapter: {},
        generateContentStream: async () => ({
          response: Promise.resolve({}),
          stream: (async function* () {
            yield { inferenceSource: real.InferenceSource.IN_CLOUD, text: () => 'from the cloud' };
          })(),
        }),
      }),
    }));
    await expect((await models()).localGenerateStream('x', null, 500, never)).rejects.toThrow('not written on this device');
  });

  it('why our guard exists: without it, ONLY_ON_DEVICE calls the cloud when the Prompt API is missing', async () => {
    // if this starts failing, Firebase closed the hole and the guard in models.ts is only a second lock
    vi.stubGlobal('LanguageModel', undefined);
    const { initializeApp } = await import('firebase/app');
    const ai = await import('firebase/ai');
    const app = initializeApp({ apiKey: 'k', projectId: 'p', appId: 'a' }, 'hole');
    const bare = ai.getGenerativeModel(ai.getAI(app, { backend: new ai.GoogleAIBackend() }), { mode: ai.InferenceMode.ONLY_ON_DEVICE });
    await bare.generateContent('not secret').catch(() => {});
    expect(String(wire()[0]?.[0])).toContain('googleapis.com');

    // and the lock behind the guard: with our address, that same call has nowhere to go
    network.mockClear();
    const locked = ai.getGenerativeModel(ai.getAI(app, { backend: new ai.GoogleAIBackend() }), { mode: ai.InferenceMode.ONLY_ON_DEVICE }, { baseUrl: 'https://on-device-only.invalid' });
    await locked.generateContent('not secret').catch(() => {});
    expect(wire().every(([u]) => new URL(String(u)).hostname === 'on-device-only.invalid')).toBe(true);
    expect(readFileSync('src/ai/models.ts', 'utf8')).toMatch(/const NOWHERE = 'https:\/\/on-device-only\.invalid';[\s\S]+\{ baseUrl: NOWHERE \}/);
  });
});
