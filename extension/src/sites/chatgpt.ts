// ChatGPT (chatgpt.com). Prompt box: ProseMirror contenteditable #prompt-textarea.
// Two answer shapes seen on the live site (Nov 2026): the classic [data-message-author-role] turns, and the
// newer transcript (<li data-message-role="assistant" data-message-complete> with a markdown root).
// Checked on the live site (logged out, 29 Nov 2026) and on saved fixtures of both shapes.
import { idAfter, type SiteAdapter } from './types';

export const chatgptAdapter: SiteAdapter = {
  id: 'chatgpt',
  label: 'ChatGPT',
  hosts: ['chatgpt.com', 'chat.openai.com'],
  textbox: ['#prompt-textarea[contenteditable="true"]', 'div#prompt-textarea', '[data-testid="prompt-textarea"]', 'form div[contenteditable="true"]', 'form textarea'],
  send: ['button[data-testid="send-button"]', 'button#composer-submit-button', 'form button[aria-label="Send prompt"]', 'form button[type="submit"]'],
  replies: ['[data-message-author-role="assistant"]', 'li[data-message-role="assistant"]', '[data-message-role="assistant"]'],
  replyBody: ['[data-assistant-markdown-root]', '.markdown', '[class*="markdown"]'],
  streaming: [
    'button[data-testid="stop-button"]',
    'button[aria-label="Stop streaming"]',
    '[data-message-role="assistant"]:not([data-message-complete])',
    '[aria-busy="true"][data-assistant-markdown-root], [data-assistant-markdown-root] [aria-busy="true"]',
  ],
  // /c/<id> signed in, /uc/<id> signed out
  conversationId: (p) => idAfter(p, 'c') ?? idAfter(p, 'uc'),
};
