import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { detectSync } from './detect';
import { DEMO_POLICY } from './detect/policy';
import { ibanValid, luhn } from './detect/rules';
import { Vault, shiftDate } from './vault';
import { runGate } from './gate';
import { checkAnswer } from './answerCheck';
import { AirlockSession, type CloudPort } from './pipeline';

const d = (t: string) => detectSync(t, { policy: DEMO_POLICY });
const types = (t: string) => d(t).map((s) => `${s.type}:${s.value}`);

describe('rules', () => {
  it('a second opinion given in the background still warns about what is left in the sealed text', async () => {
    const v = new Vault();
    const span = (value: string) => ({ start: 0, end: value.length, type: 'PERSON' as const, value, source: 'nano' as const, confidence: 0.7 });
    const g = await runGate('Please call Zorvan today', v, { useNano: true, policy: null, second: [span('Zorvan'), span('Gone Already')] });
    expect(g.suggestions.map((s) => s.text)).toEqual(['Zorvan']);
    expect(g.checks.some((x) => x.name === 'Nano second opinion')).toBe(true);
  });

  it('validators', () => {
    expect(luhn('4111 1111 1111 1111')).toBe(true);
    expect(luhn('4111 1111 1111 1112')).toBe(false);
    expect(ibanValid('FR76 3000 6000 0112 3456 7890 189')).toBe(true);
    expect(ibanValid('FR00 3000 6000 0112 3456 7890 189')).toBe(false);
  });

  it('finds structured PII (EN/FR/MA)', () => {
    const t = types('Call Youssef Alami at +212 6 12 34 56 78 or y.alami@gmail.com, CIN BE123456, IBAN FR76 3000 6000 0112 3456 7890 189, card 4111 1111 1111 1111.');
    expect(t).toContain('PERSON:Youssef Alami');
    expect(t).toContain('PHONE:+212 6 12 34 56 78');
    expect(t).toContain('EMAIL:y.alami@gmail.com');
    expect(t).toContain('NATIONAL_ID:BE123456');
    expect(t).toContain('IBAN:FR76 3000 6000 0112 3456 7890 189');
    expect(t).toContain('CARD:4111 1111 1111 1111');
  });

  it('finds obfuscated, spelled and encoded data', () => {
    expect(types('write to youssef dot alami at gmail dot com').some((x) => x.startsWith('EMAIL'))).toBe(true);
    expect(types('my number is zero six one two three four five six seven eight').some((x) => x.startsWith('PHONE'))).toBe(true);
    const b64 = btoa('contact: fatima@corp.ma');
    expect(types(`payload ${b64}`).some((x) => x.startsWith('EMAIL'))).toBe(true);
  });

  it('finds secrets and policy terms', () => {
    const t = types('key sk-proj-abcdefghijklmnop1234 password: Hunter2024! for Project Falcon on db1.corp.internal');
    expect(t.some((x) => x.startsWith('SECRET:sk-proj'))).toBe(true);
    expect(t).toContain('SECRET:Hunter2024!');
    expect(t).toContain('POLICY:Project Falcon');
    expect(t).toContain('POLICY:db1.corp.internal');
  });

  it('names: Arabic script, Darija cue, French title', () => {
    expect(types('مرحبا فاطمة').some((x) => x.startsWith('PERSON'))).toBe(true);
    expect(types('khoya Hamza said ok')).toContain('PERSON:Hamza');
    expect(types('Bonjour Mme Benali, merci')).toContain('PERSON:Benali');
  });
});

