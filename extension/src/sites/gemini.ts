// Gemini (gemini.google.com). Prompt box: Quill editor inside <rich-textarea>.
// Selectors: public DOM, Nov 2026. Checked on saved fixtures; re-check on the live site after a redesign.
import { idAfter, type SiteAdapter } from './types';

export const geminiAdapter: SiteAdapter = {
  id: 'gemini',
  label: 'Gemini',
  hosts: ['gemini.google.com'],
  textbox: ['rich-textarea div.ql-editor[contenteditable="true"]', 'div.ql-editor[contenteditable="true"]', 'rich-textarea [contenteditable="true"]'],
  // jslog ids do not depend on the UI language (seen live, 29 Nov 2026: 173899 send, 188689 stop)
  send: ['button.send-button', 'button[jslog^="173899;"]', 'button[aria-label="Send message"]', 'button[aria-label="Envoyer un message"]', 'button[aria-label="Envoyer le message"]'],
  replies: ['model-response', 'message-content'],
  replyBody: ['message-content .markdown', 'message-content', '.model-response-text'],
  streaming: ['button.send-button.stop', 'button[jslog^="188689;"]', 'button[aria-label="Stop response"]', 'button[aria-label="Interrompre la réponse"]', 'button[aria-label="Arrêter la réponse"]'],
  conversationId: (p) => idAfter(p, 'app'),
};
