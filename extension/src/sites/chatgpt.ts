// ChatGPT (chatgpt.com). Prompt box: ProseMirror contenteditable #prompt-textarea.
// Selectors: public DOM, Nov 2026. Checked on saved fixtures; re-check on the live site after a redesign.
import { idAfter, type SiteAdapter } from './types';

export const chatgptAdapter: SiteAdapter = {
  id: 'chatgpt',
  label: 'ChatGPT',
  hosts: ['chatgpt.com', 'chat.openai.com'],
  textbox: ['#prompt-textarea[contenteditable="true"]', 'div#prompt-textarea', '[data-testid="prompt-textarea"]', 'form div[contenteditable="true"]', 'form textarea'],
  send: ['button[data-testid="send-button"]', 'button#composer-submit-button', 'form button[aria-label="Send prompt"]', 'form button[type="submit"]'],
  replies: ['[data-message-author-role="assistant"]'],
  replyBody: ['.markdown', '[class*="markdown"]'],
  streaming: ['button[data-testid="stop-button"]', 'button[aria-label="Stop streaming"]'],
  conversationId: (p) => idAfter(p, 'c'),
};
