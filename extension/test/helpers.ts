// Test helpers: saved site fixtures and a fake chat backend for them (the "site's AI").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTERS, mockAdapter, type SiteAdapter } from '../src/sites';
import type { DriverTiming } from '../src/content/driver';
import { readTextbox } from '../src/content/textbox';

export const FAST: DriverTiming = { poll: 5, sendWait: 150, firstAnswer: 3000, settle: 80, total: 8000, settleWrite: 10 };

export const fixture = (id: 'chatgpt' | 'claude' | 'gemini') => readFileSync(join(import.meta.dirname, 'fixtures', `${id}.html`), 'utf8');

export const adapter = (id: string): SiteAdapter => [...ADAPTERS, mockAdapter].find((a) => a.id === id)!;

/** Loads a fixture into the document and makes its send button behave like the site:
 *  it takes the box text, records it as sent, clears the box and streams `reply(sent)` back. */
export function fakeSite(id: 'chatgpt' | 'claude' | 'gemini', reply: (sent: string) => string, opts: { chunk?: number } = {}) {
  document.body.innerHTML = fixture(id);
  const a = adapter(id);
  const sent: string[] = [];
  const box = () => document.querySelector(a.textbox[0]) ?? document.querySelector(a.textbox[1])!;
  const send = document.querySelector<HTMLButtonElement>(a.send.find((s) => document.querySelector(s))!)!;
  send.addEventListener('click', () => {
    const text = readTextbox(box()).trim();
    sent.push(text);
    box().replaceChildren();
    const full = reply(text);
    const { holder, body } = answerShell(id);
    let i = 0;
    const size = opts.chunk ?? 7;
    const tick = () => {
      if (i < full.length) {
        body.textContent = full.slice(0, (i += size));
        setTimeout(tick, 3);
      } else holder.setAttribute('data-done', '1');
    };
    setTimeout(tick, 3);
  });
  return { sent, adapter: a, box };
}

function answerShell(id: string) {
  const doc = document;
  if (id === 'chatgpt') {
    const art = doc.createElement('article');
    const h = doc.createElement('div');
    h.setAttribute('data-message-author-role', 'assistant');
    const b = doc.createElement('div');
    b.className = 'markdown prose';
    h.append(b);
    art.append(h);
    doc.querySelector('.thread')!.append(art);
    return { holder: h, body: b };
  }
  if (id === 'claude') {
    const h = doc.createElement('div');
    h.setAttribute('data-is-streaming', 'false');
    const b = doc.createElement('div');
    b.className = 'font-claude-response';
    h.append(b);
    doc.querySelector('.conversation')!.append(h);
    return { holder: h, body: b };
  }
  const h = doc.createElement('model-response');
  const m = doc.createElement('message-content');
  const b = doc.createElement('div');
  b.className = 'markdown';
  m.append(b);
  h.append(m);
  doc.querySelector('.conversation-container')!.append(h);
  return { holder: h, body: b };
}
