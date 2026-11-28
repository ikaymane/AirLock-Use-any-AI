// Seal then restore must give back exactly what the user typed (case, layout, punctuation), and a
// value cut out of the middle of a word must not leave the rest of the word next to the fake.
// Found on independent datasets; the texts below are our own.
import { describe, expect, it } from 'vitest';
import { AirlockSession, type CloudPort } from './pipeline';
import { widenToWords } from './detect';
import { Vault, recase } from './vault';
import type { Span } from '../types';

const cloud: CloudPort = { configured: () => true, model: 'mock', chat: async (_h, s) => ({ text: s, source: 'mock' }) };
const POLICY = { name: 't', terms: [], patterns: [] };

async function roundTrip(text: string) {
  const s = new AirlockSession(cloud, false);
  const p = await s.prepare(text, { useNano: false, policy: POLICY });
  return { sealed: p.sealed, back: s.vault.restore(p.sealed).text, spans: p.spans };
}

describe('round trip', () => {
  it('widens a value glued inside a word to the whole word', () => {
    const text = 'ref XK0612345678 and Dear LunaRider42,';
    const spans: Span[] = [
      { start: 6, end: 16, type: 'PHONE', value: '0612345678', source: 'rule', confidence: 0.8 },
      { start: 26, end: 30, type: 'PERSON', value: 'Luna', source: 'rule', confidence: 0.8 },
    ];
    const out = widenToWords(text, spans);
    expect(out.map((s) => `${s.type}:${s.value}`)).toEqual(['ID:XK0612345678', 'PERSON:LunaRider42']);
  });

  it('keeps a phone extension as a phone, and trims an unbalanced bracket', () => {
    const text = 'tel 415.555.0199x204 or (415 555 0199';
    const out = widenToWords(text, [
      { start: 4, end: 16, type: 'PHONE', value: '415.555.0199', source: 'rule', confidence: 0.8 },
      { start: 24, end: 37, type: 'PHONE', value: '(415 555 0199', source: 'rule', confidence: 0.8 },
    ]);
    expect(out.map((s) => `${s.type}:${s.value}`)).toEqual(['PHONE:415.555.0199x204', 'PHONE:415 555 0199']);
  });

  it('restores glued values exactly', async () => {
    for (const text of ['Batch XK0612345678 shipped.', 'Phone: 415.555.0199x204, ask for Paul.', 'Écrivez à aurélié55@laposte.net demain.', 'Call 07700 900123 (07700 900123) today.']) {
      const r = await roundTrip(text);
      expect(r.back).toBe(text);
    }
  });

  it('a value seen in another case or layout restores as typed', () => {
    const v = new Vault(10);
    const text = 'BRIGHTWAVE HOLDINGS LTD\n\nBrightwave Holdings Ltd thanks you. Call +44 7700 900123 or +447700900123.';
    const at = (value: string, type: Span['type']): Span => ({ start: text.indexOf(value), end: text.indexOf(value) + value.length, type, value, source: 'rule', confidence: 0.9 });
    const spans = [at('BRIGHTWAVE HOLDINGS LTD', 'ORG'), at('+44 7700 900123', 'PHONE')];
    const { sealed } = v.seal(text, spans);
    expect(sealed).not.toMatch(/brightwave|900123/i);
    expect(v.restore(sealed).text).toBe(text);
  });

  it('recase follows the occurrence', () => {
    expect(recase('disability', 'Disability', 'Tendinitis')).toBe('tendinitis');
    expect(recase('tendinitis', 'Tendinitis', 'Disability')).toBe('disability');
    expect(recase('ACME', 'Acme', 'Contoso')).toBe('CONTOSO');
    expect(recase('Acme', 'Acme', 'contoso')).toBe('contoso'); // exact occurrence: stored fake as is
    expect(recase('1234 5678 9012', '1234-5678-9012', '9876-5432-1098', 'IBAN')).toBe('9876 5432 1098');
  });
});
