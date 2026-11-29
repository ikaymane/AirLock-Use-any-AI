import { describe, expect, it } from 'vitest';
import { nanoSpans, parseEntities } from './nano';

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
  it('the request itself is never sealed as a company', () => {
    for (const q of ['Traduis ce texte en anglais', 'is this contract fair', 'Explique-moi la photosynthèse simplement.'])
      expect(vals(q, q, 'OTHER')).toEqual([]);
    const q = 'What is the item and the total on this invoice?';
    expect(vals(q, q, 'ORG')).toEqual([]);
    expect(vals(`Hello. ${q}`, q, 'OTHER')).toEqual([]);
  });
  it('but anything that could hold a name, a number, a secret or another script is kept', () => {
    for (const x of ['is Zorvan still my client', 'my badge is 48213', 'my login is ana_ruiz', 'acme widgets', 'correct horse battery staple', 'هل هذا العقد عادل'])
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
