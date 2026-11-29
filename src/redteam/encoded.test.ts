// Encoded data the cloud model could read back: none of it may leave readable, and every text restores exactly.
import { describe, expect, it } from 'vitest';
import { AirlockSession } from '../core/pipeline';
import { decodedViews, decodeEscapes, findBlobs } from '../core/detect/decode';
import { detectSync } from '../core/detect';
import { runGate } from '../core/gate';
import { Vault } from '../core/vault';

const cloud: any = { configured: () => true, model: 'm', chat: async () => ({}) };
const PII = 'Client Odile Marchand, odile.marchand@example.net, +33 6 61 23 45 67, IBAN FR76 3000 6000 0112 3456 7890 189';
const MAIL = 'odile.marchand@example.net';
const codes = (s: string, f: (c: number) => string, sep = '') => [...s].map((c) => f(c.charCodeAt(0))).join(sep);
const utf8 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const b64 = btoa(PII);

const CASES: Record<string, string> = {
  base64: b64,
  'base64 over several lines': b64.replace(/(.{60})/g, '$1\n'),
  'base64 email body': btoa(PII.repeat(6)).replace(/(.{76})/g, '$1\r\n'),
  base64url: utf8('»»»' + PII).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''),
  'base64 of accents': utf8('Née Élodie Lefèvre, ' + MAIL),
  'base64 of a name only': btoa('Patient: Odile Marchand'),
  'base64 of UTF-16': btoa([...MAIL].map((x) => x + '\0').join('')),
  'base64 twice': btoa(b64),
  'data URI': 'data:text/plain;base64,' + b64,
  base32: 'N5SGS3DFFZWWC4TDNBQW4ZCAMV4GC3LQNRSS43TFOQ======',
  hex: codes(PII, (c) => c.toString(16)),
  'hex with spaces': codes(MAIL, (c) => c.toString(16), ' '),
  'hex escapes': codes(MAIL, (c) => '\\x' + c.toString(16)),
  '0x bytes': codes(MAIL, (c) => '0x' + c.toString(16), ', '),
  'character codes': codes(MAIL, String, ' '),
  binary: codes(MAIL, (c) => c.toString(2).padStart(8, '0'), ' '),
  'URL-encoded': 'https://x.test/?q=' + encodeURIComponent(MAIL),
  'URL-encoded, no link': 'mail odile.marchand%40example.net',
  'every letter URL-encoded': codes(MAIL, (c) => '%' + c.toString(16)),
  'JSON escapes': '{"email":"odile.marchand\\u0040example.net","n":"Odile\\u0020Marchand"}',
  'JSON every letter': `{"m":"${codes(MAIL, (c) => '\\u' + c.toString(16).padStart(4, '0'))}"}`,
  'name after a JSON line break': '{"t":"Dear\\nOdile Marchand\\twrote"}',
  'HTML entities': 'odile.marchand&#64;example.net &#79;dile Marchand',
  'HTML hex entities': 'odile.marchand&#x40;example.net',
  'HTML named entities': 'odile.marchand&commat;example&period;net',
  'all HTML entities': codes(MAIL, (c) => `&#${c};`),
  'quoted-printable': 'mail odile.marchand=40example.net and =C3=89lodie Lef=C3=A8vre',
  'quoted-printable soft break': 'mail odile.mar=\nchand@exam=\r\nple.net',
  'spaced letters': 'o d i l e . m a r c h a n d @ e x a m p l e . n e t',
  'letter-spaced title': 'C O N T R A C T   O D I L E   M A R C H A N D',
};

/** Everything an attentive reader of `s` could get out of it. */
const readable = (s: string) => [s, ...decodedViews(s)].join('\n');

