// @vitest-environment happy-dom
// The driver writes SEALED text, presses the site's send and reads the answer as it streams.
// Every problem before the click is fail-closed: the box is cleared and nothing is sent.
import { describe, expect, it } from 'vitest';
import { SiteDriver } from '../src/content/driver';
import type { ToPanel } from '../src/protocol';
import { FAST, adapter, fakeSite } from './helpers';

const collect = () => {
  const out: ToPanel[] = [];
  return { out, emit: (m: ToPanel) => out.push(m) };
};

describe('SiteDriver', () => {
  for (const id of ['chatgpt', 'claude', 'gemini'] as const) {
    it(`${id}: sends the sealed text and streams the answer back until done`, async () => {
      const site = fakeSite(id, (s) => `You wrote: ${s}. Done.`);
      const d = new SiteDriver(document, site.adapter, FAST);
      const { out, emit } = collect();
      await d.send('m1', 'Write to Karim Bennani at k.bennani@example.org', emit);
      expect(site.sent).toEqual(['Write to Karim Bennani at k.bennani@example.org']);
      expect(out[0]).toEqual({ t: 'sent', id: 'm1' });
      const answers = out.filter((m) => m.t === 'answer') as Extract<ToPanel, { t: 'answer' }>[];
      expect(answers.length).toBeGreaterThan(2); // streamed in pieces
      expect(answers.at(-1)).toEqual({ t: 'answer', id: 'm1', sealed: 'You wrote: Write to Karim Bennani at k.bennani@example.org. Done.', done: true });
      expect(answers.slice(0, -1).every((a) => !a.done)).toBe(true);
    });
  }

  it('no text box: fails closed, nothing sent', async () => {
    document.body.innerHTML = '<main></main>';
    const { out, emit } = collect();
    await new SiteDriver(document, adapter('chatgpt'), FAST).send('m1', 'sealed', emit);
    expect(out).toEqual([{ t: 'failed', id: 'm1', reason: expect.stringContaining('Protection paused, nothing was sent') }]);
  });

  it('no send button: the box is cleared and nothing is sent', async () => {
    const site = fakeSite('chatgpt', () => 'x');
    document.querySelector('[data-testid="send-button"]')!.remove();
    const { out, emit } = collect();
    await new SiteDriver(document, site.adapter, FAST).send('m1', 'sealed text', emit);
    expect(out[0]).toMatchObject({ t: 'failed', reason: expect.stringContaining('Nothing was sent') });
    expect(site.sent).toEqual([]);
    expect(site.box().textContent).toBe('');
  });

  it('the box holds something other than the sealed text: nothing is sent', async () => {
    const site = fakeSite('chatgpt', () => 'x');
    const box = site.box() as HTMLElement;
    // a page script that keeps appending (a real value) to the box
    box.addEventListener('input', () => {
      if (box.textContent && !box.textContent.includes('LEAK')) box.append(' LEAK');
    });
    const { out, emit } = collect();
    await new SiteDriver(document, site.adapter, FAST).send('m1', 'sealed text', emit);
    await new Promise((r) => setTimeout(r, 20));
    expect(site.sent).toEqual([]);
    expect(out[0]).toMatchObject({ t: 'failed' });
  });

  it('the site restores an old draft right after our write: nothing is sent (seen live on claude.ai)', async () => {
    const site = fakeSite('claude', () => 'x');
    const box = site.box() as HTMLElement;
    let restored = false;
    box.addEventListener('input', () => {
      if (restored) return;
      restored = true;
      setTimeout(() => (box.textContent = 'hello'), 2);
    });
    const { out, emit } = collect();
    await new SiteDriver(document, site.adapter, { ...FAST, settleWrite: 20 }).send('m1', 'sealed text', emit);
    expect(site.sent).toEqual([]);
    expect(out[0]).toMatchObject({ t: 'failed', reason: expect.stringContaining('Nothing was sent') });
  });

  it('disabled send button: waits, then fails closed', async () => {
    const site = fakeSite('chatgpt', () => 'x');
    (document.querySelector('[data-testid="send-button"]') as HTMLButtonElement).disabled = true;
    const { out, emit } = collect();
    await new SiteDriver(document, site.adapter, FAST).send('m1', 'sealed', emit);
    expect(site.sent).toEqual([]);
    expect(out[0]).toMatchObject({ t: 'failed' });
  });

  it('no answer ever appears: reported, not hung', async () => {
    document.body.innerHTML = '<form><div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button">s</button></form>';
    const { out, emit } = collect();
    await new SiteDriver(document, adapter('chatgpt'), { ...FAST, firstAnswer: 300 }).send('m1', 'sealed', emit);
    expect(out.map((m) => m.t)).toEqual(['sent', 'failed']);
  });

  it('one message at a time', async () => {
    const site = fakeSite('chatgpt', () => 'answer');
    const d = new SiteDriver(document, site.adapter, FAST);
    const a = collect();
    const b = collect();
    const first = d.send('m1', 'one', a.emit);
    await d.send('m2', 'two', b.emit);
    await first;
    expect(b.out).toEqual([{ t: 'failed', id: 'm2', reason: expect.any(String) }]);
    expect(site.sent).toEqual(['one']);
  });

  it('Stop before the click: nothing is sent and the box is cleared', async () => {
    const site = fakeSite('chatgpt', () => 'answer');
    const d = new SiteDriver(document, site.adapter, { ...FAST, settleWrite: 60 });
    const { out, emit } = collect();
    const p = d.send('m1', 'sealed text', emit);
    d.stop('m1'); // during the settle wait, before the click
    await p;
    expect(site.sent).toEqual([]);
    expect(out).toEqual([{ t: 'failed', id: 'm1', reason: 'Stopped. Nothing was sent.' }]);
    expect(site.box().textContent).toBe('');
  });

  it('Stop clicks only a real stop button, never the answer element', async () => {
    const a = adapter('claude');
    document.body.innerHTML = '<div data-testid="assistant-message" data-is-streaming="true" id="msg"></div><button data-testid="chat-input-stop" id="stop">s</button>';
    const clicked: string[] = [];
    for (const id of ['msg', 'stop']) document.getElementById(id)!.addEventListener('click', () => clicked.push(id));
    const d = new SiteDriver(document, a, FAST);
    d.busy = 'm1';
    d.stop('m1');
    expect(clicked).toEqual(['stop']);
  });

  it('the answer never settles: a failure, never a cut-off answer passed as finished', async () => {
    document.body.innerHTML = '<form><div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button">s</button></form><div class="thread"></div>';
    document.querySelector('[data-testid="send-button"]')!.addEventListener('click', () => {
      const h = document.createElement('div');
      h.setAttribute('data-message-author-role', 'assistant');
      h.className = 'markdown';
      document.querySelector('.thread')!.append(h);
      let i = 0;
      const tick = () => ((h.textContent = `part ${i++}`), setTimeout(tick, 10));
      tick();
    });
    const { out, emit } = collect();
    await new SiteDriver(document, adapter('chatgpt'), { ...FAST, total: 300 }).send('m1', 'sealed', emit);
    expect(out.at(-1)).toMatchObject({ t: 'failed', id: 'm1' });
    expect(out.some((m) => m.t === 'answer' && m.done)).toBe(false);
  });

  it('the user opens another conversation mid-answer: its old answers are not taken for this one', async () => {
    const site = fakeSite('chatgpt', () => 'never read');
    history.replaceState(null, '', '/c/conv-aaaaaa');
    const d = new SiteDriver(document, site.adapter, FAST);
    const { out, emit } = collect();
    const p = d.send('m1', 'sealed', emit);
    setTimeout(() => history.replaceState(null, '', '/c/conv-bbbbbb'), 20);
    await p;
    history.replaceState(null, '', '/');
    expect(out.at(-1)).toMatchObject({ t: 'failed', id: 'm1' });
    expect(out.some((m) => m.t === 'answer' && m.done)).toBe(false);
  });
});