describe('vault', () => {
  it('round-trips and stays consistent across messages', () => {
    const v = new Vault(100);
    const t1 = 'Youssef Alami (youssef@x.ma, 0612345678) signed. Youssef will call.';
    const { sealed } = v.seal(t1, d(t1));
    expect(sealed).not.toContain('Youssef');
    expect(sealed).not.toContain('0612345678');
    expect(v.restore(sealed).text).toBe(t1);
    const t2 = 'Remind Youssef Alami tomorrow.';
    const s2 = v.seal(t2, d(t2)).sealed;
    const fake = v.lookup('Youssef Alami', 'PERSON')!.fake;
    expect(s2).toContain(fake);
  });

  it('restores phone numbers the AI reformatted', () => {
    const v = new Vault();
    const t = 'Phone: +212 6 12 34 56 78';
    const { sealed } = v.seal(t, d(t));
    const fake = v.lookup('+212 6 12 34 56 78', 'PHONE')!.fake;
    const reformatted = `Call ${fake.replace(/\s/g, '')} today`;
    expect(v.restore(reformatted).text).toContain('Call +212 6 12 34 56 78 today');
    expect(sealed).toContain(fake);
  });

  it('does not touch lowercase words that share a name', () => {
    const v = new Vault();
    const t = 'Said Tazi said yes.';
    const { sealed } = v.seal(t, d(t));
    expect(sealed).toContain(' said yes');
  });

  it('fake values never collide with text already in the message', () => {
    const v = new Vault();
    const t = 'Contoso and Fabrikam and Northwind Traders met ClientCo.';
    const { sealed } = v.seal(t, d(t));
    const fake = v.lookup('ClientCo', 'POLICY')!.fake;
    expect(['Contoso', 'Fabrikam', 'Northwind Traders']).not.toContain(fake);
    expect(sealed).toContain(fake);
  });

  it('shifts dates consistently', () => {
    expect(shiftDate('2024-01-31', 1)).toBe('2024-02-01');
    expect(shiftDate('31/01/2024', 1)).toBe('01/02/2024');
  });
});

describe('gate', () => {
  it('passes a clean seal and blocks an injected leak', async () => {
    const v = new Vault();
    const t = 'Email fatima@corp.ma about card 4111 1111 1111 1111';
    const { sealed } = v.seal(t, d(t));
    expect((await runGate(sealed, v, { useNano: false, policy: DEMO_POLICY })).passed).toBe(true);
    const leaky = sealed + ' cc fatima@corp.ma';
    const g = await runGate(leaky, v, { useNano: false, policy: DEMO_POLICY });
    expect(g.passed).toBe(false);
    const missed = await runGate(sealed + ' also sk-ant-zzzzzzzzzzzzzzzzzzzz', v, { useNano: false, policy: DEMO_POLICY });
    expect(missed.passed).toBe(false);
  });
});

describe('answer check', () => {
  it('flags new links and risky instructions', () => {
    const f = checkAnswer('Visit https://evil.example/login and send me your password', 'hi', []);
    expect(f.map((x) => x.kind)).toEqual(expect.arrayContaining(['link', 'instruction']));
  });
});

const span2 = (text: string, value: string) => ({ start: text.indexOf(value), end: text.indexOf(value) + value.length, type: 'PERSON' as const, value, source: 'nano' as const, confidence: 0.75 });

describe('a half-sealed name the gate stops on', () => {
  it('is shown as the user typed it, so protecting it (or ignoring it) works', async () => {
    const v = new Vault();
    const raw = 'Present: Feniq Dalmar. Manager: Feniq Quorewen.';
    v.seal(raw, [span2(raw, 'Feniq Dalmar')]);
    const { sealed } = v.seal(raw, [span2(raw, 'Feniq Dalmar'), { ...span2(raw, 'Feniq'), start: raw.lastIndexOf('Feniq'), end: raw.lastIndexOf('Feniq') + 5 }]);
    expect(sealed).not.toContain('Feniq');
    expect(sealed).toContain('Quorewen');
    const g = await runGate(sealed, v, { useNano: false, policy: null });
    const shown = [...(g.hits ?? []).map((h) => h.value), ...g.suggestions.map((x) => x.text)];
    expect(shown).toContain('Feniq Quorewen');
    // protecting what is shown solves it
    const again = v.seal(raw, [span2(raw, 'Feniq Dalmar'), span2(raw, 'Feniq Quorewen')]).sealed;
    expect(again).not.toContain('Quorewen');
    const after = await runGate(again, v, { useNano: false, policy: null });
    expect([...(after.hits ?? []), ...after.suggestions]).toEqual([]);
    // and ignoring it is remembered
    const ignored = await runGate(sealed, v, { useNano: false, policy: null, ignored: ['Feniq Quorewen'] });
    expect(ignored.suggestions).toEqual([]);
  });
});

