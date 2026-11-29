// PDF and Word files: read on this device, sealed like typed text, and safe against hostile files.
import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { composePrompt, readAttachment, MAX_DOC_BYTES } from './attachments';
import { docxText, docxXmlText, zipEntries } from './docx';
import { extractPdf, MAX_OCR_PAGES, MAX_PAGES, type PdfDoc } from './pdf';
import { pdfLines, pdfPageText, type PdfPiece } from './pdfText';
import { nanoChunks } from './detect/nano';
import { AirlockSession, type CloudPort } from './pipeline';

const cloud: CloudPort = { configured: () => true, model: 'mock', chat: async (_h, s) => ({ text: s, source: 'mock' }) };
const enc = new TextEncoder();

/** A ZIP writer, with knobs to lie about what is inside. */
function zip(files: Record<string, string | Uint8Array>, o: { flags?: number; store?: boolean; count?: number } = {}): Uint8Array {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const raw = typeof body === 'string' ? enc.encode(body) : body;
    const data = o.store ? Buffer.from(raw) : deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(o.store ? 0 : 8, 8);
    local.writeUInt16LE(Buffer.byteLength(name), 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(o.flags ?? 0, 8);
    c.writeUInt16LE(o.store ? 0 : 8, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(10, 24); // declared inflated size: a lie, on purpose
    c.writeUInt16LE(Buffer.byteLength(name), 28);
    c.writeUInt32LE(at, 42);
    central.push(c, Buffer.from(name));
    chunks.push(local, Buffer.from(name), data);
    at += 30 + Buffer.byteLength(name) + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(o.count ?? Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...chunks, cd, end]));
}

const r = (t: string, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]) => `<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>${runs.join('')}</w:p>`;
const body = (x: string) => `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${x}</w:body></w:document>`;
const docx = (x: string, more: Record<string, string> = {}) => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': body(x), ...more });
const asFile = (b: Uint8Array, name: string, type = '') => new File([b as BlobPart], name, { type });

