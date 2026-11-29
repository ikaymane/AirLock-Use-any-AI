// Fail closed: if detection, sealing or the gate throws, nothing is sent. Never a raw fallback.
import { describe, expect, it, vi } from 'vitest';
import { AirlockSession, type CloudPort } from '../../src/core/pipeline';
import { sendProtected, CHECK_FAILED, hitSpans } from '../src/panel/flow';

const cloud = () => {
  const seen: string[] = [];
  const port: CloudPort = { configured: () => true, model: 'site', chat: async (_h, s) => (seen.push(s), { text: 'ok', source: 'site' }) };
  return { seen, port };
};
const settings = { useNano: false, policy: null };

describe('fail closed', () => {
  it('detection throws: nothing is sent', async () => {
    const c = cloud();
    const s = new AirlockSession(c.port, false);
    vi.spyOn(s, 'prepare').mockRejectedValueOnce(new Error('detector crashed'));
    expect(await sendProtected(s, 'Call Khadija Bennani on +33 6 12 34 56 78', settings, [])).toEqual({ status: 'error', error: CHECK_FAILED, sent: false });
    expect(c.seen).toEqual([]);
  });

  it('sealing throws: nothing is sent', async () => {
    const c = cloud();
    const s = new AirlockSession(c.port, false);
    vi.spyOn(s.vault, 'seal').mockImplementationOnce(() => {
      throw new Error('seal crashed');
    });
    expect((await sendProtected(s, 'Call Khadija Bennani on +33 6 12 34 56 78', settings, [])).status).toBe('error');
    expect(c.seen).toEqual([]);
  });

  it('the site is not ready: the engine refuses before anything leaves', async () => {
    const seen: string[] = [];
    const s = new AirlockSession({ configured: () => false, model: 'site', chat: async (_h, x) => (seen.push(x), { text: '', source: '' }) }, false);
    const r = await sendProtected(s, 'Call Khadija Bennani', settings, []);
    expect(r).toMatchObject({ status: 'error', sent: false });
    expect(seen).toEqual([]);
  });

  it('the site fails after it got the text: the user is told it was sent', async () => {
    const s = new AirlockSession({ configured: () => true, model: 'site', chat: async () => Promise.reject(Object.assign(new Error('No answer found'), { sent: true })) }, false);
    const r = await sendProtected(s, 'hello', settings, []);
    expect(r).toMatchObject({ status: 'error', sent: true });
  });

  it('gate blocked: nothing is sent, and "Protect & send" seals exactly what blocked', async () => {
    const c = cloud();
    const s = new AirlockSession(c.port, false);
    s.ignored = ['k.bennani@example.org'];
    const r = await sendProtected(s, 'mail K.Bennani@example.org and k.bennani@example.org', settings, []);
    expect(r.status).toBe('blocked');
    expect(c.seen).toEqual([]);
    if (r.status !== 'blocked') return;
    const again = await sendProtected(s, 'mail K.Bennani@example.org and k.bennani@example.org', settings, r.manual);
    expect(again.status).toBe('done');
    expect(c.seen[0].toLowerCase()).not.toContain('k.bennani@example.org');
  });

  it('hitSpans finds every occurrence, case-insensitively', () => {
    expect(hitSpans('A b a', [{ value: 'a', type: 'PERSON' }])).toEqual([]);
    expect(hitSpans('Ab x ab', [{ value: 'ab', type: 'PERSON' }])).toEqual([
      { start: 0, end: 2, type: 'PERSON' },
      { start: 5, end: 7, type: 'PERSON' },
    ]);
  });
});
