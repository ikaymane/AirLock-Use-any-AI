// The message protocol: strict parsing both ways, sender checks, the file hand-off nonce.
import { describe, expect, it } from 'vitest';
import { isPanelSender, parseFileDrop, parseToContent, parseToPanel } from '../src/protocol';

const EXT = 'abcdefghijklmnopabcdefghijklmnop';
const PANEL = `chrome-extension://${EXT}/panel.html`;

describe('protocol', () => {
  it('parses what the panel may ask, and nothing else', () => {
    expect(parseToContent({ t: 'send', id: 'a-1', sealed: 'hi' })).toEqual({ t: 'send', id: 'a-1', sealed: 'hi' });
    expect(parseToContent({ t: 'send', id: 'a-1', sealed: '   ' })).toBeNull();
    expect(parseToContent({ t: 'send', id: '<x>', sealed: 'hi' })).toBeNull();
    expect(parseToContent({ t: 'send', id: 'a', sealed: 'x'.repeat(600_000) })).toBeNull();
    expect(parseToContent({ t: 'restore', text: 'x' })).toBeNull();
    expect(parseToContent({ t: 'nonce', nonce: 'short' })).toBeNull();
    expect(parseToContent('send')).toBeNull();
    expect(parseToContent(null)).toBeNull();
    expect(parseToContent({ t: 'panel', open: 'yes' })).toBeNull();
  });

  it('parses what the content script may report, and nothing else', () => {
    expect(parseToPanel({ t: 'state', site: 'chatgpt', label: 'ChatGPT', conversationId: 'abc123def', ready: true, missing: [], enabled: true })).toMatchObject({ t: 'state', site: 'chatgpt' });
    expect(parseToPanel({ t: 'state', site: 'evil', label: 'x', conversationId: null, ready: true, missing: [], enabled: true })).toBeNull();
    expect(parseToPanel({ t: 'state', site: 'chatgpt', label: 'x', conversationId: '../../x', ready: true, missing: [], enabled: true })).toBeNull();
    expect(parseToPanel({ t: 'answer', id: 'a', sealed: 'x', done: 'no' })).toBeNull();
    expect(parseToPanel({ t: 'focus', key: 'ab' })).toBeNull();
    expect(parseToPanel({ t: 'focus', key: 'é' })).toEqual({ t: 'focus', key: 'é' });
    expect(parseToPanel({ t: 'vault' })).toBeNull();
  });

  it('accepts a port only from our own panel page', () => {
    expect(isPanelSender({ id: EXT, url: PANEL, origin: `chrome-extension://${EXT}` }, EXT, PANEL)).toBe(true);
    expect(isPanelSender({ id: EXT, url: PANEL + '?x=1' }, EXT, PANEL)).toBe(true);
    expect(isPanelSender({ id: EXT, url: `chrome-extension://${EXT}/options.html` }, EXT, PANEL)).toBe(false);
    expect(isPanelSender({ id: 'other', url: PANEL }, EXT, PANEL)).toBe(false);
    expect(isPanelSender({ id: EXT, url: 'https://chatgpt.com/', origin: 'https://chatgpt.com' }, EXT, PANEL)).toBe(false);
    expect(isPanelSender({ id: EXT, url: PANEL + 'x' }, EXT, PANEL)).toBe(false);
    expect(isPanelSender(undefined, EXT, PANEL)).toBe(false);
  });

  it('files are taken only with the nonce the content script was given', () => {
    const f = new File(['a'], 'a.txt');
    const nonce = '0123456789abcdef0123';
    expect(parseFileDrop({ airlock: 'files', nonce, files: [f] }, nonce)).toEqual([f]);
    expect(parseFileDrop({ airlock: 'files', nonce: 'guess', files: [f] }, nonce)).toBeNull();
    expect(parseFileDrop({ airlock: 'files', nonce, files: [f] }, null)).toBeNull();
    expect(parseFileDrop({ airlock: 'files', nonce, files: ['not a file'] }, nonce)).toBeNull();
  });
});
