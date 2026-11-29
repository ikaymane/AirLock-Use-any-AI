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

  it('Gemini in French: send and stop found by their language-free jslog ids (seen live)', () => {
    const g = ADAPTERS[2];
    document.body.innerHTML =
      '<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>' +
      '<button jslog="173899;track:generic_click" aria-label="Envoyer un message">s</button>';
    expect(findFirst<HTMLElement>(document, g.send)?.getAttribute('aria-label')).toBe('Envoyer un message');
    expect(findFirst(document, g.streaming)).toBeNull();
    document.body.insertAdjacentHTML('beforeend', '<button jslog="188689;track:generic_click" aria-label="Interrompre la réponse">x</button>');
    expect(findFirst(document, g.streaming)).not.toBeNull();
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
