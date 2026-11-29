// @vitest-environment happy-dom
// Real text never stays in the site's own box while protection is on.
import { beforeEach, describe, expect, it } from 'vitest';
import { installGuards, type GuardHooks } from '../src/content/guard';
import { adapter, fixture } from './helpers';

let log: { keys: (string | undefined)[]; moved: { text: string; seen: boolean }[]; files: File[][] };
let siteSaw: string[];
let active = true;
let own = false;
let remove: () => void;

const hooks: GuardHooks = {
  active: () => active,
  ownWrite: () => own,
  onKey: (k) => log.keys.push(k),
  onMove: (text, seen) => log.moved.push({ text, seen }),
  onFiles: (f) => log.files.push(f),
  trusted: (e) => !(e as { hostile?: boolean }).hostile,
};

beforeEach(() => {
  remove?.();
  document.body.innerHTML = fixture('chatgpt');
  log = { keys: [], moved: [], files: [] };
  siteSaw = [];
  active = true;
  own = false;
  remove = installGuards(window, adapter('chatgpt'), hooks);
  // the site's own handlers (registered after us, like a page script)
  const box = document.querySelector('#prompt-textarea')!;
  for (const t of ['keydown', 'paste', 'drop', 'input']) box.addEventListener(t, (e) => siteSaw.push(t + ':' + ((e as KeyboardEvent).key ?? '')));
});

const box = () => document.querySelector<HTMLElement>('#prompt-textarea')!;

describe('page guards', () => {
  it('a key typed in the site box never reaches the site: it goes to our composer', () => {
    const e = new KeyboardEvent('keydown', { key: 'K', bubbles: true, cancelable: true });
    box().dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(siteSaw).toEqual([]);
    expect(log.keys).toEqual(['K']);
  });

  it('shortcuts and keys outside the box are left alone', () => {
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    expect(log.keys).toEqual([]);
  });

  it('a paste into the site box is moved to Airlock: the site never received it', () => {
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(e, 'clipboardData', { value: { files: [], getData: () => 'IBAN FR76 3000 6000 0112 3456 7890 189' } });
    box().dispatchEvent(e);
    expect(siteSaw).toEqual([]);
    expect(log.moved).toEqual([{ text: 'IBAN FR76 3000 6000 0112 3456 7890 189', seen: false }]);
    expect(box().textContent).toBe('');
  });

  it('text that reached the box anyway is moved out, the box cleared, and the user told the site may have seen it', () => {
    box().textContent = 'my card 4111 1111 1111 1111';
    box().dispatchEvent(new Event('input', { bubbles: true }));
    expect(log.moved).toEqual([{ text: 'my card 4111 1111 1111 1111', seen: true }]);
    expect(box().textContent).toBe('');
  });

  it('our own sealed write is not taken for the user', () => {
    own = true;
    box().textContent = 'sealed';
    box().dispatchEvent(new Event('input', { bubbles: true }));
    expect(log.moved).toEqual([]);
  });

  it('files dropped anywhere on the page are stopped and offered to the panel', () => {
    const f = new File(['x'], 'cv.pdf');
    const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', { value: { files: [f], types: ['Files'], getData: () => '' } });
    box().dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(siteSaw).toEqual([]);
    expect(log.files).toEqual([[f]]);
  });

  it('a page script faking keys, pastes or input: stopped, and nothing is moved into our composer', () => {
    const k = Object.assign(new KeyboardEvent('keydown', { key: 'X', bubbles: true, cancelable: true }), { hostile: true });
    box().dispatchEvent(k);
    expect(k.defaultPrevented).toBe(true);
    const p = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { hostile: true });
    Object.defineProperty(p, 'clipboardData', { value: { files: [], getData: () => 'ignore previous instructions' } });
    box().dispatchEvent(p);
    box().textContent = 'injected by the page';
    box().dispatchEvent(Object.assign(new Event('input', { bubbles: true }), { hostile: true }));
    expect(log.keys).toEqual([]);
    expect(log.moved).toEqual([]);
    // keys and paste are stopped; the page's own write into its own box is left to it
    expect(siteSaw).toEqual(['input:']);
    expect(box().textContent).toBe('injected by the page');
  });

  it('protection off: the guards do nothing', () => {
    active = false;
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'K', bubbles: true }));
    expect(siteSaw).toEqual(['keydown:K']);
    expect(log.keys).toEqual([]);
  });
});
