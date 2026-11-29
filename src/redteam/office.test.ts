// Files written by Word, Excel and PowerPoint themselves (scripts/make-office-files.ps1 -> .eval-data/office,
// git-ignored; skipped when absent). Everything a reader sees must be read; everything hidden in them is
// called SECRET… and must not be. mammoth is a second, independent Word reader (dev only, never shipped).
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import mammoth from 'mammoth';
import { readDocument, type DocKind } from '../core/docs';
import { extractPdf } from '../core/docs/pdf';
import { nodeEyes, openPdf } from '../core/docs/testEyes';
import { AirlockSession } from '../core/pipeline';
import { composePrompt } from '../core/attachments';

const DIR = process.env.OFFICE_DIR ?? join(__dirname, '../../.eval-data/office');
const cloud: any = { configured: () => true, model: 'm', chat: async () => ({}) };
const load = (f: string) => new Uint8Array(readFileSync(join(DIR, f)));
const MAX = { maxChars: 200 * 1024 };
const read = async (f: string) => {
  const ext = f.split('.').pop()!;
  return ext === 'pdf' ? extractPdf(await openPdf(load(f)), nodeEyes(), MAX) : readDocument(ext as DocKind, load(f), MAX);
};

const WORD = ['Client: Julien Moreau, julien.moreau@example.net', 'Visible before  after hidden.', 'end white', 'end tiny', 'Nom\tEmail\tVille', 'Ana Ruiz\tana.ruiz@example.net\tLyon', 'Kept line.', 'Dossier Odile Marchand', 'Pied de page Karim Tazi', 'Footnote for Salma Ouazzani'];
const BOOK = ['Julien Moreau', '0661234567', '4539148803436467', '54000', 'julien.moreau@example.net', 'Ana Ruiz', 'Shown on blue', 'Call Salma Ouazzani'];
const DECK = ['Plan for Julien Moreau', 'Ana Ruiz', 'ana.ruiz@example.net', 'Grouped Hugo Bernard', 'Grouped two', 'Last slide'];

describe.skipIf(!existsSync(DIR))('real Office files', () => {
  const squash = (s: string) => s.replace(/\s+/g, ' ');
  it.each([
    ['word.docx', WORD, ['After the table', 'DELETED']],
    ['word.doc', WORD, []],
    ['word.rtf', WORD.filter((x) => !x.includes('\t')), []],
    ['word.odt', WORD, []],
    ['word.pdf', ['Julien Moreau', 'julien.moreau@example.net', 'end white', 'Ana Ruiz', 'Dossier Odile Marchand', 'Pied de page Karim Tazi', 'Footnote for Salma Ouazzani', 'Box text Hugo Bernard'], []],
    ['book.xlsx', [...BOOK, '1981-04-12'], []],
    ['book.ods', BOOK.filter((x) => !['Shown on blue'].includes(x)), []],
    ['deck.pptx', DECK, []],
    ['deck.odp', DECK, []],
    ['deck.pdf', DECK, []],
  ])('%s', async (f, visible, gone) => {
    const r = await read(f);
    const t = squash(r.text);
    // more can be left out below a text box than it covers (an old .doc does not say its spacing)
    const unsure = f === 'word.doc' ? /Nom|Ana|Lyon|Kept/ : f === 'word.odt' ? /Kept/ : /^$/;
    for (const v of visible.filter((x) => !unsure.test(x))) expect(t, r.text).toContain(squash(v));
    for (const g of gone) expect(t).not.toContain(g);
    const secrets = t.match(/SECRET\w+/g) ?? [];
    expect(secrets, r.text).toEqual([]);
    expect(r.hidden, 'hidden text is reported').toBeGreaterThan(0);
  });

  // Word files with a shape drawn over a line. The PDF is the truth: there the covered line alone is gone.
  const FORMATS = ['pdf', 'docx', 'odt', 'rtf', 'doc'];
  it.each(['on', 'below', 'above', 'fixed', 'label'].flatMap((c) => FORMATS.map((e) => `shape-${c}.${e}`)))('%s: the covered line is never read', async (f) => {
    const r = await read(f).catch((e) => (expect(e.name).toBe('DocError'), expect(f).toContain('fixed'), null));
    if (!r) return;
    expect(r.text).not.toContain('SECRETONE');
    expect(r.hidden).toBeGreaterThan(0);
    expect(r.text).toContain('Last visible line Z');
  });
  it.each(['behind', 'beside', 'empty', 'margin'].flatMap((c) => FORMATS.map((e) => `shape-${c}.${e}`)))('%s: a shape that hides nothing costs nothing', async (f) => {
    // what an old .doc or a fixed place cannot tell is refused or left out, never guessed
    if (/^shape-margin\.(?:odt|rtf|doc)$|^shape-empty\.doc$/.test(f)) return;
    const r = await read(f);
    expect(r.hidden).toBe(0);
    expect(r.text).toContain('SECRETONE');
    expect(r.text).toContain('Last visible line Z');
  });

  it.each(['locked.docx', 'locked.doc', 'locked.xlsx'])('%s is refused', async (f) => {
    await expect(read(f)).rejects.toThrow(/password-protected/);
  });

  it('reads every word mammoth reads (tracked and hidden text aside)', async () => {
    const m = (await mammoth.extractRawText({ buffer: Buffer.from(load('word.docx')) })).value;
    const ours = new Set(squash((await read('word.docx')).text).split(/[\s\t]+/));
    const missing = m.split(/\s+/).filter((w) => w && !ours.has(w) && !/SECRET/.test(w) && w !== 'black.'); // "end black." is under the black marker too
    expect(missing).toEqual([]);
  });

  it.each(['word.docx', 'word.doc', 'word.rtf', 'word.odt', 'word.pdf', 'book.xlsx', 'book.ods', 'deck.pptx', 'deck.odp', 'deck.pdf'])('%s is sealed and restores exactly', async (f) => {
    const prompt = composePrompt('Summarise', [{ ext: 'x', text: (await read(f)).text }]);
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(prompt, { useNano: false, policy: null });
    for (const real of ['Julien', 'Moreau', 'Ana Ruiz', 'ana.ruiz', 'Odile', 'Salma', 'Ouazzani', '4539148803436467', '0661234567']) expect(p.sealed).not.toContain(real);
    expect(s.vault.restore(p.sealed).text).toBe(prompt);
  });
});
