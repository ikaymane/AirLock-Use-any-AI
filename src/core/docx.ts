// Word (.docx) text, read on this device with no dependency: a .docx is a ZIP of XML files. Only the text
// is taken: no macro, link, image, comment or document property is read, and nothing is ever executed.
// Hostile files: sizes are capped while inflating (zip bombs), the XML reader is one linear pass with no
// entity expansion (no XXE, no "billion laughs"), and nothing recurses.
// Not read on purpose: deleted / moved-away tracked changes and hidden text, which the user does not see.

const MAX_ENTRIES = 4000;
const MAX_PART = 8 * 1024 * 1024; // one inflated XML part
const MAX_INFLATED = 16 * 1024 * 1024; // all the parts we read

/** A document that cannot be read; the message is shown to the user as it is. */
export class DocError extends Error {
  name = 'DocError';
}

interface Entry {
  name: string;
  method: number;
  size: number; // compressed
  offset: number;
}

const BROKEN = 'This Word file is damaged or is not a .docx file.';

/** ZIP central directory (no zip64: a document that needs it is far over our limits). */
export function zipEntries(b: Uint8Array): Entry[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= 0 && i >= b.length - 22 - 0xffff; i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new DocError(BROKEN);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  if (count > MAX_ENTRIES) throw new DocError('This Word file has too many parts to be read safely.');
  const out: Entry[] = [];
  const utf8 = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new DocError(BROKEN);
    const nameLen = v.getUint16(p + 28, true);
    const name = utf8.decode(b.subarray(p + 46, p + 46 + nameLen));
    if (v.getUint16(p + 8, true) & 1) throw new DocError('This Word file is password-protected.');
    out.push({ name, method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), offset: v.getUint32(p + 42, true) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

async function inflate(b: Uint8Array, e: Entry, cap: number): Promise<Uint8Array> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (e.offset + 30 > b.length || v.getUint32(e.offset, true) !== 0x04034b50) throw new DocError(BROKEN);
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  if (start + e.size > b.length) throw new DocError(BROKEN);
  const data = b.subarray(start, start + e.size);
  const tooBig = () => new DocError('This Word file is too large once unpacked.');
  if (e.method === 0) {
    if (data.length > cap) throw tooBig();
    return data;
  }
  if (e.method !== 8) throw new DocError(BROKEN);
  // the declared size can lie: count what actually comes out, and stop there
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const r = await reader.read().catch(() => {
      throw new DocError(BROKEN);
    });
    if (r.done) break;
    n += r.value.length;
    if (n > cap) {
      void reader.cancel().catch(() => {});
      throw tooBig();
    }
    parts.push(r.value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const x of parts) {
    out.set(x, at);
    at += x.length;
  }
  return out;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(lt|gt|amp|quot|apos));/g, (_, d, h, n) => {
    if (n) return NAMED[n];
    const c = d ? Number(d) : parseInt(h, 16);
    return c > 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff) ? String.fromCodePoint(c) : '';
  });

const OFF = /\bval="(?:0|false|off)"|\bval='(?:0|false|off)'/;

/** Text of one WordprocessingML part. Tables come out as TSV rows, so columns keep their headers. */
export function docxXmlText(xml: string): string {
  // where text goes: the document, or the table cell being read (tables nest)
  const bufs: string[][] = [[]];
  const rows: string[][] = [];
  let run: string[] | null = null; // text of the current run, dropped if it turns out hidden
  let hidden = false;
  let inText = false;
  let skip = 0; // inside an element whose text must not be read
  let skipName = '';
  const put = (s: string) => (run ?? bufs[bufs.length - 1]).push(s);
  const flushRun = () => {
    const r = run;
    run = null;
    if (r && !hidden) for (const s of r) bufs[bufs.length - 1].push(s);
    hidden = false;
  };

  for (let i = 0; i < xml.length; ) {
    const lt = xml.indexOf('<', i);
    if (inText && !skip && lt !== i) put(unescapeXml(xml.slice(i, lt < 0 ? xml.length : lt)));
    if (lt < 0) break;
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4);
      if (e < 0) break;
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      if (e < 0) break;
      if (inText && !skip) put(xml.slice(lt + 9, e));
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<!', lt)) throw new DocError(BROKEN); // a DOCTYPE: Word never writes one
    const gt = xml.indexOf('>', lt);
    if (gt < 0) break;
    const closing = xml[lt + 1] === '/';
    const selfClosing = xml[gt - 1] === '/';
    const tag = xml.slice(lt + (closing ? 2 : 1), gt);
    const name = /^[^\s/>]*/.exec(tag)![0];
    const local = name.slice(name.indexOf(':') + 1);
    i = gt + 1;

    if (skip) {
      if (name === skipName && !selfClosing) skip += closing ? -1 : 1;
      continue;
    }
    if (!closing && !selfClosing && (local === 'Fallback' || local === 'moveFrom' || local === 'del')) {
      skip = 1; // Fallback repeats what Choice already says
      skipName = name;
      continue;
    }
    switch (local) {
      case 't':
        inText = !closing && !selfClosing;
        break;
      case 'r':
        flushRun();
        if (!closing && !selfClosing) run = [];
        break;
      case 'vanish':
        if (run && !closing && !OFF.test(tag)) hidden = true;
        break;
      case 'tab':
      case 'ptab':
        if (run && !closing) put('\t');
        break;
      case 'br':
      case 'cr':
        if (run && !closing) put('\n');
        break;
      case 'noBreakHyphen':
        if (run && !closing) put('-');
        break;
      case 'p':
        flushRun();
        if (closing) put('\n');
        break;
      case 'tr':
        flushRun();
        if (closing) {
          const cells = rows.pop();
          if (cells?.some(Boolean)) bufs[bufs.length - 1].push(cells.join('\t') + '\n');
        } else if (!selfClosing) rows.push([]);
        break;
      case 'tc':
        flushRun();
        if (closing && bufs.length > 1 && rows.length) rows[rows.length - 1].push(bufs.pop()!.join('').replace(/\s+/g, ' ').trim());
        else if (!closing && !selfClosing) bufs.push([]);
        break;
    }
  }
  flushRun();
  const all = bufs.map((b) => b.join('')).join('\n');
  return all
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const decodeXml = (b: Uint8Array) =>
  new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);

/** The text of a .docx: headers, body, notes, footers. Throws DocError with a reason the user can read. */
export async function docxText(b: Uint8Array): Promise<string> {
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new DocError('This Word file is password-protected, or an old .doc: save it as .docx without a password.');
  if (b[0] !== 0x50 || b[1] !== 0x4b) throw new DocError(BROKEN);
  const entries = zipEntries(b);
  const part = (re: RegExp) => entries.filter((e) => re.test(e.name)).slice(0, 20);
  const body = part(/^word\/document\d{0,3}\.xml$/).slice(0, 1);
  if (!body.length) throw new DocError(BROKEN);
  const wanted = [...part(/^word\/header\d{0,3}\.xml$/), ...body, ...part(/^word\/(?:footnotes|endnotes)\.xml$/), ...part(/^word\/footer\d{0,3}\.xml$/)];
  let left = MAX_INFLATED;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of wanted) {
    const raw = await inflate(b, e, Math.min(MAX_PART, left));
    left -= raw.length;
    const text = docxXmlText(decodeXml(raw));
    if (text && !seen.has(text)) {
      seen.add(text); // first / even / odd headers repeat
      out.push(text);
    }
  }
  return out.join('\n\n');
}
