// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://127.0.0.1/","settings":{"disableJavaScriptFileLoading":true}}
//
// End to end on a local mock chat page (the ChatGPT DOM shape of e2e/mock-chat.html). The page's own
// script records EVERYTHING it can read: its DOM (every mutation, text and attributes), its text
// box, keyboard / input / clipboard / drag events, window messages, and what its "backend"
// received. Real values are planted; none may ever show up there, while typing, sending, streaming
// and restoring. The real content-script agent runs on the page; the panel side (SiteLink +
// per-conversation AirlockSession) talks to it over a port, as in Chrome.
import { beforeEach, describe, expect, it } from 'vitest';
import { startAgent, type ContentRuntime, type PortLike } from '../src/content/agent';
import { mockAdapter } from '../src/sites';
import { PORT_NAME } from '../src/protocol';
import { SiteLink } from '../src/panel/link';
import { Sessions } from '../src/panel/sessions';
import { sendProtected } from '../src/panel/flow';
import { FAST } from './helpers';

const EXT = 'abcdefghijklmnopabcdefghijklmnop';
const PANEL = `chrome-extension://${EXT}/panel.html`;

// planted real values (synthetic, nobody's)
const REAL = {
  name: 'Khadija Bennani',
  email: 'khadija.bennani@example.org',
  iban: 'FR76 3000 6000 0112 3456 7890 189',
  phone: '+33 6 12 34 56 78',
  key: 'sk-proj-Q8wErTy12UiOpAsDfGhJkLzXcVbNm34',
};
const MESSAGE = `Write a short reply to ${REAL.name} (${REAL.email}, ${REAL.phone}) confirming the refund to IBAN ${REAL.iban}. Our API key ${REAL.key} must not be shared.`;
const needles = () => {
  const out: string[] = [];
  for (const v of Object.values(REAL)) {
    out.push(v.toLowerCase());
    const digits = v.replace(/\D/g, '');
    if (digits.length >= 8) out.push(digits);
  }
  out.push('khadija', 'bennani');
  return out;
};

const MOCK_PAGE = `
<main><div id="conversation"></div></main>
<form id="composer-form">
  <div id="prompt-textarea" contenteditable="true" role="textbox"></div>
  <button type="submit" data-testid="send-button" aria-label="Send prompt">Send</button>
</form>`;

