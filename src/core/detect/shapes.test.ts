import { describe, expect, it } from 'vitest';
import { detectShapes } from './shapes';
import { detectSync } from '.';
import { shiftDate } from '../vault';

const s = (t: string) => detectShapes(t).map((x) => `${x.type}:${x.value}`);
const POLICY = { name: 't', terms: [], patterns: [] };

describe('identifier shapes', () => {
  it('record numbers, digit runs, cards, UUID, MAC', () => {
    expect(s('MRN QH-830412, ref WRX55193027, serial 449201837765102, card 4929 1234 5678 9012')).toEqual(
      expect.arrayContaining(['ID:QH-830412', 'ID:WRX55193027', 'ID:449201837765102', 'CARD:4929 1234 5678 9012']),
    );
    expect(s('device 7c9e6679-7425-40de-944b-e07fc1f90ae7 on 3C:22:FB:9A:01:7E')).toEqual(['ID:7c9e6679-7425-40de-944b-e07fc1f90ae7', 'ID:3C:22:FB:9A:01:7E']);
  });

  it('GPS pairs, not number lists', () => {
    expect(s('found at 48.85837, 2.29448 and at 12.3456 N, 45.6789 E')).toEqual(['ID:48.85837, 2.29448', 'ID:12.3456 N, 45.6789 E']);
    expect(s('EUR, USD, 1.0876, 1.0987 and weights 0.25, 0.50')).toEqual([]);
  });

  it('handles', () => {
    expect(s('ping dariusz77 or @lena_k, and 81odile.marchal')).toEqual(expect.arrayContaining(['ID:dariusz77', 'ID:@lena_k', 'ID:81odile.marchal']));
  });

  it('leaves versions, standards, hashes and code alone', () => {
    for (const t of [
      'ISO27001 audit for FY2024, RFC9110 and SHA256 in python311 on windows10',
      'commit a3f5c9e, short id 9fceb02d, x86_64 build, @media print, @Override, @types/node',
      'user_id2 = load(); item.price12 * 3; cl100k_base tokenizer',
      'Revenue was 1250000 EUR, up from 980000000 dollars',
    ])
      expect(s(t)).toEqual([]);
  });

  it('French ordinal dates are found and shifted', () => {
    const t = detectSync('née le 17e septembre 1937, arrivée octobre 1er, 1935, depuis décembre/44', { policy: POLICY }).filter((x) => x.type === 'DATE').map((x) => x.value);
    expect(t).toEqual(['17e septembre 1937', 'octobre 1er, 1935', 'décembre/44']);
    expect(shiftDate('17e septembre 1937', 30)).toBe('17e octobre 1937');
    expect(shiftDate('décembre/44', 40)).toBe('janvier/45');
  });
});

describe('streets and units', () => {
  const addr = (t: string) => detectSync(t, { policy: POLICY }).filter((x) => x.type === 'ADDRESS').map((x) => x.value);
  it('finds more street types, compound streets and unit lines', () => {
    expect(addr('Deliver to 812 Corwin hollow, Apt. 12 today')).toEqual(['812 Corwin hollow, Apt. 12']);
    expect(addr('Kontor: 44 Kvarngatan och Lindvägen 7')).toEqual(['44 Kvarngatan', 'Lindvägen 7']);
    expect(addr('Siège : 12 cours Mirabeau, Aix')).toEqual(['12 cours Mirabeau']);
    expect(addr('Main site\nSuite 400\nAppartamento 9')).toEqual(['Suite 400', 'Appartamento 9']);
  });
  it('leaves prose alone', () => {
    expect(addr('We list 3 Key Points, 2 Open Fields of study, Unit 3 of the course and the Cours de Physique.')).toEqual([]);
    expect(addr('Passage of time matters; 3 hills and 10 Best Views.')).toEqual([]);
  });
});
