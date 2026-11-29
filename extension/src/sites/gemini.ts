// Gemini (gemini.google.com). Prompt box: Quill editor inside <rich-textarea>.
// Language-free selectors first: the send and stop buttons carry fixed jslog ids whatever the UI
// language (seen live, 29 Nov 2026: 173899 send, 188689 stop). English labels only as a last fallback.
import { idAfter, type SiteAdapter } from './types';

export const geminiAdapter: SiteAdapter = {
  id: 'gemini',
  label: 'Gemini',
  hosts: ['gemini.google.com'],
  textbox: ['rich-textarea div.ql-editor[contenteditable="true"]', 'div.ql-editor[contenteditable="true"]', 'rich-textarea [contenteditable="true"]'],
  send: ['button[jslog^="173899;"]', 'button.send-button:not(.stop)', 'button[aria-label="Send message"]'],
  replies: ['model-response', 'message-content'],
  replyBody: ['message-content .markdown', 'message-content', '.model-response-text'],
  streaming: ['button[jslog^="188689;"]', 'button.send-button.stop', 'button[aria-label="Stop response"]'],
  conversationId: (p) => idAfter(p, 'app'),
};
