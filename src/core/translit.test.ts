import { describe, expect, it } from 'vitest';
import { consonants, rewritten } from './translit';
import { Vault } from './vault';
import { AirlockSession } from './pipeline';
import { FIRST_NAMES, LAST_NAMES } from './detect/names';

describe('a stand-in written in the other alphabet', () => {
  it.each([
    ['حمزة', 'Hamza'],
    ['برادة', 'Barrada'],
    ['القادري', 'Kadiri'],
    ['هاجر', 'Hajar'],
    ['خديجة', 'Khadija'],
    ['الشرايبي', 'Chraibi'],
    ['سارة', 'Sarah'],
    ['محمد', 'Mohammed'],
  ])('%s and %s have the same consonants', (a, b) => expect(consonants(a)).toBe(consonants(b)));

  it('is recognised, both ways', () => {
    expect(rewritten('حمزة برادة', 'The client is Hamza Barrada.')).toBe('Hamza Barrada');
    expect(rewritten('هاجر القادري', 'Mrs Hajar El Kadiri lives here')).toBe('Hajar El Kadiri');
    expect(rewritten('هاجر القادري', 'Mrs Hajar Al-Qadiri lives here')).toBe('Hajar Al-Qadiri');
    expect(rewritten('Hamza Barrada', 'السيد حمزة برادة المحترم')).toBe('حمزة برادة');
    expect(rewritten('حمزة الفيلالي', 'Dear Mr Filali')).toBeNull(); // two consonants say too little
    expect(rewritten('محمد المنصوري', 'Dear Mr Mansouri')).toBe('Mansouri');
  });
  it.each([
    ['Guillaume Bonnet', 'غيوم بونيه'],
    ['Isabella Jones', 'إيزابيلا جونز'],
    ['Isabella Hall', 'إيزابيلا هول'],
    ['Christopher Wright', 'كريستوفر رايت'],
    ['Michael Davies', 'مايكل ديفيز'],
    ['Richard Johnson', 'ريتشارد جونسون'],
    ['Richard Durand', 'ريشار دوران'],
    ['Vincent Chevalier', 'فنسنت شوفالييه'],
    ['Nicolas Mercier', 'نيكولا ميرسييه'],
    ['Abderrahim Bennani', 'عبد الرحيم بناني'],
    ['Noureddine Tazi', 'نور الدين التازي'],
  ])('%s is recognised as it sounds, %s', (fake, said) => expect(rewritten(fake, `السيد ${said} المحترم`)).toBeTruthy());
  it('one warning for a whole name and its surname', () => {
    const v = new Vault();
    v.entries.set('a', { real: 'Naima Berrada', fake: 'Mourad Benslimane', type: 'PERSON' } as never);
    v.entries.set('b', { real: 'Berrada', fake: 'Benslimane', type: 'PERSON' } as never);
    expect(v.restore('مراد بنسليمان').unrestored).toEqual(['مراد بنسليمان']);
    expect(v.restore('السيد بنسليمان').unrestored).toEqual(['بنسليمان']);
  });
  it('ordinary words and other names are not', () => {
    expect(rewritten('Ismail Bennis', 'إسماعيل بن محمد')).toBeNull();
    expect(rewritten('Isabella Jones', 'إيزابيلا ملكة إسبانيا')).toBeNull();
    expect(rewritten('Emma Hall', 'ما هل')).toBeNull();
    for (const t of ['Peace and greetings to all', 'Karim Tazi and Salma Idrissi', 'the hams are bread', 'Hamza called', 'Barrada']) expect([t, rewritten('حمزة برادة', t)]).toEqual([t, null]);
    expect(rewritten('Salma Fassi', 'سلام عليكم ورحمة الله')).toBeNull();
    expect(rewritten('Hamza Barrada', 'The client is Hamza Barrada.')).toBeNull(); // same alphabet: the restore deals with it
  });

  const session = (reply: (sealed: string) => string) => new AirlockSession({ configured: () => true, model: 'm', chat: async (_h, s) => ({ text: reply(s), source: 'm' }) }, false);
  const done = async (s: AirlockSession, text: string) => {
    const r = await s.send(await s.prepare(text, none));
    if (r.status !== 'done') throw new Error(r.status);
    return r;
  };
  const none = { useNano: false, policy: null };
  it('the answer gets a flag, and a faithful answer gets none', async () => {
    const spell = (v: Vault) => [...v.entries.values()].find((e) => e.type === 'PERSON' && /\s/.test(e.fake))!.fake;
    const latin: Record<string, string> = {};
    for (const g of ['m', 'f'] as const) FIRST_NAMES.AR[g].forEach((n) => (latin[n] = `${consonants(n)[0].toUpperCase()}${consonants(n).slice(1)}a`));
    LAST_NAMES.AR.forEach((n) => (latin[n] = `${consonants(n)[0].toUpperCase()}${consonants(n).slice(1)}i`));
    const s = session(() => {
      const [a, b] = spell(s.vault).split(' ');
      return `${a} ${b} (${latin[a]} ${latin[b]})`;
    });
    const r = await done(s, 'اجتماع مع كريم التازي يوم الاثنين');
    const total = spell(s.vault).split(' ').map(consonants).join('').length;
    expect(r.answer).toContain('كريم التازي');
    if (total >= 4) expect(r.flags.map((f) => f.kind)).toContain('unrestored');
    expect((await done(session((t) => t), 'اجتماع مع كريم التازي يوم الاثنين')).flags).toEqual([]);
  });
  it('the real name in the other alphabet is no flag', async () => {
    for (let i = 0; i < 40; i++) {
      const r = await done(session((t) => t), 'Nom : Karim Tazi\nالاسم: كريم التازي');
      expect(r.flags).toEqual([]);
    }
  });
});
