// Word 97-2003 (.doc): an OLE compound file whose text is a list of pieces ([MS-DOC], [MS-CFB]).
// Only the text and the few character properties that hide it are read: no macro, object, picture or field
// code. Every offset is checked, chains cannot loop, and nothing recurses.
import { type Cover, uncovered } from './cover';
import { cleanLines, DocError, type DocRead } from './zip';

const BROKEN = 'This file is damaged and could not be read.';

/** Streams of an OLE compound file, by name. */
function cfb(b: Uint8Array): (name: string) => Uint8Array | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = (o: number) => {
    if (o < 0 || o + 4 > b.length) throw new DocError(BROKEN);
    return v.getUint32(o, true);
  };
  if (b.length < 512 || u32(0) !== 0xe011cfd0 || u32(4) !== 0xe11ab1a1) throw new DocError('This is not an old Word file.');
  const size = 1 << v.getUint16(30, true);
  const miniSize = 1 << v.getUint16(32, true);
  if ((size !== 512 && size !== 4096) || miniSize !== 64) throw new DocError(BROKEN);
  const at = (s: number) => (s + 1) * size;
  const maxSectors = Math.floor(b.length / size) + 1;
  // FAT sectors: 109 in the header, more in a chain
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = u32(76 + i * 4);
    if (s < 0xfffffffa) fatSectors.push(s);
  }
  let d = u32(68);
  for (let n = 0; d < 0xfffffffa && n < maxSectors; n++) {
    for (let i = 0; i < size / 4 - 1; i++) {
      const s = u32(at(d) + i * 4);
      if (s < 0xfffffffa) fatSectors.push(s);
    }
    d = u32(at(d) + size - 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors.slice(0, maxSectors)) for (let i = 0; i < size / 4; i++) fat.push(u32(at(s) + i * 4));
  const chain = (start: number, table: number[], limit: number) => {
    const out: number[] = [];
    for (let s = start; s < 0xfffffffa; s = table[s] ?? 0xffffffff) {
      out.push(s);
      if (out.length > limit) throw new DocError(BROKEN); // a loop
    }
    return out;
  };
  const read = (start: number, length: number) => {
    const out = new Uint8Array(Math.min(length, b.length));
    let n = 0;
    for (const s of chain(start, fat, maxSectors)) {
      if (n >= out.length) break;
      const part = b.subarray(at(s), Math.min(at(s) + size, at(s) + out.length - n));
      out.set(part, n);
      n += size;
    }
    return out;
  };
  const dirBytes = read(u32(48), chain(u32(48), fat, maxSectors).length * size);
  const dv = new DataView(dirBytes.buffer);
  const entries = new Map<string, { start: number; length: number }>();
  let root = { start: 0xfffffffe, length: 0 };
  for (let o = 0; o + 128 <= dirBytes.length && entries.size < 5000; o += 128) {
    const type = dirBytes[o + 66];
    const nameLen = Math.min(64, dv.getUint16(o + 64, true));
    const name = new TextDecoder('utf-16le').decode(dirBytes.subarray(o, o + Math.max(0, nameLen - 2)));
    const e = { start: dv.getUint32(o + 116, true), length: dv.getUint32(o + 120, true) };
    if (type === 5) root = e;
    else if (type === 2 && !entries.has(name)) entries.set(name, e);
  }
  const mini = read(root.start, root.length);
  const miniFatStart = u32(60);
  const miniFat: number[] = [];
  if (miniFatStart < 0xfffffffa) for (const s of chain(miniFatStart, fat, maxSectors)) for (let i = 0; i < size / 4; i++) miniFat.push(u32(at(s) + i * 4));
  return (name) => {
    const e = entries.get(name);
    if (!e) return null;
    if (e.length >= 4096) return read(e.start, e.length);
    const out = new Uint8Array(e.length);
    let n = 0;
    for (const s of chain(e.start, miniFat, 4096)) {
      if (n >= out.length) break;
      out.set(mini.subarray(s * 64, Math.min(s * 64 + 64, s * 64 + out.length - n)), n);
      n += 64;
    }
    return out;
  };
}

const OPERAND = [1, 1, 2, 4, 2, 2, -1, 3];

