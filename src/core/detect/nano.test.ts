import { describe, expect, it } from 'vitest';
import { parseEntities } from './nano';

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
