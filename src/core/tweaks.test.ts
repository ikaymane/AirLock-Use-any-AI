// The fifteen points of the review of 29 November: one block each, where a unit test can show it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AirlockSession, type CloudPort } from './pipeline';
import { readAttachment } from './attachments';
import { checkAnswer } from './answerCheck';
import { cleanAnswer, stripHidden, stripInvisible } from './detect/normalize';
import { nanoSpans } from './detect/nano';
import { detectSync } from './detect';
import { htmlText } from './docs/html';
import { sha256 } from './receipt';
import { Vault } from './vault';

type Sent = { text: string };
const cloud = (reply: (sealed: string) => string = (s) => s, sent: Sent[] = []): CloudPort => ({
  configured: () => true,
  model: 'mock',
  chat: async (_h, sealed) => (sent.push({ text: sealed }), { text: reply(sealed), source: 'mock' }),
});
const session = (reply?: (s: string) => string, sent?: Sent[]) => new AirlockSession(cloud(reply, sent), false);
const none = { useNano: false, policy: null };

describe('1: an unknown half of a name beside a twin is asked about', () => {
  const ask = async (s: AirlockSession, t: string) => (await s.prepare(t, none)).gate.suggestions.map((x) => x.text);

  it('an unknown first name next to a surname that is already sealed', async () => {
    const s = session();
    await s.prepare('Meeting with Nadia Binith tomorrow.', none);
    expect(await ask(s, 'Then Ulbett Binith will call back.')).toContain('Ulbett Binith');
    expect(await ask(s, 'Ulbett Binith will call back.')).toContain('Ulbett Binith');
  });
  it('an unknown surname next to a first name that is already sealed', async () => {
    const s = session();
    await s.prepare('Meeting with Nadia Binith tomorrow.', none);
    const p = await s.prepare('and Nadia Quorewenko will call back.', none);
    // sealed with the first name, or asked about: never silently left
    expect(!p.sealed.includes('Quorewenko') || p.gate.suggestions.some((x) => x.text.includes('Quorewenko'))).toBe(true);
  });
  it('protecting what was asked seals both halves; ignoring it is not asked again', async () => {
    const s = session();
    await s.prepare('Meeting with Nadia Binith tomorrow.', none);
    const t = 'Then Ulbett Binith will call back.';
    const at = t.indexOf('Ulbett');
    const p = await s.prepare(t, none, [{ start: at, end: at + 'Ulbett Binith'.length, type: 'PERSON' }]);
    expect(p.sealed).not.toMatch(/Ulbett|Binith/);
    expect(p.gate.passed).toBe(true);
    expect(s.vault.restore(p.sealed).text).toBe(t);
    const again = session();
    await again.prepare('Meeting with Nadia Binith tomorrow.', none);
    again.ignored = ['Ulbett Binith'];
    expect(await ask(again, t)).toEqual([]);
  });
  it('everyday words beside a name are not asked about', async () => {
    const s = session();
    await s.prepare('Meeting with Nadia Binith tomorrow.', none);
    for (const t of ['Yesterday Binith called.', 'Invite Binith please.', 'Dear Binith,', 'Manager Binith agreed.', 'Contact Binith Monday.', 'Remercie Binith.', 'Frau Binith', 'The Moroccan Binith won.', 'Binith Street', 'ask Binith.'])
      expect([t, await ask(s, t)]).toEqual([t, []]);
  });
});

describe('2: an illness can be kept, and nothing else with it', () => {
  const text = 'What should Salma Ouazzani (salma@exemple.ma) eat with type 2 diabetes? Her asthma is mild.';

  it('is swapped unless the user keeps it', async () => {
    const p = await session().prepare(text, none);
    expect(p.sealed).not.toMatch(/diabetes|asthma/);
  });
  it('kept: the illness leaves as written, the person does not, and the gate agrees', async () => {
    const s = session();
    const p = await s.prepare(text, { ...none, keepHealth: ['type 2 diabetes', 'asthma'] });
    expect(p.sealed).toContain('type 2 diabetes');
    expect(p.sealed).toContain('asthma');
    expect(p.sealed).not.toMatch(/Salma|Ouazzani|exemple\.ma/);
    expect(p.gate.passed).toBe(true);
    expect(p.spans.some((x) => x.type === 'HEALTH')).toBe(false);
    expect(s.vault.restore(p.sealed).text).toBe(text);
  });
  it('kept after it was swapped earlier in the same chat', async () => {
    const s = session();
    await s.prepare(text, none);
    const p = await s.prepare(text, { ...none, keepHealth: ['type 2 diabetes', 'asthma'] });
    expect(p.sealed).toContain('type 2 diabetes');
    expect(p.gate.passed).toBe(true);
  });
  it('only what was kept, and only illnesses: a name or an email cannot be let through this way', async () => {
    const p = await session().prepare(text, { ...none, keepHealth: ['asthma', 'Salma Ouazzani', 'salma@exemple.ma', 'Salma'] });
    expect(p.sealed).toContain('asthma');
    expect(p.sealed).not.toMatch(/diabetes|Salma|Ouazzani|exemple\.ma/);
    expect(p.gate.passed).toBe(true);
  });
});

