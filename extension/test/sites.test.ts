// @vitest-environment happy-dom
// Site adapters on saved HTML fixtures (structure only, no real conversation content).
import { describe, expect, it } from 'vitest';
import { ADAPTERS, findAll, findFirst, missingParts, resolveSite } from '../src/sites';
import { SiteDriver } from '../src/content/driver';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './helpers';

describe('site adapters', () => {
  for (const a of ADAPTERS) {
    describe(a.label, () => {
      it('finds the text box, the send button and the answers on the saved page', () => {
        document.body.innerHTML = fixture(a.id as 'chatgpt');
        expect(findFirst(document, a.textbox)).not.toBeNull();
        expect(findFirst(document, a.send)).not.toBeNull();
        expect(findAll(document, a.replies).length).toBe(1);
        expect(findFirst(document, a.streaming)).toBeNull();
        expect(missingParts(document, a)).toEqual([]);
      });

      it('reads only the answer text, not the buttons around it', () => {
        document.body.innerHTML = fixture(a.id as 'chatgpt');
        const d = new SiteDriver(document, a);
        const reply = findAll<Element>(document, a.replies)[0];
        expect((d as any).answerText(reply)).toBe('Hi! How can I help?');
      });

      it('site changed (no text box): protection paused', () => {
        document.body.innerHTML = '<main><p>redesigned</p></main>';
        const st = new SiteDriver(document, a).state(true, '/');
        expect(st.ready).toBe(false);
        expect(st.missing).toEqual(['text box']);
      });
    });
  }

  describe('ChatGPT, newer transcript (live, Nov 2026)', () => {
    const a = ADAPTERS[0];
    const load = () => (document.body.innerHTML = readFileSync(join(import.meta.dirname, 'fixtures', 'chatgpt-2026.html'), 'utf8'));
    it('finds the answer and reads only its text', () => {
      load();
      const replies = findAll<Element>(document, a.replies);
      expect(replies).toHaveLength(1);
      expect((new SiteDriver(document, a) as any).answerText(replies[0])).toBe('Hi! How can I help?');
      expect(findFirst(document, a.streaming)).toBeNull();
    });
    it('an answer without data-message-complete is still streaming', () => {
      load();
      document.querySelector('#a1')!.removeAttribute('data-message-complete');
      expect(findFirst(document, a.streaming)).not.toBeNull();
    });
    it('signed-out conversation ids (/uc/<id>)', () => {
      expect(a.conversationId('/uc/6b0c49f9-95e4-83ea-a7b5-055da7063a6e')).toBe('6b0c49f9-95e4-83ea-a7b5-055da7063a6e');
    });
  });

  describe('Claude, newer answer layout (live, Nov 2026)', () => {
    const a = ADAPTERS.find((x) => x.id === 'claude')!;
    const load = () => (document.body.innerHTML = readFileSync(join(import.meta.dirname, 'fixtures', 'claude-2026.html'), 'utf8'));
    it('reads every block in page order, the draft card fields included, and nothing else', () => {
      load();
      const replies = findAll<Element>(document, a.replies);
      expect(replies).toHaveLength(1);
      // the textarea's text is its value: a real page sets it from script, not from markup
      (document.querySelector('textarea') as HTMLTextAreaElement).value = 'Hi Lamia Tazi,\nyour refund to FR00 7307 2549 8185 8716 2133 281 is done.';
      expect((new SiteDriver(document, a) as any).answerText(replies[0])).toBe(
        'Subject: Refund confirmed\n\nHi Lamia Tazi,\nyour refund to FR00 7307 2549 8185 8716 2133 281 is done.\n\nI\'ve drafted the reply above.\n\nWrite to lamia.tazi@example.com if needed.',
      );
      expect(findFirst(document, a.streaming)).toBeNull();
    });
    it('an answer still being written is streaming', () => {
      load();
      document.querySelector('#a1')!.setAttribute('data-is-streaming', 'true');
      expect(findFirst(document, a.streaming)).not.toBeNull();
    });
  });

  // the labels below are what each site shows in other UI languages: the selectors must not need them
  const LABELS = ['Envoyer un message', 'إرسال رسالة', 'メッセージを送信', 'Nachricht senden'];
  for (const label of LABELS)
    it(`Gemini, UI label "${label}": send and stop are found by language-free ids`, () => {
      const g = ADAPTERS[2];
      document.body.innerHTML = `<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea><button jslog="173899;track:generic_click" aria-label="${label}">s</button>`;
      expect(findFirst<HTMLElement>(document, g.send)?.getAttribute('aria-label')).toBe(label);
      expect(findFirst(document, g.streaming)).toBeNull();
      document.body.insertAdjacentHTML('beforeend', `<button jslog="188689;track:generic_click" aria-label="${label} (stop)">x</button>`);
      expect(findFirst(document, g.streaming)).not.toBeNull();
    });
  for (const label of LABELS)
    it(`Claude, UI label "${label}": send is found by its test id`, () => {
      const c = ADAPTERS[1];
      document.body.innerHTML = `<div contenteditable="true" data-testid="chat-input"></div><button data-testid="chat-input-send" aria-label="${label}">s</button>`;
      expect(findFirst<HTMLElement>(document, c.send)?.getAttribute('aria-label')).toBe(label);
    });

  it('no adapter selector depends on a non-English UI label', () => {
    for (const a of ADAPTERS) for (const s of [...a.textbox, ...a.send, ...a.replies, ...(a.replyBody ?? []), ...a.streaming]) expect(s, `${a.id}: ${s}`).toMatch(/^[\x20-\x7e]*$/);
  });

  it('conversation ids come from the path, validated', () => {
    const [gpt, claude, gemini] = ADAPTERS;
    expect(gpt.conversationId('/c/6745ab12-90cd-4e2f-8a11-0b1c2d3e4f50')).toBe('6745ab12-90cd-4e2f-8a11-0b1c2d3e4f50');
    expect(gpt.conversationId('/g/g-abc/c/abcdef123')).toBe('abcdef123');
    expect(gpt.conversationId('/')).toBeNull();
    expect(claude.conversationId('/chat/0f1e2d3c-aaaa-bbbb-cccc-1234567890ab')).toBe('0f1e2d3c-aaaa-bbbb-cccc-1234567890ab');
    expect(claude.conversationId('/new')).toBeNull();
    expect(gemini.conversationId('/app/1a2b3c4d5e6f')).toBe('1a2b3c4d5e6f');
    expect(gemini.conversationId('/app')).toBeNull();
    expect(gpt.conversationId('/c/<script>')).toBeNull();
  });

  it('resolves only the three sites', () => {
    expect(resolveSite('chatgpt.com')?.id).toBe('chatgpt');
    expect(resolveSite('claude.ai')?.id).toBe('claude');
    expect(resolveSite('gemini.google.com')?.id).toBe('gemini');
    expect(resolveSite('evilchatgpt.com')).toBeUndefined();
    expect(resolveSite('localhost')).toBeUndefined();
  });

  it('a selector the engine rejects is skipped, not thrown', () => {
    document.body.innerHTML = '<textarea id="x"></textarea>';
    expect(findFirst(document, [':has(((', '#x'])).not.toBeNull();
  });
});
