// The three sample files judges can try (public/samples, made by scripts/make-samples.py), read by the app's own
// readers: what the eye sees is read, what is hidden stays behind, and nothing personal is in their properties.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { composePrompt } from './attachments';
import { readDocument, type DocKind } from './docs';
import { extractPdf } from './docs/pdf';
import { nodeEyes, openPdf } from './docs/testEyes';
import { AirlockSession } from './pipeline';

const DIR = join(__dirname, '../../public/samples');
const MAX = { maxChars: 200 * 1024 };
const bytes = (f: string) => new Uint8Array(readFileSync(join(DIR, f)));
const read = async (f: string) => {
  const ext = f.split('.').pop()!;
  return ext === 'pdf' ? extractPdf(await openPdf(bytes(f)), nodeEyes(), MAX) : readDocument(ext as DocKind, bytes(f), MAX);
};

describe('sample files', () => {
  it.each([
    ['contract-black-box.pdf', ['Salma Ouazzani', '+212 661 23 45 67', 'MA64 0115 1900 0001 2050 0053 4921', 'The work starts on 1 March'], ['Odile', 'Marchandeau', '19AB48213', 'Internal note', '12 400'], ['Salma Ouazzani', '661 23 45 67', '0053 4921']],
    ['letter-hidden-text.docx', ['Naima Berrada', 'AB123456', '06 12 45 78 90', 'The reception desk'], ['Do not tell', 'second test', 'Teskel Aumard', 'White text'], ['Naima Berrada', 'AB123456', '06 12 45 78 90']],
    ['staff-hidden-column.xlsx', ['Julien Moreau', 'nisrine.tounsi@example.org', 'E-49002', 'Yskra Olbemar'], ['41200', '38900', '52600', '47300', 'Layoffs', 'end of June'], ['Julien Moreau', 'nisrine.tounsi', 'Emily Carter', 'Yskra Olbemar', 'E-49002']],
  ])('%s', async (f, seen, hidden, personal) => {
    const r = await read(f);
    for (const s of seen) expect(r.text).toContain(s);
    for (const h of hidden) expect(r.text).not.toContain(h);
    expect(r.hidden).toBeGreaterThan(0);
    // and what would leave, with the rules alone
    const session = new AirlockSession({ configured: () => true, model: 'm', chat: async () => ({ text: '', source: '' }) }, false);
    const file = { id: '1', name: f, ext: f.split('.').pop()!, size: 1, text: r.text };
    const p = await session.prepare(composePrompt('Summarise this file.', [file]), { useNano: false, policy: null });
    expect(p.gate.passed).toBe(true);
    for (const v of personal) expect(p.sealed, p.sealed).not.toContain(v);
    expect(p.sealed).not.toContain(f);
  });

  it('no name, company or date of ours in their properties', () => {
    for (const f of ['contract-black-box.pdf', 'letter-hidden-text.docx', 'staff-hidden-column.xlsx']) {
      const raw = Buffer.from(bytes(f)).toString('latin1');
      expect(raw).not.toMatch(/Aymane|Nassime|openpyxl|Dell|ReportLab PDF Library/i);
    }
  });
});