/** Character ranges (file offsets) the reader of the document does not see. */
function hiddenRanges(word: Uint8Array, table: Uint8Array, fc: number, lcb: number): [number, number][] {
  const out: [number, number][] = [];
  if (lcb < 12 || fc + lcb > table.length) return out;
  const t = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const w = new DataView(word.buffer, word.byteOffset, word.byteLength);
  const n = Math.floor((lcb - 4) / 8);
  for (let i = 0; i < n; i++) {
    const page = (t.getUint32(fc + (n + 1) * 4 + i * 4, true) & 0x3fffff) * 512;
    if (page + 512 > word.length) continue;
    const runs = word[page + 511];
    if ((runs + 1) * 4 + runs > 511) continue;
    for (let r = 0; r < runs; r++) {
      const a = w.getUint32(page + r * 4, true);
      const b = w.getUint32(page + (r + 1) * 4, true);
      const off = word[page + (runs + 1) * 4 + r] * 2;
      if (!off) continue;
      const len = word[page + off];
      let hidden = false;
      let white = false;
      let back = false;
      let marker = false; // black highlight
      let ink = false; // an explicit colour that is not black
      for (let p = page + off + 1, end = Math.min(p + len, page + 511); p + 2 <= end; ) {
        const sprm = w.getUint16(p, true);
        p += 2;
        const size = OPERAND[sprm >> 13] >= 0 ? OPERAND[sprm >> 13] : 1 + (word[p] ?? 0);
        const v = word[p];
        if (sprm === 0x083c || sprm === 0x0800 || sprm === 0x0818) hidden = v === 1 || v === 0x81 ? true : v === 0 ? false : hidden; // sprmCFVanish, deleted, sprmCFSpecVanish
        else if (sprm === 0x4a43 && p + 2 <= word.length) hidden ||= w.getUint16(p, true) <= 4; // sprmCHps
        else if (sprm === 0x2a42) (white = v === 8), (ink = v > 1); // sprmCIco
        else if (sprm === 0x6870 && p + 4 <= word.length) (white = w.getUint32(p, true) === 0x00ffffff), (ink = ![0, 0xff000000].includes(w.getUint32(p, true))); // sprmCCv
        else if (sprm === 0x2a0c) (back = v !== 0), (marker = v === 1); // highlight
        else if (sprm === 0x4866 || sprm === 0xca71) back = true; // shading
        p += size;
      }
      if (hidden || (white && !back) || (marker && !ink)) out.push([a, b]);
    }
  }
  return out.sort((x, y) => x[0] - y[0]);
}

/** Shapes in front of the text ([MS-DOC] PlcfSpa): where they hang, as character positions. */
function floatingShapes(table: Uint8Array, fc: number, lcb: number): { cp: number; top: number | null; height: number }[] {
  if (lcb < 34 || fc + lcb > table.length) return [];
  const t = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const n = Math.min(2000, Math.floor((lcb - 4) / 30));
  const out: { cp: number; top: number | null; height: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p = fc + (n + 1) * 4 + i * 26;
    const top = t.getInt32(p + 8, true) / 20;
    const bottom = t.getInt32(p + 16, true) / 20;
    const flags = t.getUint16(p + 20, true);
    const by = (flags >> 3) & 3; // 0 margin, 1 page, 2 paragraph
    const wrap = (flags >> 5) & 15; // 3: the text does not flow around it
    if ((wrap !== 3 && wrap !== 5) || flags & 0x4000) continue; // beside the text, or behind it
    // whether it is filled is in the drawing data: taken as filled
    out.push({ cp: t.getUint32(fc + i * 4, true), top: by === 2 ? top : null, height: bottom - top });
  }
  return out;
}

