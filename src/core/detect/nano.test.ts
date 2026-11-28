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