describe('Word files', () => {
  it('joins a value that Word split into runs, and keeps paragraphs, tabs and entities', () => {
    expect(docxXmlText(body(p(r('Client: Jul'), r('ien Mor'), r('eau')) + p('<w:r><w:t>A &amp; B</w:t><w:tab/><w:t>&#233;t&#xE9;</w:t></w:r>')))).toBe('Client: Julien Moreau\nA & B\tété');
  });
  it('tables become rows with their headers, nested tables included', () => {
    const tc = (x: string) => `<w:tc><w:tcPr/>${x}</w:tc>`;
    const tr = (...c: string[]) => `<w:tr>${c.map((x) => tc(p(r(x)))).join('')}</w:tr>`;
    expect(docxXmlText(body(`<w:tbl>${tr('Name', 'Email')}${tr('Odile Marchand', 'odile@x.fr')}</w:tbl>`))).toBe('Name\tEmail\nOdile Marchand\todile@x.fr');
    expect(docxXmlText(body(`<w:tbl><w:tr>${tc(`<w:tbl>${tr('in', 'ner')}</w:tbl>`)}${tc(p(r('out')))}</w:tr></w:tbl>`))).toBe('in ner\tout');
  });
  it('does not read what the user does not see: hidden text, deletions, moves, the fallback copy', () => {
    const x =
      p(r('seen'), r(' HIDDEN', '<w:vanish/>'), r(' shown', '<w:vanish w:val="0"/>')) +
      p('<w:del w:id="1"><w:r><w:delText>DELETED</w:delText><w:t>GONE</w:t></w:r></w:del>', '<w:moveFrom><w:r><w:t>MOVED</w:t></w:r></w:moveFrom>', r('kept')) +
      '<mc:AlternateContent><mc:Choice><w:p><w:r><w:t>box</w:t></w:r></w:p></mc:Choice><mc:Fallback><w:p><w:r><w:t>BOX AGAIN</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent>' +
      p('<w:r><w:instrText>HYPERLINK SECRET</w:instrText></w:r>');
    expect(docxXmlText(body(x))).toBe('seen shown\nkept\nbox');
  });
  it('reads headers, notes and footers, each repeated header once', async () => {
    const part = (t: string) => `<w:hdr>${p(r(t))}</w:hdr>`;
    const text = await docxText(docx(p(r('Body')), { 'word/header1.xml': part('Dossier Ana Ruiz'), 'word/header2.xml': part('Dossier Ana Ruiz'), 'word/footnotes.xml': part('note'), 'word/footer1.xml': part('foot'), 'word/comments.xml': part('COMMENT'), 'docProps/core.xml': part('AUTHOR') }));
    expect(text).toBe('Dossier Ana Ruiz\n\nBody\n\nnote\n\nfoot');
  });
  it('is sealed like typed text, round trip included, and the file name never leaves', async () => {
    const x = p(r('Contract between '), r('Odile '), r('Marchand'), r(' and the bank.')) + p(r('Email: odile@marchand.fr')) + p(r('IBAN: FR76 3000 6000 0112 3456 7890 189'));
    const got = await readAttachment(asFile(docx(x), 'Contrat_Odile_Marchand.docx'));
    if (!got.ok) throw new Error(got.reason);
    const prompt = composePrompt('Summarise', [got.file]);
    expect(prompt).toContain('--- file-1.docx ---');
    const s = new AirlockSession(cloud, false);
    const out = await s.prepare(prompt, { useNano: false, policy: null });
    expect(out.gate.passed).toBe(true);
    for (const real of ['Odile', 'Marchand', 'odile@marchand.fr', 'FR76 3000']) expect(out.sealed).not.toContain(real);
    expect(s.vault.restore(out.sealed).text).toBe(prompt);
  });

  it('refuses what it cannot read, with a reason', async () => {
    const why = async (b: Uint8Array, name = 'x.docx') => {
      const g = await readAttachment(asFile(b, name));
      return g.ok ? 'ok' : g.reason;
    };
    expect(await why(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toMatch(/password-protected/);
    expect(await why(zip({ 'word/document.xml': 'x' }, { flags: 1 }))).toMatch(/password-protected/);
    expect(await why(zip({ 'xl/workbook.xml': 'x' }))).toMatch(/not a \.docx/);
    expect(await why(enc.encode('just text'))).toMatch(/not a \.docx/);
    expect(await why(docx(''))).toMatch(/No text/);
    expect(await why(docx(p(r('a'.repeat(300_000)))))).toMatch(/Too much text/);
    expect(await why(docx('').subarray(0, 60))).toMatch(/damaged/);
    for (const n of ['a.doc', 'a.docm', 'a.xlsx', 'a.pptx']) expect(await why(enc.encode('x'), n)).not.toBe('ok');
  });
  it('a zip bomb is stopped while it inflates, whatever size it declares', async () => {
    const bomb = docx('<w:p>' + ' '.repeat(60 * 1024 * 1024) + '</w:p>');
    expect(bomb.length).toBeLessThan(200_000);
    const t = performance.now();
    await expect(docxText(bomb)).rejects.toThrow(/too large once unpacked/);
    expect(performance.now() - t).toBeLessThan(3000);
    await expect(docxText(zip({ 'word/document.xml': new Uint8Array(9 * 1024 * 1024) }, { store: true }))).rejects.toThrow(/too large/);
  });
  it('lying ZIP headers and entity tricks are refused, never followed', async () => {
    const good = docx(p(r('x')));
    for (let i = 0; i < good.length; i += 3) {
      const bad = good.slice();
      bad[i] ^= 0xff;
      await docxText(bad).catch((e) => expect(e.name).toBe('DocError'));
    }
    expect(() => zipEntries(zip({ a: 'x' }, { count: 5000 }))).toThrow(/too many parts/);
    expect(() => docxXmlText('<!DOCTYPE x [<!ENTITY a "b">]><w:p><w:r><w:t>&a;</w:t></w:r></w:p>')).toThrow();
    expect(docxXmlText(body(p(r('&xxe; &#0; &#55296; &#x110000;'))))).toBe('&xxe;');
  });
  it('hostile XML stays linear', () => {
    const n = 200_000;
    const t = performance.now();
    for (const x of ['<'.repeat(n), '<w:p>'.repeat(n), '<w:tc>'.repeat(n), '</w:tc>'.repeat(n), '<w:tr><w:tc>'.repeat(n / 2), '<w:t>' + '&'.repeat(n), '<w:t>' + '&#'.repeat(n), '<w:r><w:vanish ' + 'val= '.repeat(n) + '/>', '<!--'.repeat(n), '<w:del>'.repeat(n), '<w:p/>'.repeat(n), '<w:r><w:t>' + ' \n'.repeat(n) + 'x'])
      docxXmlText(x);
    expect(performance.now() - t).toBeLessThan(4000);
  });
});

// ---------- PDF ----------
const piece = (str: string, x: number, y: number, o: Partial<PdfPiece> = {}): PdfPiece => ({ str, x, y, width: str.length * 5, height: 10, eol: false, ...o });

describe('PDF layout', () => {
  it('joins the lines a page wrapped, so a name cut in two reaches the detectors whole', () => {
    const l1 = 'This agreement is made today between the bank and Julien';
    const text = pdfPageText([piece(l1, 50, 700, { eol: true }), piece('Moreau, who lives in Lyon.', 50, 688, { eol: true }), piece('Signed', 50, 640, { eol: true })]);
    expect(text).toBe(`${l1} Moreau, who lives in Lyon.\n\nSigned`);
    expect(pdfPageText([piece('A long enough first line that ends with Monsieur Jean-', 50, 700, { eol: true }), piece('Pierre Moreau', 50, 688, { eol: true })])).toContain('Jean-Pierre Moreau');
  });
  it('keeps short lines, labels and list items apart, and columns as tabs', () => {
    expect(pdfPageText([piece('Julien Moreau', 50, 700, { eol: true }), piece('Directeur', 50, 688, { eol: true })])).toBe('Julien Moreau\nDirecteur');
    const long = 'This is a line which is clearly long enough to wrap here';
    expect(pdfPageText([piece(long, 50, 700, { eol: true }), piece('Email: a@b.fr', 50, 688, { eol: true })])).toBe(`${long}\nEmail: a@b.fr`);
    expect(pdfLines([piece('Name', 50, 700), piece('Odile', 250, 700), piece('Marchand', 278, 700)]).map((l) => l.text)).toEqual(['Name\tOdile Marchand']);
  });
  it('odd geometry never throws and stays fast', () => {
    const t = performance.now();
    pdfPageText(Array.from({ length: 50_000 }, (_, i) => piece(i % 3 ? 'x' : ' ', NaN, i % 7 ? Infinity : -i, { width: -1, height: 0 })));
    pdfPageText(Array.from({ length: 50_000 }, (_, i) => piece('word ', i * 30, 700)));
    pdfPageText([piece(' '.repeat(200_000) + 'x' + ' '.repeat(200_000) + '-', 0, 0, { eol: true }), piece('\t'.repeat(200_000), 0, 0)]);
    expect(performance.now() - t).toBeLessThan(2500);
  });
});

/** A small real PDF: one content stream per page. */
function pdf(pages: string[], o: { extra?: string[]; pageMore?: string } = {}): Uint8Array {
  const objs: string[] = ['<< /Type /Catalog /Pages 2 0 R' + (o.extra ? ' /AcroForm << /Fields [6 0 R] >>' : '') + ' >>'];
  const first = 4 + (o.extra?.length ? 2 + o.extra.length : 0);
  objs.push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  if (o.extra) objs.push('null', 'null', ...o.extra);
  for (const [i, c] of pages.entries()) {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${first + i * 2 + 1} 0 R ${o.pageMore ?? ''} >>`);
    objs.push(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  }
  let out = '%PDF-1.7\n';
  const off: number[] = [];
  objs.forEach((x, i) => {
    off.push(out.length);
    out += `${i + 1} 0 obj\n${x}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return enc.encode(out);
}
const show = (...lines: string[]) => `BT /F1 12 Tf 14 TL 50 700 Td ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;

async function open(b: Uint8Array): Promise<PdfDoc> {
  const { getDocument } = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as any;
  return getDocument({ data: b.slice(), verbosity: 0, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
}
const noOcr = async () => '';
const MAX = { maxChars: 200 * 1024 };

describe('PDF files', () => {
  it('reads the text of every page, then it is sealed like typed text', async () => {
    const got = await extractPdf(await open(pdf([show('Client: Odile Marchand', 'Email: odile@marchand.fr', 'Please review the attached contract today.'), show('IBAN: FR76 3000 6000 0112 3456 7890 189', 'Second page of this document, with enough text.')])), noOcr, MAX);
    expect(got).toMatchObject({ pages: 2, ocrPages: 0 });
    const prompt = composePrompt('Summarise', [{ ext: 'pdf', text: got.text }]);
    const s = new AirlockSession(cloud, false);
    const out = await s.prepare(prompt, { useNano: false, policy: null });
    expect(out.gate.passed).toBe(true);
    for (const real of ['Odile', 'Marchand', 'odile@marchand.fr', 'FR76 3000']) {
      expect(prompt).toContain(real);
      expect(out.sealed).not.toContain(real);
    }
    expect(s.vault.restore(out.sealed).text).toBe(prompt);
  });
  it('reads what was typed into form fields, not password fields', async () => {
    const field = (name: string, value: string, ff = 0) => `<< /Type /Annot /Subtype /Widget /FT /Tx /Ff ${ff} /T (${name}) /V (${value}) /Rect [50 500 300 520] /F 4 >>`;
    const got = await extractPdf(await open(pdf([show('Form to fill in, with more than fifty letters and digits of text in it.')], { extra: [field('Full name', 'Ana Ruiz'), field('pass', 'hunter2!', 8192)], pageMore: '/Annots [6 0 R 7 0 R]' })), noOcr, MAX);
    expect(got.text).toContain('Full name: Ana Ruiz');
    expect(got.text).not.toContain('hunter2');
  });
  it('a page without text is read by the on-device OCR, up to a limit', async () => {
    const got = await extractPdf(await open(pdf([show('p. 1'), show('A page with its own text, which is long enough to be taken exactly as it is.')])), async () => 'Scanned letter from Ana Ruiz', MAX);
    expect(got).toMatchObject({ pages: 2, ocrPages: 1 });
    expect(got.text).toMatch(/^Scanned letter from Ana Ruiz\n\nA page/);
    const scan = { numPages: MAX_OCR_PAGES + 1, getPage: async () => ({ getTextContent: async () => ({ items: [] }), getAnnotations: async () => [] }) };
    await expect(extractPdf(scan, noOcr, MAX)).rejects.toThrow(/scanned pages/);
  });
  it('limits: pages, text, and a stop asked by the user', async () => {
    const page = { getTextContent: async () => ({ items: [{ str: 'x'.repeat(5000), transform: [1, 0, 0, 1, 0, 0], width: 1, height: 1 }] }), getAnnotations: async () => [] };
    await expect(extractPdf({ numPages: MAX_PAGES + 1, getPage: async () => page }, noOcr, MAX)).rejects.toThrow(/pages/);
    await expect(extractPdf({ numPages: MAX_PAGES, getPage: async () => page }, noOcr, MAX)).rejects.toThrow(/Too much text/);
    const ac = new AbortController();
    ac.abort();
    await expect(extractPdf({ numPages: 1, getPage: async () => page }, noOcr, { ...MAX, signal: ac.signal })).rejects.toThrow(/Stopped/);
  });
  it('a renamed file is refused before any parser sees it, and so is a huge one', async () => {
    const no = await readAttachment(asFile(enc.encode('MZ not a pdf'), 'cv.pdf', 'application/pdf'));
    expect(!no.ok && no.reason).toMatch(/not a PDF/);
    const big = await readAttachment(asFile(new Uint8Array(MAX_DOC_BYTES + 1), 'big.pdf'));
    expect(!big.ok && big.reason).toMatch(/Too large/);
  });
});

describe('long documents and Gemini Nano', () => {
  it('prompts are cut between words, and cover the whole text', () => {
    const text = 'Julien Moreau '.repeat(2000);
    const chunks = nanoChunks(text);
    expect(chunks.map((c) => c.chunk).join('')).toBe(text);
    for (const c of chunks.slice(0, -1)) expect(c.chunk).toMatch(/\s$/);
    expect(nanoChunks('x'.repeat(9000)).map((c) => c.chunk.length)).toEqual([4000, 4000, 1000]);
    expect(nanoChunks('')).toEqual([]);
  });
});