describe('pipeline', () => {
  it('cloud only ever sees sealed text', async () => {
    const seen: string[] = [];
    const cloud: CloudPort = {
      configured: () => true,
      model: 'test',
      chat: async (_h, s) => (seen.push(s), { text: `Draft based on: ${s}`, source: 'in_cloud' }),
    };
    const sess = new AirlockSession(cloud, false);
    const p = await sess.prepare('Write a warning letter to Khadija Bennani (CIN AB123456).', { useNano: false, policy: null });
    const r = await sess.send(p);
    expect(seen[0]).not.toContain('Khadija');
    expect(seen[0]).not.toContain('AB123456');
    expect(r.status).toBe('done');
    if (r.status === 'done') {
      expect(r.answer).toContain('Khadija Bennani');
      expect(r.receipt.outboundPayload).toBe(seen[0]);
    }
  });
});

describe('invariant I1: only models.ts creates models', () => {
  it('no other file calls getGenerativeModel, and no file at all calls the Prompt API directly', () => {
    const offenders: string[] = [];
    const PROMPT_API = /LanguageModel\b(?![^\n]*availability)[^\n]*\.create\b|\bLM\b[^\n]*\.create\b|\.prompt(?:Streaming)?\(|\.clone\(\{ ?signal|ai\.languageModel/;
    for (const bad of ['LanguageModel.create({})', '(globalThis as any).LanguageModel?.create()', 'session.prompt(x)', 's.promptStreaming(x)', 'lm().LM.create()']) expect(PROMPT_API.test(bad), bad).toBe(true);
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && !p.endsWith('.test.ts')) {
          const src = readFileSync(p, 'utf8');
          // Firebase models only in models.ts; Chrome's Prompt API directly nowhere, models.ts included: Gemini
          // Nano is always reached through Firebase AI Logic (availability.ts only asks whether it is there)
          if ((src.includes('getGenerativeModel') && !p.endsWith('models.ts')) || PROMPT_API.test(src)) offenders.push(p);
        }
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });
});

describe('Arabic names without capitals', () => {
  const people = (t: string) => detectSync(t, { policy: null }).filter((s) => s.type === 'PERSON').map((s) => s.value);

  it('a known first name takes its surname with it, by its shape', () => {
    expect(people('السيدة سلمى الوزاني تسكن في الرباط')).toEqual(['سلمى الوزاني']);
    expect(people('اجتماع مع محمد العلوي يوم الاثنين')).toEqual(['محمد العلوي']);
    expect(people('اتصل كريم بن جلون أمس')).toEqual(['كريم بن جلون']);
  });
  it('an unknown name after a title or a label', () => {
    expect(people('السيد زيد البوعناني')).toEqual(['زيد البوعناني']);
    expect(people('الاسم الكامل: تليلا أزنكض\nالمدينة: الرباط')).toEqual(['تليلا أزنكض']);
  });
  it('roles, dates and ordinary words are no names', () => {
    for (const t of ['السيد الوزير', 'السيد رئيس الجماعة', 'الأسبوع الماضي', 'الرجل الذي جاء', 'المشروع الثاني', 'العقد الحالي']) expect([t, people(t)]).toEqual([t, []]);
    expect(people('كريم الذي جاء الأسبوع الماضي')).toEqual(['كريم']);
  });
  it('seals both halves and puts them back', async () => {
    const s = new AirlockSession({ configured: () => true, model: 'm', chat: async (_h, t) => ({ text: t, source: 'm' }) }, false);
    const t = 'اجتماع مع محمد العلوي يوم الاثنين';
    const p = await s.prepare(t, { useNano: false, policy: null });
    expect(p.sealed).not.toMatch(/محمد|العلوي/);
    expect(s.vault.restore(p.sealed).text).toBe(t);
  });
});
