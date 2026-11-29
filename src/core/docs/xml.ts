// A one-pass XML tokenizer for Office files. No DOM, no recursion, no entity declarations (a DOCTYPE is
// refused): nothing to expand (XXE, "billion laughs") and nothing that grows faster than the file.
import { DocError } from './zip';

export interface Tag {
  name: string; // "w:p"
  local: string; // "p"
  selfClosing: boolean;
  /** Value of an attribute, by local name ("val" finds w:val). */
  attr(local: string): string | undefined;
}

export interface Handlers {
  open?(t: Tag): void;
  close?(t: { name: string; local: string }): void;
  text?(s: string): void;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export const unescapeXml = (s: string) =>
  !s.includes('&')
    ? s
    : s.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(lt|gt|amp|quot|apos));/g, (_, d, h, n) => {
        if (n) return NAMED[n];
        const c = d ? Number(d) : parseInt(h, 16);
        return c > 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff) ? String.fromCodePoint(c) : '';
      });

const MAX_TAG = 100_000;

/** Attributes by local name; one forward scan. */
function attributes(raw: string): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < raw.length; ) {
    const eq = raw.indexOf('=', i);
    if (eq < 0) break;
    const name = raw.slice(i, eq).trim();
    let q = eq + 1;
    while (raw[q] === ' ' || raw[q] === '\n' || raw[q] === '\t' || raw[q] === '\r') q++;
    if (raw[q] !== '"' && raw[q] !== "'") break;
    const end = raw.indexOf(raw[q], q + 1);
    if (end < 0) break;
    const local = name.slice(name.indexOf(':') + 1);
    if (!out.has(local)) out.set(local, unescapeXml(raw.slice(q + 1, end)));
    i = end + 1;
  }
  return out;
}

/** End of the tag that starts at `lt`: the first ">" outside quotes. */
function tagEnd(xml: string, lt: number): number {
  let quote = 0;
  for (let i = lt + 1; i < xml.length; i++) {
    const c = xml.charCodeAt(i);
    if (quote) {
      if (c === quote) quote = 0;
    } else if (c === 34 || c === 39) quote = c;
    else if (c === 62) return i;
  }
  return -1;
}

export function eachTag(xml: string, h: Handlers): void {
  for (let i = 0; i < xml.length; ) {
    const lt = xml.indexOf('<', i);
    if (lt !== i && h.text) h.text(unescapeXml(xml.slice(i, lt < 0 ? xml.length : lt)));
    if (lt < 0) return;
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4);
      if (e < 0) return;
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      if (e < 0) return;
      h.text?.(xml.slice(lt + 9, e));
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<!', lt)) throw new DocError('This file is damaged and could not be read.'); // a DOCTYPE: Office never writes one
    if (xml[lt + 1] === '?') {
      const e = xml.indexOf('?>', lt + 2);
      if (e < 0) return;
      i = e + 2;
      continue;
    }
    const gt = tagEnd(xml, lt);
    if (gt < 0) return;
    i = gt + 1;
    const closing = xml[lt + 1] === '/';
    const selfClosing = !closing && xml[gt - 1] === '/';
    const raw = gt - lt > MAX_TAG ? xml.slice(lt + 1, lt + 200) : xml.slice(lt + (closing ? 2 : 1), selfClosing ? gt - 1 : gt);
    const sp = raw.search(/[\s/]/);
    const name = sp < 0 ? raw : raw.slice(0, sp);
    const local = name.slice(name.indexOf(':') + 1);
    if (closing) {
      h.close?.({ name, local });
      continue;
    }
    let attrs: Map<string, string> | null = null;
    h.open?.({ name, local, selfClosing, attr: (n) => (attrs ??= attributes(sp < 0 ? '' : raw.slice(sp + 1))).get(n) });
    if (selfClosing) h.close?.({ name, local });
  }
}

/** Skips whole elements: feed every open / close, skip while `on`. */
export class Skipper {
  private name = '';
  private depth = 0;
  get on() {
    return this.depth > 0;
  }
  start(name: string) {
    this.name = name;
    this.depth = 1;
  }
  open(name: string) {
    if (this.depth && name === this.name) this.depth++;
  }
  close(name: string) {
    if (this.depth && name === this.name) this.depth--;
  }
}

/** "0", "false", "off" turn an on/off property off; absent means on. */
export const isOn = (v: string | undefined) => v === undefined || !/^(?:0|false|off|none)$/i.test(v);

/** RRGGBB -> [r, g, b], or null for "auto" and theme-only colours. */
export function rgb(v: string | undefined): [number, number, number] | null {
  const m = /^#?(?:[0-9a-f]{2})?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v ?? '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

/** Text of this colour on this background cannot be read (white on white, black on black). */
export const sameColour = (a: [number, number, number], b: [number, number, number]) => Math.max(...a.map((x, i) => Math.abs(x - b[i]))) <= 24;
export const WHITE: [number, number, number] = [255, 255, 255];