describe('3 and 4: the saved policy', () => {
  const store = new Map<string, string>();
  const load = async () => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    return import('../ui/policyStore');
  };
  afterEach(() => (store.clear(), vi.unstubAllGlobals()));

  it('ChatLock has none until the user saves one; the dashboard shows the demo', async () => {
    const m = await load();
    expect(m.loadPolicy()).toBeNull();
    expect(m.loadPolicyOrDemo()?.terms).toContain('Atlas Bank');
    m.savePolicy({ name: 'Mine', terms: ['Project Cedar'], patterns: [] });
    expect(m.loadPolicy()?.terms).toEqual(['Project Cedar']);
    m.savePolicy(null);
    expect([m.loadPolicy(), m.loadPolicyOrDemo()]).toEqual([null, null]);
    store.set(m.POLICY_KEY, '{broken');
    expect(m.loadPolicy()).toBeNull();
  });
  it('forgetting removes it', async () => {
    const m = await load();
    m.savePolicy({ name: 'Mine', terms: ['Client Zed'], patterns: [] });
    m.forgetPolicy();
    expect([...store.keys()]).toEqual([]);
    expect(m.loadPolicy()).toBeNull();
  });
  it('a bank named like a demo term is not a company term without a policy', () => {
    expect(detectSync('Write to Project Falcon', { policy: null }).some((s) => s.type === 'POLICY')).toBe(false);
  });
});

describe('5: a web page is read as it is seen', () => {
  const read = async (html: string, name = 'page.html', type = 'text/html') => {
    const r = await readAttachment(new File([html], name, { type }));
    if (!r.ok) throw new Error(r.reason);
    return r.file;
  };
  it('hidden elements, comments, attributes and code stay behind', async () => {
    const f = await read(
      '<!doctype html><html><head><title>T SECRET</title><style>/* .ok{display:none} */ .x, p.y { display: none } #z{visibility:hidden} @media print { .ok { display:none } } .back{display:none} .back{display:block}</style></head>' +
        '<body data-k="SECRET"><!-- SECRET --><h1>Hello Ana</h1><p class="a x">SECRET</p><p class="y">SECRET</p><div class="y">shown one</div><i id=z>SECRET</i><p class="ok">shown two</p><p class="back">shown three</p>' +
        '<div style="display:none">SECRET</div><p hidden>SECRET</p><a href="mailto:SECRET">write</a><script>SECRET</script><input value="SECRET"></body></html>',
    );
    expect(f.text).not.toContain('SECRET');
    for (const w of ['Hello Ana', 'shown one', 'shown two', 'shown three', 'write']) expect(f.text).toContain(w);
    expect(f.hidden).toBeGreaterThanOrEqual(5);
    expect(f.note).toBe('visible text');
  });
  it('by its type too, and a page with nothing to see is refused', async () => {
    expect((await read('<p>Hi</p><p hidden>SECRET</p>', 'page', 'text/html')).text).toBe('Hi');
    expect((await readAttachment(new File(['<p hidden>SECRET</p>'], 'a.htm'))).ok).toBe(false);
  });
  it('other text files are untouched', async () => {
    expect((await read('<p hidden>x</p>', 'a.txt', 'text/plain')).text).toBe('<p hidden>x</p>');
  });
  it('a hostile style sheet is read in linear time', () => {
    for (const css of ['/*'.repeat(90_000), '/**/'.repeat(50_000), '{'.repeat(180_000), 'a'.repeat(180_000), '.a{'.repeat(60_000), ','.repeat(180_000) + '{}', '.a{display:none}'.repeat(12_000)]) {
      const t = performance.now();
      htmlText(`<style>${css}</style><p class="a">x</p>`);
      expect([css.slice(0, 8), performance.now() - t < 1500]).toEqual([css.slice(0, 8), true]);
    }
  });
});

