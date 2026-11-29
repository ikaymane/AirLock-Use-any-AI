// Claude (claude.ai). Prompt box: tiptap / ProseMirror contenteditable (data-testid="chat-input").
// Language-free selectors first (test ids, data attributes); English labels only as a last fallback.
// Checked live, signed in, 29 Nov 2026.
import { idAfter, type SiteAdapter } from './types';

export const claudeAdapter: SiteAdapter = {
  id: 'claude',
  label: 'Claude',
  hosts: ['claude.ai'],
  textbox: ['div[contenteditable="true"][data-testid="chat-input"]', 'fieldset div.ProseMirror[contenteditable="true"]', 'fieldset div[contenteditable="true"]', 'div.ProseMirror[contenteditable="true"]'],
  send: ['button[data-testid="chat-input-send"]', 'fieldset button[type="submit"]', 'button[aria-label="Send message"]'],
  replies: ['[data-testid="assistant-message"]', '[data-is-streaming]', '.font-claude-response', '.font-claude-message'],
  // an answer is several prose blocks between status rows, plus cards (an email draft keeps its
  // subject in an input and its body in a textarea): all of them, in page order
  replyBody: [
    '.standard-markdown, .progressive-markdown, input[data-copy-as-text], textarea[data-copy-as-text]',
    '.font-claude-response',
    '.font-claude-message',
  ],
  streaming: ['[data-is-streaming="true"]', 'button[data-testid="chat-input-stop"]', 'button[data-testid="stop-button"]', 'button[aria-label="Stop response"]'],
  conversationId: (p) => idAfter(p, 'chat'),
};
