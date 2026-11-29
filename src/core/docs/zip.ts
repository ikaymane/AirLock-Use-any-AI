// ZIP reader for Office files, no dependency. Hostile archives: every size is checked against what is
// really there, inflating stops at a cap whatever the headers declare (zip bombs), nothing is written
// anywhere (no "../" to worry about), and only the parts a reader asks for are ever inflated.

import { eachTag } from './xml';

/** A document that cannot be read; the message is shown to the user as it is. */
export class DocError extends Error {
  name = 'DocError';
}

export interface DocRead {
  text: string;
  /** What was left out because the user cannot see it in the document either. */
  hidden: number;
  /** "3 pages", "2 sheets"… for the chip. */
  note?: string;
  /** Something the reader could not check, for the user to look at. */
  warn?: string;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** `top`, drawn later, covers (nearly) all of `under`. */
export function covers(top: Box, under: Box): boolean {
  const w = Math.min(top.x + top.w, under.x + under.w) - Math.max(top.x, under.x);
  const h = Math.min(top.y + top.h, under.y + under.h) - Math.max(top.y, under.y);
  return w > 0 && h > 0 && w * h >= 0.9 * under.w * under.h;
}

const MAX_ENTRIES = 10_000;
const MAX_PART = 16 * 1024 * 1024; // one inflated part
const MAX_INFLATED = 32 * 1024 * 1024; // all the parts one reader asks for

interface Entry {
  name: string;
  method: number;
  size: number; // compressed
  offset: number;
}

const BROKEN = 'This file is damaged and could not be read.';

/** Central directory (no zip64: a document that needs it is far over our limits). */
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
  if (count > MAX_ENTRIES) throw new DocError('This file has too many parts to be read safely.');
  const out: Entry[] = [];
  const utf8 = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new DocError(BROKEN);
    const nameLen = v.getUint16(p + 28, true);
    const name = utf8.decode(b.subarray(p + 46, p + 46 + nameLen));
    if (v.getUint16(p + 8, true) & 1) throw new DocError('This file is password-protected.');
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
  const tooBig = () => new DocError('This file is too large once unpacked.');
  if (e.method === 0) {
    if (data.length > cap) throw tooBig();
    return data;
  }
  if (e.method !== 8) throw new DocError(BROKEN);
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

const decodeXml = (b: Uint8Array) =>
  new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);

/** An opened archive: lists names, inflates the parts asked for within one shared budget. */
export class Zip {
  private entries = new Map<string, Entry>();
  private left = MAX_INFLATED;

  constructor(private bytes: Uint8Array) {
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new DocError('This file is password-protected, or saved in an old Office format: save it again without a password.');
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new DocError(BROKEN);
    // the first entry of a name wins: two parts with one name is a trick to show one and parse the other
    for (const e of zipEntries(bytes)) if (!this.entries.has(e.name)) this.entries.set(e.name, e);
  }

  names(re: RegExp): string[] {
    return [...this.entries.keys()].filter((n) => re.test(n));
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** The XML of a part, or null when it is not there. */
  async xml(name: string): Promise<string | null> {
    const e = this.entries.get(name);
    if (!e) return null;
    const raw = await inflate(this.bytes, e, Math.min(MAX_PART, this.left));
    this.left -= raw.length;
    return decodeXml(raw);
  }

  /** Relationship id -> part name ("word/header1.xml"), for the part `of`. */
  async rels(of: string): Promise<Map<string, { target: string; type: string }>> {
    const slash = of.lastIndexOf('/') + 1;
    const out = new Map<string, { target: string; type: string }>();
    const xml = await this.xml(`${of.slice(0, slash)}_rels/${of.slice(slash)}.rels`);
    if (!xml) return out;
    eachTag(xml, {
      open: (t) => {
        if (t.local !== 'Relationship' || t.attr('TargetMode') === 'External') return;
        const target = t.attr('Target') ?? '';
        const parts = (target.startsWith('/') ? target.slice(1) : of.slice(0, slash) + target).split('/');
        const path: string[] = [];
        for (const p of parts) if (p === '..') path.pop(); else if (p && p !== '.') path.push(p);
        out.set(t.attr('Id') ?? '', { target: path.join('/'), type: (t.attr('Type') ?? '').replace(/^.*\//, '') });
      },
    });
    return out;
  }
}

/** Collects text up to a limit: a small file can repeat one long string a million times. */
export class TextOut {
  private parts: string[] = [];
  private n = 0;
  constructor(private max: number) {}
  add(s: string) {
    this.n += s.length;
    if (this.n > this.max) throw new DocError(`Too much text: up to ${Math.round(this.max / 1024)} KB of text per file is read on this device.`);
    if (s) this.parts.push(s);
  }
  text(): string {
    return cleanLines(this.parts.join(''));
  }
}

/** Trailing spaces and runs of blank lines removed (linear). */
export const cleanLines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
