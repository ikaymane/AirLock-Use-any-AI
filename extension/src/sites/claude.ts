// Claude (claude.ai). Prompt box: ProseMirror contenteditable inside the composer fieldset.
// Selectors: public DOM, Nov 2026. Checked on saved fixtures; re-check on the live site after a redesign.
import { idAfter, type SiteAdapter } from './types';

export const claudeAdapter: SiteAdapter = {
  id: 'claude',
  label: 'Claude',
  hosts: ['claude.ai'],
  textbox: ['div[contenteditable="true"][data-testid="chat-input"]', 'fieldset div.ProseMirror[contenteditable="true"]', 'fieldset div[contenteditable="true"]', 'div.ProseMirror[contenteditable="true"]'],
  // test ids do not depend on the UI language (seen live, 29 Nov 2026: chat-input-send, "Envoyer le message")
  send: ['button[data-testid="chat-input-send"]', 'button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[aria-label="Envoyer le message"]', 'fieldset button[type="submit"]'],
  replies: ['[data-is-streaming]', '.font-claude-response', '.font-claude-message'],
  replyBody: ['.font-claude-response', '.font-claude-message', '.standard-markdown', '.progressive-markdown'],
  streaming: ['[data-is-streaming="true"]', 'button[data-testid="chat-input-stop"]', 'button[aria-label="Stop response"]', 'button[aria-label="Stop Response"]', 'button[aria-label="Arrêter la réponse"]'],
  conversationId: (p) => idAfter(p, 'chat'),
};