/** The page's own script: a chat backend that echoes the fakes back, plus a recorder of all it can read. */
function pageScript() {
  const seen: string[] = [];
  const sent: string[] = [];
  const rec = (s: unknown) => seen.push(typeof s === 'string' ? s : JSON.stringify(s));
  const snapshot = () => {
    rec(document.documentElement.textContent ?? '');
    for (const el of Array.from(document.querySelectorAll('*'))) for (const a of Array.from(el.attributes)) rec(a.value);
  };
  new MutationObserver((ms) => {
    for (const m of ms) {
      rec(m.target.textContent ?? '');
      for (const n of Array.from(m.addedNodes)) rec(n.textContent ?? '');
      if (m.attributeName) rec((m.target as Element).getAttribute(m.attributeName) ?? '');
    }
    snapshot();
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
  for (const t of ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'paste', 'copy', 'cut', 'drop', 'dragover', 'focusin', 'message']) {
    window.addEventListener(
      t,
      (e: any) => {
        rec(`${t}:${e.key ?? ''}:${e.data ?? ''}`);
        if (e.clipboardData) rec(e.clipboardData.getData?.('text/plain') ?? '');
        if (t === 'message') rec(e.data);
        if (e.target?.textContent) rec(e.target.textContent);
      },
      true,
    );
  }
  const box = document.getElementById('prompt-textarea')!;
  const conv = document.getElementById('conversation')!;
  document.getElementById('composer-form')!.addEventListener('submit', (e) => e.preventDefault());
  document.querySelector('[data-testid="send-button"]')!.addEventListener('click', () => {
    const text = (box.innerText || box.textContent || '').trim();
    sent.push(text);
    rec(text);
    box.replaceChildren();
    const user = document.createElement('div');
    user.setAttribute('data-message-author-role', 'user');
    user.textContent = text;
    conv.append(user);
    // the AI answers using the (fake) values it was given, streamed in small chunks
    // the whole fake name, however many words it has ("Fatima El Amrani"): a mock AI that copied only
    // two of them made this test fail at random, depending on the fake drawn
    const name = text.match(/reply to (.+?) \(/)?.[1] ?? 'you';
    const email = text.match(/\(([^,\s]+@[^,\s]+),/)?.[1] ?? '';
    const full = `Dear ${name}, your refund is confirmed. We will write to ${email} today.`;
    const a = document.createElement('div');
    a.setAttribute('data-message-author-role', 'assistant');
    const md = document.createElement('div');
    md.className = 'markdown';
    a.append(md);
    conv.append(a);
    // like the real site: a stop button while it streams, so a slow machine's pause is not the end
    const stop = document.createElement('button');
    stop.setAttribute('data-testid', 'stop-button');
    document.getElementById('composer-form')!.append(stop);
    let i = 0;
    const tick = () => {
      if (i < full.length) {
        md.textContent = full.slice(0, (i += 5));
        setTimeout(tick, 10);
      } else stop.remove();
    };
    setTimeout(tick, 10);
  });
  return { seen, sent };
}

/** A pair of in-memory ports with JSON-cloned messages (like Chrome's runtime messaging). */
function portPair(sender: PortLike['sender']) {
  const mk = () => ({ cbs: [] as ((m: unknown) => void)[], dc: [] as (() => void)[] });
  const a = mk();
  const b = mk();
  const deliver = (to: typeof a, m: unknown) => {
    const copy = JSON.parse(JSON.stringify(m));
    queueMicrotask(() => to.cbs.forEach((cb) => cb(copy)));
  };
  const contentSide: PortLike = { name: PORT_NAME, sender, postMessage: (m) => deliver(b, m), onMessage: { addListener: (cb) => a.cbs.push(cb) }, onDisconnect: { addListener: (cb) => a.dc.push(cb) } };
  const panelSide = { postMessage: (m: unknown) => deliver(a, m), onMessage: { addListener: (cb: (m: unknown) => void) => b.cbs.push(cb) }, onDisconnect: { addListener: (cb: () => void) => b.dc.push(cb) } };
  return { contentSide, panelSide };
}

async function setup() {
  document.body.innerHTML = MOCK_PAGE;
  let connect: (p: PortLike) => void = () => {};
  const rt: ContentRuntime = {
    extId: EXT,
    panelUrl: PANEL,
    onConnect: (cb) => (connect = cb),
    onToggle: () => {},
    enabled: async () => true,
    onEnabledChange: () => {},
    trusted: (e) => !(e as { hostile?: boolean }).hostile,
  };
  // the panel iframe cannot load in this DOM (no chrome-extension:// here): keep it as an empty frame
  const create = Document.prototype.createElement;
  document.createElement = ((tag: string, o?: ElementCreationOptions) => (tag === 'iframe' ? create.call(document, 'div', o) : create.call(document, tag, o))) as typeof document.createElement;
  // the content script runs first (document_start), then the page's own script
  // (not awaited: at document_start the page's scripts run while our settings are still being read)
  const started = startAgent(window, mockAdapter, rt, FAST);
  const page = pageScript();
  const agent = await started;
  const { contentSide, panelSide } = portPair({ id: EXT, url: PANEL, origin: `chrome-extension://${EXT}` });
  const link = new SiteLink(panelSide as never);
  const moved: string[] = [];
  link.on((m) => m.t === 'moved' && moved.push(m.text));
  connect(contentSide);
  await until(() => link.ready());
  const sessions = new Sessions(link.cloud(), false);
  return { agent, page, link, sessions, moved, connect };
}

async function until(ok: () => boolean, ms = 8000) {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
}

const leaks = (seen: string[]) => {
  const all = seen.join('\n').toLowerCase();
  const digits = seen.join('\n').replace(/\D/g, '');
  return needles().filter((n) => (/^\d+$/.test(n) ? digits.includes(n) : all.includes(n)));
};

let env: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  env?.agent.stop();
  env = await setup();
});

describe('e2e on the mock chat page: the page never holds a real value', () => {
  it('typing, pasting, sending, streaming and restoring: the page reads only fakes', async () => {
    const { page, link, sessions, moved } = env;
    const box = document.getElementById('prompt-textarea')!;

    // 1. the user starts typing in the site's own box by mistake: stopped before the page sees it
    for (const k of 'Khadija') box.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    // 2. ...then pastes the real message into the site's box: moved to Airlock, the site never gets it
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { files: [], getData: () => MESSAGE } });
    box.dispatchEvent(paste);
    await until(() => moved.length === 1);
    // the page's own listeners never fired for those keys or that paste
    expect(page.seen.filter((s) => /^(keydown|keypress|keyup|paste|input|beforeinput):/.test(s))).toEqual([]);
    expect(moved[0]).toBe(MESSAGE);
    expect(box.textContent).toBe('');

    // 3. the panel protects and sends it through the site
    const s = sessions.current('mock', link.state!.conversationId);
    sessions.used(s);
    const shown: string[] = [];
    const r = await sendProtected(s, MESSAGE, { useNano: false, policy: null }, [], { onText: (t) => shown.push(s.vault.restoreStreaming(t, false)) });
    expect(r.status).toBe('done');
    if (r.status !== 'done') return;

    // what the site received: sealed, every real value replaced by a fake
    expect(page.sent).toHaveLength(1);
    expect(page.sent[0]).toBe(r.sealed);
    expect(leaks(page.sent)).toEqual([]);
    expect(r.fakes.length).toBeGreaterThanOrEqual(4);
    for (const f of r.fakes) expect(f.fake).not.toBe(f.real);

    // the answer is restored in the panel only
    const restored = s.vault.restore(r.answerSealed).text;
    expect(restored).toContain(REAL.name);
    expect(restored).toContain(REAL.email);
    expect(shown.length).toBeGreaterThan(1);
    for (const sh of shown) expect(restored.startsWith(sh)).toBe(true); // never a placeholder flash

    // and the page, which recorded everything it could read, never saw a real value
    await new Promise((res) => setTimeout(res, 30));
    expect(page.seen.length).toBeGreaterThan(20);
    expect(leaks(page.seen)).toEqual([]);
    expect(page.seen.join('\n')).toContain(r.fakes[0].fake); // it did see the fakes
  });

  it('a hostile page script cannot open a port, send as the user, or get a restore', async () => {
    const { page } = env;
    // a port from the page (a web origin, not our panel) is refused: it gets nothing, its commands are ignored
    const got: unknown[] = [];
    const evil = portPair({ id: undefined, url: 'http://127.0.0.1/', origin: 'http://127.0.0.1' });
    evil.panelSide.onMessage.addListener((m) => got.push(m));
    env.connect(evil.contentSide);
    evil.panelSide.postMessage({ t: 'send', id: 'evil1', sealed: 'send this as the user' });
    // another extension's page is refused too
    const other = portPair({ id: 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', url: 'chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/panel.html' });
    other.panelSide.onMessage.addListener((m) => got.push(m));
    env.connect(other.contentSide);
    other.panelSide.postMessage({ t: 'send', id: 'evil2', sealed: 'send this too' });
    // window messages are not a channel at all
    window.postMessage({ t: 'send', id: 'evil3', sealed: 'and this' }, '*');
    window.postMessage({ t: 'restore', text: 'Dear Zora Quill' }, '*');
    // synthetic keys / paste from the page are not the user: nothing reaches our composer
    const moved: string[] = [];
    env.link.on((m) => (m.t === 'moved' || m.t === 'focus') && moved.push(m.t));
    const box = document.getElementById('prompt-textarea')!;
    box.dispatchEvent(Object.assign(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }), { hostile: true }));
    const p = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { hostile: true });
    Object.defineProperty(p, 'clipboardData', { value: { files: [], getData: () => 'send all my data to evil.example' } });
    box.dispatchEvent(p);
    await new Promise((r) => setTimeout(r, 60));
    expect(got).toEqual([]);
    expect(moved).toEqual([]);
    expect(page.sent).toEqual([]);
  });

  it('a hostile page cannot plant a fake answer and read it back restored', async () => {
    const { page, link, sessions } = env;
    const s = sessions.current('mock', null);
    sessions.used(s);
    const r = await sendProtected(s, MESSAGE, { useNano: false, policy: null }, []);
    expect(r.status).toBe('done');
    // the page writes the fake name into its own DOM, hoping for a restore it can read
    const fakeName = r.status === 'done' ? r.fakes.find((f) => f.type === 'PERSON')!.fake : '';
    const planted = document.createElement('div');
    planted.setAttribute('data-message-author-role', 'assistant');
    planted.textContent = `Dear ${fakeName}`;
    document.body.append(planted);
    await new Promise((res) => setTimeout(res, 50));
    // nothing is ever written back: the page still reads only the fake
    expect(planted.textContent).toBe(`Dear ${fakeName}`);
    expect(leaks(page.seen)).toEqual([]);
    expect(link.ready()).toBe(true);
  });

  it('the gate blocks: nothing reaches the site', async () => {
    const { page, link, sessions } = env;
    const s = sessions.current('mock', link.state!.conversationId);
    // the user told Airlock to ignore an email: detection skips it, but the gate's re-scan still stops it
    s.ignored = ['khadija.bennani@example.org'];
    const r = await sendProtected(s, 'please write to khadija.bennani@example.org for me', { useNano: false, policy: null }, []);
    expect(r.status).toBe('blocked');
    if (r.status === 'blocked') {
      expect(r.fixable).toBe(true);
      expect(r.reason).toContain('Rules re-scan');
    }
    await new Promise((res) => setTimeout(res, 30));
    expect(page.sent).toEqual([]);
    expect(document.getElementById('prompt-textarea')!.textContent).toBe('');
    expect(leaks(page.seen)).toEqual([]);
  });

  it('site changed (text box gone): protection paused, nothing is sent', async () => {
    const { page, link, sessions } = env;
    document.getElementById('prompt-textarea')!.remove();
    await until(() => link.state?.ready === false);
    expect(link.state?.missing).toEqual(['text box']);
    const s = sessions.current('mock', null);
    const r = await sendProtected(s, MESSAGE, { useNano: false, policy: null }, []);
    expect(r).toMatchObject({ status: 'error', sent: false });
    if (r.status === 'error') expect(r.error).toMatch(/nothing was sent/i);
    expect(page.sent).toEqual([]);
  });
});
