// The panel's link to the site: Stop at every moment, and what the user is told about it.
import { describe, expect, it } from 'vitest';
import { AirlockSession } from '../../src/core/pipeline';
import { STOPPED_SENT, STOPPED_UNSENT, sendProtected } from '../src/panel/flow';
import { SiteLink, type PanelPort } from '../src/panel/link';

/** A link to a fake content script that records what it is asked to send. */
function linked() {
  const posted: { t: string; id?: string }[] = [];
  let deliver: (m: unknown) => void = () => {};
  const port: PanelPort = {
    postMessage: (m) => posted.push(m as { t: string; id?: string }),
    onMessage: { addListener: (cb) => (deliver = cb) },
    onDisconnect: { addListener: () => {} },
  };
  const link = new SiteLink(port);
  deliver({ t: 'state', site: 'chatgpt', label: 'ChatGPT', conversationId: null, ready: true, missing: [], enabled: true });
  return { link, posted, deliver: (m: unknown) => deliver(m) };
}
const MSG = 'Email Khadija Bennani at khadija.bennani@example.org about her refund.';
const settings = { useNano: false, policy: null };

describe('SiteLink and Stop', () => {
  it('Stop pressed while checking: the message never leaves, and the user is told so', async () => {
    const { link, posted } = linked();
    const ac = new AbortController();
    ac.abort();
    const r = await sendProtected(new AirlockSession(link.cloud(), false), MSG, settings, [], { signal: ac.signal, onText: () => {} });
    expect(r).toEqual({ status: 'error', error: STOPPED_UNSENT, sent: false });
    expect(posted.filter((m) => m.t === 'send')).toEqual([]);
  });

  it('an already-stopped ask is refused without posting anything', async () => {
    const { link, posted } = linked();
    const ac = new AbortController();
    ac.abort();
    await expect(link.ask('sealed', undefined, ac.signal)).rejects.toMatchObject({ name: 'AbortError', sent: false });
    expect(posted).toEqual([]);
  });

  it('Stop after the site got the message: the user is told it had already left', async () => {
    const { link, posted, deliver } = linked();
    const ac = new AbortController();
    const s = new AirlockSession(link.cloud(), false);
    const r = sendProtected(s, MSG, settings, [], { signal: ac.signal, onText: () => {} });
    await new Promise((res) => setTimeout(res, 20));
    const send = posted.find((m) => m.t === 'send')!;
    deliver({ t: 'sent', id: send.id });
    ac.abort();
    expect(await r).toEqual({ status: 'error', error: STOPPED_SENT, sent: true });
    expect(posted.some((m) => m.t === 'stop' && m.id === send.id)).toBe(true);
  });

  it('a paused site is refused with its own message, not a Firebase setup message', async () => {
    const { link, deliver } = linked();
    deliver({ t: 'state', site: 'chatgpt', label: 'ChatGPT', conversationId: null, ready: false, missing: ['text box'], enabled: true });
    const r = await sendProtected(new AirlockSession(link.cloud(), false), MSG, settings, [], { onText: () => {} });
    expect(r).toMatchObject({ status: 'error', sent: false });
    if (r.status === 'error') {
      expect(r.error).toMatch(/Protection paused/);
      expect(r.error).not.toMatch(/Firebase|\.env/);
    }
  });
});