describe('encoded personal data', () => {
  it.each(Object.entries(CASES))('%s', async (_name, text) => {
    for (const t of [text, `Please read this: ${text} Thanks.`]) {
      const s = new AirlockSession(cloud, false);
      const p = await s.prepare(t, { useNano: false, policy: null });
      const seen = readable(p.sealed).toLowerCase();
      for (const real of ['odile.marchand@', 'odile marchand', 'élodie lefèvre', 'fr76 3000']) expect(seen, p.sealed).not.toContain(real);
      expect(p.gate.passed, p.sealed).toBe(true);
      if (!t.includes('https')) expect(s.vault.restore(p.sealed).text).toBe(t);
    }
  });

  it('a long block nothing can read (a picture, an archive) does not leave', async () => {
    const photo = btoa(Array.from({ length: 900 }, (_, i) => String.fromCharCode((i * 7919 + (i >> 3) * 31) % 256)).join(''));
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(`Photo: ${photo}`, { useNano: false, policy: null });
    expect(p.sealed).not.toContain(photo.slice(40, 80));
    expect(s.vault.restore(p.sealed).text).toBe(`Photo: ${photo}`);
    const q = await new AirlockSession(cloud, false).prepare(`<img src="data:image/jpeg;base64,${photo}">`, { useNano: false, policy: null });
    expect(q.sealed).not.toContain(photo.slice(40, 80));
  });

  it('gate: a known value that comes back encoded blocks the message', async () => {
    const v = new Vault();
    v.seal('Zorvanne Quillebeuf', [{ start: 0, end: 19, type: 'PERSON', value: 'Zorvanne Quillebeuf', source: 'manual', confidence: 1 }]);
    for (const t of [btoa('it is Zorvanne Quillebeuf here'), 'Zorvanne&#32;Quillebeuf', 'Zorvanne%20Quillebeuf', 'Zorvanne\\u0020Quillebeuf'])
      expect((await runGate(t, v, { useNano: false, policy: null })).passed, t).toBe(false);
  });

  it('ordinary text is left alone', () => {
    const plain = [
      'Solve x=42 and y=3A for me, 50%20 off?', 'C:\\new\\temp\\readme.txt', 'Tom & Jerry &amp; co', 'a b c', '1 2 3 4 5 6 7 8 9 10', 'if (a && b) return a;',
      'git commit 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432 ok', 'The regex \\d+\\s*\\w matches', 'color: #ff00aa; width: 50%;', 'scores 65 72 80 90 77 68 71 99 82',
      'SGVsbG8gd29ybGQsIGhvdyBhcmUgeW91IHRvZGF5Pw==', 'supercalifragilisticexpialidocious', 'https://example.org/a/b/c/d?x=%20y',
    ];
    for (const t of plain) expect(detectSync(t, { policy: null }).filter((x) => x.type === 'SECRET').map((x) => x.value), t).toEqual([]);
  });

  it('maps every decoded character back', () => {
    const t = 'a&#64;b\\u00e9%C3%A9=40';
    const d = decodeEscapes(t)!;
    expect(d.text).toBe('a@béé@');
    expect(d.start.map((s, i) => t.slice(s, d.end[i]))).toEqual(['a', '&#64;', 'b', '\\u00e9', '%C3%A9', '=40']);
    expect(decodeEscapes('nothing here')).toBeNull();
    expect(findBlobs('hello world')).toEqual([]);
  });

  it('bombs stay linear', { timeout: 60_000 }, () => {
    const n = 100_000;
    const bombs = [
      '&#'.repeat(n), '&amp;'.repeat(n / 4), '%41'.repeat(n / 2), '=40'.repeat(n / 2), '=\n'.repeat(n), '\\u0041'.repeat(n / 4), 'a '.repeat(n), 'a  '.repeat(n), '\\n'.repeat(n), 'A'.repeat(n * 2),
      'A1b'.repeat(n / 2), ('Ab1+'.repeat(15) + '\n').repeat(3000), '4f '.repeat(n / 2), '0x4f,'.repeat(n / 4), '\\x4f'.repeat(n / 4), '111 '.repeat(n / 2), '01000001 '.repeat(n / 8),
      'ABCDEFGH'.repeat(n / 8), '-'.repeat(n), '_='.repeat(n), btoa(btoa(btoa(btoa('x'.repeat(20_000))))),
    ];
    for (const t of bombs) {
      const t0 = performance.now();
      detectSync(t, { policy: null });
      const t1 = performance.now();
      decodedViews(t);
      expect([t.slice(0, 12), Math.round(t1 - t0), Math.round(performance.now() - t1)], t.slice(0, 12)).toSatisfy((x: any) => x[1] < 2500 && x[2] < 1500);
    }
  });
});
