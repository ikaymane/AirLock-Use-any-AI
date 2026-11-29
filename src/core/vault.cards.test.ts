import { describe, expect, it } from 'vitest';
import { detectSync } from './detect';
import { Vault } from './vault';

/** A card number that passes Luhn, made from a counter. */
function card(n: number): string {
  const body = '4' + String(n).padStart(14, '7');
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(body[14 - i]);
    if (i % 2 === 0) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return (body + ((10 - (sum % 10)) % 10)).replace(/(\d{4})(?=\d)/g, '$1 ');
}

describe('many cards in one session', () => {
  it('every one gets its own well-formed twin, and all come back', () => {
    const v = new Vault();
    const cards = Array.from({ length: 12 }, (_, i) => card(1001 + i * 37));
    const text = cards.map((c, i) => `Card ${i + 1}: ${c}.`).join('\n');
    const { sealed } = v.seal(text, detectSync(text, { policy: null }));
    for (const c of cards) expect(sealed).not.toContain(c);
    const twins = [...v.entries.values()].filter((e) => e.type === 'CARD').map((e) => e.fake);
    expect(new Set(twins).size).toBe(12);
    for (const t of twins) expect(t.replace(/\D/g, '').length, t).toBeGreaterThanOrEqual(15);
    for (const t of twins) expect(t, t).toMatch(/^[\d ]+$/);
    expect(v.restore(sealed).text).toBe(text);
  });
});