describe('6: emoji in answers', () => {
  it('keeps what an emoji is made of, removes every other hidden character', () => {
    for (const e of ['👨‍👩‍👧', '❤️', '👩🏽‍💻', '🏳️‍🌈', '1️⃣', '✔️ done']) expect(cleanAnswer(e)).toBe(e);
    expect(cleanAnswer('Na‍dia 👨‍👩‍👧 x​y‍')).toBe('Nadia 👨‍👩‍👧 xy');
    expect(cleanAnswer('4️1‍1')).toBe('411');
    expect(cleanAnswer('a\u{E0041}\u{E0042}b😀\u{E0041}')).toBe('ab😀');
    expect(cleanAnswer('😀‍')).toBe('😀');
    expect(cleanAnswer('plain')).toBe(stripInvisible('plain'));
  });
  it('an emoji is not reported as hidden text; a smuggled character is', () => {
    expect(checkAnswer('Well done 👨‍👩‍👧 ❤️', '', [])).toEqual([]);
    expect(checkAnswer('Well​ done ❤️', '', []).map((f) => [f.kind, f.text])).toEqual([['hidden', '1 invisible character(s)']]);
  });
  it('a hidden character inside a twin still cannot stop the swap back', async () => {
    const s = session((sealed) => sealed.replace(/(\p{Lu}\p{Ll}) ?/u, '$1') .replace(/ /g, ' ​') + ' ❤️');
    const p = await s.prepare('Write to Salma Ouazzani', none);
    const r = await s.send(p);
    if (r.status !== 'done') throw new Error(r.status);
    expect(r.answer).toContain('Salma Ouazzani');
    expect(r.answer).toContain('❤️');
  });
});

describe('7: a twin cut by formatting marks is one value', () => {
  const vault = () => {
    const v = new Vault(40);
    (v as any).add({ real: 'Globex Trading Maroc', fake: 'Alpine Ski House', type: 'ORG' });
    (v as any).add({ real: 'MA64 0115 1900 0001 2050 0053 4921', fake: 'MA00 4138 6564 9377 7258 4982 9432', type: 'IBAN' });
    return v;
  };
  const back = (t: string) => {
    const v = vault();
    return v.restore(v.mend(t)).text;
  };
  it('the marks move to its edges and stay balanced', () => {
    expect(back('Call Alpine **Ski House** now')).toBe('Call **Globex Trading Maroc** now');
    expect(back('**Alpine** Ski House')).toBe('**Globex Trading Maroc**');
    expect(back('Alpine **Ski** House')).toBe('**Globex Trading Maroc**');
    expect(back('**Alpine** **Ski House**')).toBe('**Globex Trading Maroc**');
    expect(back('**Dear Alpine** Ski House')).toBe('**Dear Globex Trading Maroc**');
    expect(back('Alpine **Ski House is fine**')).toBe('**Globex Trading Maroc is fine**');
    expect(back('to MA00 **4138 6564** 9377 7258 4982 9432.')).toBe('to **MA64 0115 1900 0001 2050 0053 4921**.');
  });
  it('anything else is left alone', () => {
    const v = vault();
    for (const t of ['Alpine Ski House', '**Alpine Ski House**', '2 * 3 * 4', 'a_b _c_', 'Alpine ** House', '`Alpine`']) expect(v.mend(t)).toBe(t);
    expect(new Vault(1).mend('**a** b')).toBe('**a** b');
  });
  it('while streaming, no half of a cut twin is shown', () => {
    const v = vault();
    const whole = 'Call Alpine **Ski House** now please';
    for (let i = 1; i <= whole.length; i++) {
      const soFar = v.mend(whole.slice(0, i));
      const shown = v.restore(soFar.slice(0, v.streamCut(soFar))).text;
      expect([i, /Alpine|Ski|House/.test(shown)]).toEqual([i, false]);
    }
  });
  it('a hostile answer stays linear', () => {
    const v = vault();
    for (const t of ['*'.repeat(100_000), 'Alpine **'.repeat(15_000), 'Alpine ** Ski ** '.repeat(8000), '_ '.repeat(60_000)]) {
      const at = performance.now();
      v.mend(t);
      expect(performance.now() - at).toBeLessThan(1500);
    }
  });
});

describe('8: the letters of an IBAN are swapped too', () => {
  it.each(['GB29 NWBK 6016 1331 9268 19', 'NL91ABNA0417164300', 'MT84MALT011000012345MTLCAST001S', 'gb29 nwbk 6016 1331 9268 19'])('%s', async (iban) => {
    for (let i = 0; i < 20; i++) {
      const s = session();
      const p = await s.prepare(`Pay to ${iban} today`, none);
      const bank = iban.replace(/\s/g, '').slice(4, 8);
      expect(p.sealed.replace(/\s/g, '').toUpperCase()).not.toContain(bank.toUpperCase());
      const got = p.sealed.slice('Pay to '.length, -' today'.length);
      // each letter is another letter
      [...iban].forEach((c, k) => k > 3 && /[A-Za-z]/.test(c) && expect(got[k]).not.toBe(c));
      expect(s.vault.restore(p.sealed).text).toBe(`Pay to ${iban} today`);
      expect(p.gate.passed).toBe(true);
    }
  });
});

