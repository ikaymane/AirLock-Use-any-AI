// Fakes for the types ported from Nassime's engine (ID, MONEY, HEALTH), written dates and the
// "a fake equal to the real value is a leak" guarantee.
import { describe, expect, it } from 'vitest';
import { Vault, fakeAddress, fakeAmount, fakeHealth, fakeReference, shiftDate } from './vault';
import type { EntityType } from '../types';

const many = <T,>(n: number, f: () => T) => Array.from({ length: n }, f);

describe('written dates shift with the session offset', () => {
  const cases: [string, number, string][] = [
    ['15 mars 2026', 10, '25 mars 2026'],
    ['15 mars 2026', 20, '4 avril 2026'],
    ['1er mars 2026', 31, '1er avril 2026'],
    ['March 5, 2026', -5, 'February 28, 2026'],
    ['14. März 1985', 30, '13. April 1985'],
    ['10 januari 2026', -10, '31 december 2025'],
    ['5th May 2026', 1, '6th May 2026'],
    ['Sept. 3, 2026', 30, 'Oct. 3, 2026'],
    ['15 de marzo de 2026', 17, '1 de abril de 2026'],
    ['MARCH 2026', 31, 'APRIL 2026'],
    ['12/06/1985', 1, '13/06/1985'],
  ];
  it.each(cases)('%s %+d days -> %s', (real, days, want) => expect(shiftDate(real, days)).toBe(want));

  it('is never the real date, whatever the layout', () => {
    for (const real of ['15 mars 2026', 'March 5, 2026', '1 September 2026', 'Q3 2026', '31 February 2026', 'le 3 du mois']) {
      for (let i = 0; i < 20; i++) {
        const v = new Vault();
        expect(v.fakeFor(real, 'DATE', real).fake).not.toBe(real);
      }
    }
  });
});

describe('format-preserving fakes for IDs, amounts, health, addresses', () => {
  it('reference numbers keep prefix, separators and length', () => {
    for (const f of many(50, () => fakeReference('INV-2026-0042'))) expect(f).toMatch(/^INV-[1-9]\d{3}-0\d{3}$/);
    for (const f of many(50, () => fakeReference('NL123456789B01'))) expect(f).toMatch(/^NL\d{9}[A-Z]\d{2}$/);
  });

  it('amounts keep currency, separators and magnitude', () => {
    for (const f of many(50, () => fakeAmount('€45,000'))) expect(f).toMatch(/^€[1-9]\d,000$/);
    for (const f of many(50, () => fakeAmount('1 250 000 MAD'))) expect(f).toMatch(/^[1-9] \d{2}0 000 MAD$/);
    for (const f of many(50, () => fakeAmount('$3,200.50'))) expect(f).toMatch(/^\$[1-9],\d{3}\.\d0$/);
    for (const f of many(50, () => fakeAmount('500 €'))) expect(f).not.toBe('500 €');
  });

  it('health terms become a different term in the same language; leave stops being medical', () => {
    for (const f of many(30, () => fakeHealth('arrêt maladie'))) expect(f).toMatch(/^(absence|congé)/);
    for (const f of many(30, () => fakeHealth('sick leave'))) expect(f).toMatch(/leave|absence/);
    for (const f of many(30, () => fakeHealth('sick leave'))) expect(f).not.toMatch(/sick|medical/);
    for (const f of many(30, () => fakeHealth('HIV'))) expect(f).toMatch(/^[A-Z]{3,4}$/);
    for (const f of many(30, () => fakeHealth('Diabetes'))) expect(f).toMatch(/^\p{Lu}/u);
    for (const f of many(30, () => fakeHealth('diabetes'))) expect(f).not.toBe('diabetes');
  });

  it('addresses keep their shape', () => {
    for (const f of many(30, () => fakeAddress('560001'))) expect(f).toMatch(/^[1-9]\d{5}$/);
    for (const f of many(30, () => fakeAddress('Evanston, IL 60201'))) expect(f).toMatch(/^\p{Lu}\p{L}+, [A-Z]{2} \d{5}$/u);
    for (const f of many(30, () => fakeAddress('1842 Maple Avenue, Apt 3B'))) expect(f).toMatch(/^\d{4} \p{Lu}\p{L}+ Avenue, Apt \dB$/u);
    for (const f of many(30, () => fakeAddress('Leeds LS6 2HQ'))) expect(f).toMatch(/^\p{Lu}\p{L}+ [A-Z]{2}\d [A-Z\d][A-Z]{2}$/u);
  });

  it('no type ever hands back the real value as its fake', () => {
    const samples: [string, EntityType][] = [
      ['INV-2026-0042', 'ID'], ['€45,000', 'MONEY'], ['0 €', 'MONEY'], ['diabetes', 'HEALTH'], ['HIV', 'HEALTH'],
      ['560001', 'ADDRESS'], ['15 mars 2026', 'DATE'], ['AB 12 34 56 C', 'NATIONAL_ID'], ['Yasmine El Fassi', 'PERSON'],
    ];
    for (const [real, type] of samples)
      for (let i = 0; i < 30; i++) {
        const fake = new Vault().fakeFor(real, type, real).fake;
        expect(fake.toLowerCase()).not.toBe(real.toLowerCase());
      }
  });

  it('a fake name shares no word with the real one, nor contains a name from the text', () => {
    for (let i = 0; i < 100; i++) {
      const v = new Vault();
      const text = 'Bonjour Karim, signé Yasmine El Fassi';
      const fake = v.fakeFor('Yasmine El Fassi', 'PERSON', text).fake;
      expect(fake).not.toMatch(/Fassi|Yasmine|Karim/);
    }
  });

  it('fakes round-trip through seal and restore', () => {
    const v = new Vault(40);
    const text = 'Facture INV-2026-0042 de 4 800 MAD, arrêt maladie du 15 mars 2026, tél (312) 555-0147.';
    const spans = [
      { s: 'INV-2026-0042', t: 'ID' }, { s: '4 800 MAD', t: 'MONEY' }, { s: 'arrêt maladie', t: 'HEALTH' },
      { s: '15 mars 2026', t: 'DATE' }, { s: '(312) 555-0147', t: 'PHONE' },
    ].map(({ s, t }) => ({ start: text.indexOf(s), end: text.indexOf(s) + s.length, type: t as EntityType, value: s, source: 'rule' as const, confidence: 1 }));
    const { sealed } = v.seal(text, spans);
    for (const { value } of spans) expect(sealed).not.toContain(value);
    expect(v.restore(sealed).text).toBe(text);
  });
});
