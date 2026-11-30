import { describe, expect, it } from 'vitest';
import { nanoSpans, parseEntities, runaway, wholeItems } from './nano';

describe('Gemini Nano output', () => {
  it('reads JSON even inside a code fence or a sentence', () => {
    expect(parseEntities('```json\n{"entities":[{"type":"PERSON","text":"Ana Ruiz"}]}\n```').entities?.[0].text).toBe('Ana Ruiz');
    expect(parseEntities('Here you go: {"entities": []}').entities).toEqual([]);
  });
  it('throws on prose or a wrong shape, so the rules tier carries on', () => {
    expect(() => parseEntities('Edward Drinker Cope')).toThrow();
    expect(() => parseEntities('{"entities": "Ana"}')).toThrow();
  });
});

describe('placing Gemini Nano items in the text', () => {
  const at = (text: string, item: string, type = 'PERSON') => nanoSpans(text, [{ type, text: item }]).map((s) => [s.start, s.value]);

  it('a short name is not found inside other words', () => {
    expect(at('Al also went to Albania with Al.', 'Al')).toEqual([[0, 'Al'], [29, 'Al']]);
  });
  it('still found in another case, next to digits or underscores, and in camel case', () => {
    expect(at('Ana wrote. ANA: ana_ruiz, ana99, AnaRuiz, banana', 'Ana').map((x) => x[0])).toEqual([0, 11, 16, 26, 33]);
  });
  it('kept inside a word when it never stands alone, and in scripts that glue words', () => {
    expect(at('login xcathyx', 'cathy')).toEqual([[7, 'cathy']]);
    expect(at('كريم وكريم', 'كريم')).toHaveLength(2);
  });
  it('a lower-casing that changes length never shifts the spans', () => {
    expect(at('İİİ Ana Ruiz', 'Ana Ruiz')).toEqual([[4, 'Ana Ruiz']]);
  });
  it('a huge repeated chunk stays fast', () => {
    const t = performance.now();
    nanoSpans('a'.repeat(4000), Array.from({ length: 40 }, () => ({ type: 'PERSON', text: 'a'.repeat(60) })));
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('Gemini Nano items that protect no one are dropped', () => {
  const vals = (text: string, item: string, type: string) => nanoSpans(text, [{ type, text: item }]).map((s) => `${s.type}:${s.value}`);

  it('placeholders', () => {
    for (const p of ['[Redacted]', 'N/A', 'XXXX', '____', '<unknown>']) expect(vals(`Name: ${p} .`, p, 'PERSON')).toEqual([]);
    expect(vals('Name: [Ana Ruiz]', '[Ana Ruiz]', 'PERSON')).toEqual(['PERSON:[Ana Ruiz]']);
  });
  it('a number is never an organisation: small ones and years are dropped, longer ones are IDs', () => {
    expect(vals('Quantity 100', '100', 'OTHER')).toEqual([]);
    expect(vals('in 1998', '1998', 'ORG')).toEqual([]);
    expect(vals('badge 48213', '48213', 'OTHER')).toEqual(['ID:48213']);
    expect(vals('code 4821', '4821', 'SECRET')).toEqual(['SECRET:4821']);
  });
  it('form words and lone function words, except a surname after a title', () => {
    expect(vals('Policy Summary for', 'Policy Summary', 'ORG')).toEqual([]);
    expect(vals('Le , il est', 'Le', 'PERSON')).toEqual([]);
    expect(vals('Call Mr. Le today', 'Le', 'PERSON')).toEqual(['PERSON:Le']);
    expect(vals('tell aymane', 'aymane', 'PERSON')).toEqual(['PERSON:aymane']);
    expect(vals('from Summary Holdings', 'Summary Holdings', 'ORG')).toEqual(['ORG:Summary Holdings']);
  });
  it('a link keeps its scheme, so it is still a link once sealed', () => {
    expect(vals('see http://intranet.acme.example:8080/x', 'http://intranet.acme.example', 'OTHER')).toEqual(['ORG:intranet.acme.example']);
  });
  it('an item must look like its type', () => {
    for (const [x, type] of [['in the other files', 'EMAIL'], ['the phone', 'PHONE'], ['my account', 'IBAN'], ['an id card', 'NATIONAL_ID']]) expect(vals(`see ${x} now`, x, type)).toEqual([]);
    expect(vals('ana at x dot fr', 'ana at x dot fr', 'EMAIL')).toEqual(['EMAIL:ana at x dot fr']);
    expect(vals('call zero six one two', 'zero six one two', 'PHONE')).toEqual(['PHONE:zero six one two']);
    expect(vals('see Zorvan now', 'Zorvan', 'EMAIL')).toEqual(['ORG:Zorvan']);
  });
  it('a whole request listed as a person is not one; a name inside it is still protected', () => {
    const ask = 'List every person named in the three files, one per line.';
    expect(vals(ask, ask, 'PERSON')).toEqual([]);
    const named = 'Write a short note to Zorvan about the visit of next week.';
    expect(vals(named, named, 'PERSON')).toEqual(['PERSON:Zorvan']);
    expect(vals('for Maria de la Luz Ortega y Ruiz', 'Maria de la Luz Ortega y Ruiz', 'PERSON')).toEqual(['PERSON:Maria de la Luz Ortega y Ruiz']);
  });
  it('a title is not part of the name', () => {
    expect(vals('my doctor, Dr Naima Berrada.', 'Dr Naima Berrada', 'PERSON')).toEqual(['PERSON:Naima Berrada']);
    expect(vals('Mme. Kaltoum called', 'Mme. Kaltoum', 'PERSON')).toEqual(['PERSON:Kaltoum']);
    expect(vals('from Mrsha Dale', 'Mrsha Dale', 'PERSON')).toEqual(['PERSON:Mrsha Dale']);
    expect(vals('Call Mr. Le today', 'Mr. Le', 'PERSON')).toEqual(['PERSON:Le']);
  });
  it('roles and groups are not names, unless written like one', () => {
    for (const x of ['people', 'the people', 'all employees', 'mon équipe', 'le directeur']) expect(vals(`ask ${x} about it`, x, 'PERSON')).toEqual([]);
    for (const x of ['and the people with an email', 'List the two people of section 1']) expect(vals(`${x} now`, x, 'PERSON')).toEqual([]);
    for (const x of ['Zorvan and the team', 'the people of zorvan', 'le dossier de zorvan']) expect(vals(`see ${x}`, x, 'PERSON')).toHaveLength(1);
    expect(vals('ask Patron about it', 'Patron', 'PERSON')).toEqual(['PERSON:Patron']);
    expect(vals('ask people about it', 'People', 'PERSON')).toEqual([]);
    expect(vals('the company Acme', 'company Acme', 'ORG')).toEqual(['ORG:company Acme']);
  });
  it('the request itself is never sealed as a company', () => {
    for (const q of ['Traduis ce texte en anglais', 'is this contract fair', 'Explique-moi la photosynthèse simplement.'])
      expect(vals(q, q, 'OTHER')).toEqual([]);
    const q = 'What is the item and the total on this invoice?';
    expect(vals(q, q, 'ORG')).toEqual([]);
    expect(vals(`Hello. ${q}`, q, 'OTHER')).toEqual([]);
  });
  it('a part of the request, and how it begins, are not names', () => {
    const ask = 'Now write the same list in Arabic, with every name spelled in Arabic letters only. No emails.';
    expect(vals(ask, 'Now', 'PERSON')).toEqual([]);
    for (const type of ['PERSON', 'ORG', 'OTHER']) expect(vals(ask, ask.slice(14), type)).toEqual([]);
    expect(vals(ask, ask, 'PERSON')).toEqual([]);
    for (const x of ['Good.', 'Next,', 'Nothing else.']) expect(vals('Good. Next, list the dates in order. Nothing else.', x, 'ORG')).toEqual(x === 'Nothing else.' ? ['ORG:Nothing else.'] : []);
    const two = 'Donne-moi deux versions : une polie, une ferme. Moins de 80 mots chacune.';
    expect(vals(two, two, 'OTHER')).toEqual([]);
    expect(vals('Write a reminder for an unpaid invoice.', 'an unpaid invoice', 'OTHER')).toEqual([]);
    expect(vals('Compare les deux contrats', 'les deux contrats', 'OTHER')).toEqual([]);
  });
  it('but a name, a shop or a number in such a part is kept', () => {
    const ask = 'Now write the same letter to Zorvan, with the date of the visit and no emails.';
    expect(vals(ask, ask.slice(14), 'OTHER')).toEqual(['ORG:Zorvan']);
    expect(vals('ask Zorvan and the others to send it to me by then', 'Zorvan and the others to send it to me by then', 'OTHER')).toEqual(['ORG:Zorvan']);
    expect(vals('She works at Next in Leeds', 'Next', 'ORG')).toEqual(['ORG:Next']);
    for (const x of ['my code is 4821', 'the door code of the office is 123 and the']) expect(vals(x, x, 'OTHER')).toHaveLength(1);
  });
  it('but anything that could hold a name, a number, a secret or another script is kept', () => {
    expect(vals('is Zorvan still my client', 'is Zorvan still my client', 'OTHER')).toEqual(['ORG:Zorvan']);
    expect(vals('Comment calculer la TVA ?', 'Comment calculer la TVA ?', 'OTHER')).toEqual([]);
    expect(vals('Explique le théorème de Pythagore.', 'Explique le théorème de Pythagore.', 'OTHER')).toEqual(['ORG:Pythagore']);
    for (const x of ['my badge is 48213', 'my login is ana_ruiz', 'acme widgets', 'correct horse battery staple', 'هل هذا العقد عادل'])
      expect(vals(x, x, 'OTHER')).toHaveLength(1);
    for (const type of ['PERSON', 'SECRET', 'ADDRESS']) expect(vals('the old mill house', 'the old mill house', type)).toHaveLength(1);
    expect(vals('ask at the old mill', 'the old mill', 'OTHER')).toHaveLength(1);
  });
  it('hostile items stay fast', () => {
    const t = performance.now();
    for (const x of ['x'.repeat(50_000), '['.repeat(50_000), ' '.repeat(50_000) + 'a', 'a+'.repeat(25_000), '1'.repeat(50_000), 'the '.repeat(12_000)])
      nanoSpans(`${x} tail`, [{ type: 'OTHER', text: x }, { type: 'PERSON', text: x }]);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('an answer cut short still counts', () => {
  it('keeps the whole items, drops the one being written', () => {
    expect(wholeItems('{"entities":[{"type":"PERSON","text":"Ana \\"A\\" Ruiz"},{"type":"ORG","text":"Acme"},{"type":"PERS')).toEqual([{ type: 'PERSON', text: 'Ana "A" Ruiz' }, { type: 'ORG', text: 'Acme' }]);
    expect(wholeItems('prose, no JSON')).toEqual([]);
  });
  it('sees Nano going round in circles', () => {
    const item = '{"type":"PERSON","text":"Ana Ruiz"}';
    expect(runaway(`{"entities":[${Array(3).fill(item).join(',')}`)).toBe(false);
    expect(runaway(`{"entities":[${Array(4).fill(item).join(',')}`)).toBe(true);
    expect(runaway('{"entities":[' + ' '.repeat(100))).toBe(true);
    const t = performance.now();
    for (let i = 0; i < 200; i++) runaway('{"type"'.repeat(500 + i));
    wholeItems('{"type":"A","text":"'.repeat(5000));
    wholeItems('{"type":"A","text":"' + '\\'.repeat(50_000));
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