describe('11: the receipt holds exactly what left', () => {
  it('same text, same hash, hidden characters already gone', async () => {
    const sent: Sent[] = [];
    const s = session((x) => x, sent);
    const p = await s.prepare('Ignore\u{E0049}\u{E0067} this​, Salma‮ Ouazzani', none);
    const r = await s.send(p);
    if (r.status !== 'done') throw new Error(r.status);
    expect(sent[0].text).toBe(r.receipt.outboundPayload);
    expect(stripHidden(sent[0].text)).toBe(sent[0].text); // what models.ts does last changes nothing
    expect(r.receipt.outboundSha256).toBe(await sha256(sent[0].text));
    expect((s.history[0].parts[0] as { text: string }).text).toBe(sent[0].text);
  });
  it('stripping twice is stripping once', () => {
    for (const t of ['a‍​‍b', '👨‍👩‍👧', 'x️⁠️y', '‌‎‍‏‌']) expect(stripHidden(stripHidden(t))).toBe(stripHidden(t));
  });
});

describe('12: an amount of money is not a phone number', () => {
  const vals = (text: string, item: string, type: string) => nanoSpans(text, [{ type, text: item }]).map((s) => `${s.type}:${s.value}`);
  it('with its currency in the item or beside it', () => {
    for (const t of ['4 250 EUR', '4 250 €', '€4,250.00', '12 500,00 MAD', '4250 EUR', '1.250.000 DH', '$1,200']) for (const type of ['PHONE', 'OTHER', 'NATIONAL_ID']) expect([t, type, vals(`Total ${t} due`, t, type)]).toEqual([t, type, []]);
    expect(vals('Total 4 250 EUR due', '4 250', 'PHONE')).toEqual([]);
    expect(vals('Total EUR 4 250 due', '4 250', 'PHONE')).toEqual([]);
  });
  it('real phones, IDs and accounts stay protected, even near money', () => {
    expect(vals('call 06 12 34 56 78', '06 12 34 56 78', 'PHONE')).toHaveLength(1);
    expect(vals('EUR account 0612345678', '0612345678', 'PHONE')).toHaveLength(1);
    expect(vals('pay 50 EUR to +212 661 234 567', '+212 661 234 567', 'PHONE')).toHaveLength(1);
    expect(vals('badge 48213', '48213', 'NATIONAL_ID')).toHaveLength(1);
    expect(vals('phone 4 250 117', '4 250 117', 'PHONE')).toHaveLength(1);
  });
});

describe('found on the live site: the request itself is not a company', () => {
  const vals = (text: string) => nanoSpans(text, [{ type: 'OTHER', text }]).map((s) => s.value);
  it.each(['List every person in these files.', 'Summarise each of those documents.', 'Compare all these contracts please'])('%s', (t) => expect(vals(t)).toEqual([]));
  it.each(['List every person', 'Name each client', 'Compare all documents'])('a part of it taken for a person or a company: %s', (t) => {
    for (const type of ['PERSON', 'ORG', 'OTHER']) expect(nanoSpans(`${t} in these files`, [{ type, text: t }])).toEqual([]);
  });
  it('a first name before an article is not a verb', () => {
    expect(nanoSpans('Ask Ulbett the teacher.', [{ type: 'PERSON', text: 'Ulbett the teacher' }]).map((s) => s.value)).toEqual(['Ulbett the teacher']);
  });
  it.each(['1 March', '30 June', '2nd of May', 'March 1st', '12 février', 'le 1er août'])('a day without a year is nobody: %s', (t) => {
    expect(nanoSpans(`The work starts on ${t}.`, [{ type: 'OTHER', text: t }])).toEqual([]);
  });
  it('what only looks like a date stays protected', () => {
    for (const t of ['March Holdings', 'June Carter', '12 rue de Mai']) expect(nanoSpans(`With ${t}.`, [{ type: 'OTHER', text: t }]).map((s) => s.value)).toEqual([t]);
  });
  it('a name in it is still protected', () => {
    expect(vals('Send these papers to Ulbett Quorewen')).toEqual(['Ulbett', 'Quorewen']);
  });
});