export function readDoc(bytes: Uint8Array, maxChars: number): DocRead {
  const stream = cfb(bytes);
  if (stream('EncryptedPackage')) throw new DocError('This file is password-protected.');
  const word = stream('WordDocument');
  if (!word || word.length < 0x1aa) throw new DocError('This is not a Word file.');
  const w = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (w.getUint16(0, true) !== 0xa5ec) throw new DocError('This Word file is too old to be read: save it as .docx.');
  const flags = w.getUint16(0x0a, true);
  if (flags & 0x0100) throw new DocError('This file is password-protected.');
  const table = stream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw new DocError(BROKEN);
  const t = new DataView(table.buffer, table.byteOffset, table.byteLength);
  // body, footnotes, headers, macros, comments, endnotes, text boxes, header text boxes; comments are not read
  const ccp = [0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64, 0x68].map((o) => w.getUint32(o, true));
  const total = ccp.reduce((a, b) => a + b, 0);
  const before = (n: number) => ccp.slice(0, n).reduce((a, b) => a + b, 0);
  const unread = [before(3), before(5)];
  if (total > 20_000_000) throw new DocError(BROKEN);
  const fcClx = w.getUint32(0x1a2, true);
  const lcbClx = w.getUint32(0x1a6, true);
  if (fcClx + lcbClx > table.length) throw new DocError(BROKEN);
  let p = fcClx;
  const end = fcClx + lcbClx;
  while (p < end && table[p] === 1) p += 3 + t.getUint16(p + 1, true);
  if (p + 5 > end || table[p] !== 2) throw new DocError(BROKEN);
  const lcb = t.getUint32(p + 1, true);
  p += 5;
  if (p + lcb > table.length || lcb < 16) throw new DocError(BROKEN);
  const pieces = Math.floor((lcb - 4) / 12);
  const unseen = hiddenRanges(word, table, w.getUint32(0xfa, true), w.getUint32(0xfe, true));
  const isUnseen = (a: number): number => {
    let lo = 0;
    let hi = unseen.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (a < unseen[m][0]) hi = m - 1;
      else if (a >= unseen[m][1]) lo = m + 1;
      else return unseen[m][1];
    }
    return 0;
  };
  const cp1252 = new TextDecoder('windows-1252');
  const out: string[] = [];
  let hidden = 0;
  let lastHidden = false;
  let field = 0; // inside a field's code
  const fieldSeen: boolean[] = [];
  let chars = 0;
  const starts: { cp: number; at: number }[] = [{ cp: 0, at: 0 }]; // paragraphs: character position -> place in `out`
  for (let i = 0; i < pieces; i++) {
    const from = t.getUint32(p + i * 4, true);
    const to = Math.min(t.getUint32(p + (i + 1) * 4, true), total);
    if (to <= from) continue;
    const raw = t.getUint32(p + (pieces + 1) * 4 + i * 8 + 2, true);
    const narrow = (raw & 0x40000000) !== 0;
    const start = narrow ? (raw & 0x3fffffff) / 2 : raw & 0x3fffffff;
    const step = narrow ? 1 : 2;
    if (start + (to - from) * step > word.length) throw new DocError(BROKEN);
    const text = narrow ? cp1252.decode(word.subarray(start, start + (to - from))) : '';
    for (let k = 0; k < to - from; k++) {
      if (from + k >= unread[0] && from + k < unread[1]) continue;
      const pos = start + k * step;
      const c = narrow ? text.charCodeAt(k) : w.getUint16(pos, true);
      // fields: 0x13 code 0x14 result 0x15; only the result is shown
      if (c === 0x13) {
        fieldSeen.push(false);
        field++;
        continue;
      }
      if (c === 0x14) {
        if (fieldSeen.length && !fieldSeen[fieldSeen.length - 1]) {
          fieldSeen[fieldSeen.length - 1] = true;
          field--;
        }
        continue;
      }
      if (c === 0x15) {
        if (fieldSeen.length && !fieldSeen.pop()) field--;
        continue;
      }
      if (field > 0) continue;
      const mark = c === 0x0d || c === 0x07 || c === 0x0b || c === 0x0c;
      if (!mark && isUnseen(pos)) {
        if (!lastHidden && c > 0x20) hidden++;
        lastHidden = lastHidden || c > 0x20;
        continue;
      }
      if (!mark) lastHidden = false;
      const ch = c === 0x07 ? '\t' : mark ? '\n' : c === 0x1e ? '-' : c === 0xa0 ? ' ' : c === 0x09 ? '\t' : c < 0x20 || c === 0x1f ? '' : String.fromCharCode(c);
      if (!ch) continue;
      out.push(ch);
      if (c === 0x0d || c === 0x0c) starts.push({ cp: from + k + 1, at: out.length });
      if (++chars > maxChars) throw new DocError(`Too much text: up to ${Math.round(maxChars / 1024)} KB of text per file is read on this device.`);
    }
  }
  // a row ends with an empty cell mark: "a<tab>b<tab><tab>" -> "a<tab>b"
  const paras = starts.map((s, i) => ({ text: out.slice(s.at, starts[i + 1]?.at).join('').replace(/\t\t/g, '\n') }));
  const covers: Cover[] = floatingShapes(table, w.getUint32(0x1da, true), w.getUint32(0x1de, true)).map((f) => {
    let at = 0;
    while (at + 1 < starts.length && starts[at + 1].cp <= f.cp) at++;
    return { at, top: f.top, height: f.height };
  });
  // the body is one run of paragraphs; notes, headers and text boxes follow it, elsewhere on the page
  const body = starts.findIndex((s) => s.cp >= ccp[0]);
  const last = body < 0 ? paras.length : body;
  const shown = uncovered(paras.slice(0, last), covers.map((c) => ({ ...c, at: Math.max(0, Math.min(c.at, last - 1)) })));
  for (const p of paras.slice(last)) shown.text.push(p.text);
  return { text: cleanLines(shown.text.join('')), hidden: hidden + shown.hidden };
}
