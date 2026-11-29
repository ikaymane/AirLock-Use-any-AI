// @vitest-environment happy-dom
// Every language and script, end to end through the extension's path: the engine seals the planted
// values, the driver writes the sealed text into a site box (RTL, CJK, emoji, combining marks, line
// breaks), reads the answer back, and the panel restores it. Values are synthetic.
import { describe, expect, it } from 'vitest';
import { AirlockSession, type CloudPort } from '../../src/core/pipeline';
import { sendProtected } from '../src/panel/flow';
import { SiteDriver } from '../src/content/driver';
import type { ToPanel } from '../src/protocol';
import { FAST, fakeSite } from './helpers';
import fixture from './fixtures/messages.json';

// the same messages the real-Chrome test sends (e2e/chrome-live.mjs)
const { messages: MESSAGES, planted: PLANTED } = fixture as { messages: Record<string, string>; planted: string[] };

const digits = (s: string) => s.replace(/\D/g, '');
const leaks = (text: string, msg: string) =>
  PLANTED.filter((v) => msg.includes(v)).filter((v) => text.toLowerCase().includes(v.toLowerCase()) || (digits(v).length >= 8 && digits(text).includes(digits(v))));

describe('every language: sealed on the way out, restored on the way back', () => {
  for (const [lang, msg] of Object.entries(MESSAGES)) {
    it(lang, async () => {
      const site = fakeSite('chatgpt', (sent) => `OK. ${sent}`);
      const driver = new SiteDriver(document, site.adapter, FAST);
      // the CloudPort the panel uses, over the real driver and a fake site
      const cloud: CloudPort = {
        configured: () => true,
        model: 'site',
        chat: (_h, sealed) =>
          new Promise((resolve, reject) => {
            void driver.send('m1', sealed, (m: ToPanel) => {
              if (m.t === 'failed') reject(new Error(m.reason));
              if (m.t === 'answer' && m.done) resolve({ text: m.sealed, source: 'site' });
            });
          }),
      };
      const s = new AirlockSession(cloud, false);
      const r = await sendProtected(s, msg, { useNano: false, policy: null }, []);
      expect(r.status, r.status === 'error' ? r.error : r.status === 'blocked' ? r.reason : '').toBe('done');
      if (r.status !== 'done') return;
      expect(site.sent).toHaveLength(1);
      expect(leaks(site.sent[0], msg)).toEqual([]);
      const restored = s.vault.restore(r.answerSealed).text;
      for (const v of PLANTED.filter((v) => msg.includes(v))) expect(restored).toContain(v);
    });
  }
});
