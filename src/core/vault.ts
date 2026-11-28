// The Vault: swaps real values for realistic fakes ("seal") and back ("restore").
// The real<->fake map lives only on this device. Restoring is deterministic string
// mapping: no AI ever rewrites the answer, so nothing can be invented.
import type { EntityType, Span } from '../types';
import { FIRST_NAMES, LAST_NAMES, lookupFirstName, lookupLastName, escapeRe, type Culture, type Gender } from './detect/names';

export interface Entry {
  real: string;
  fake: string;
  type: EntityType;
}

const DIGITISH: EntityType[] = ['PHONE', 'CARD', 'IBAN', 'IP'];
const FICTIONAL_ORGS = ['Contoso', 'Fabrikam', 'Northwind Traders', 'Woodgrove Bank', 'Tailspin Toys', 'Litware', 'Adventure Works', 'Wingtip Toys', 'Proseware', 'Lucerne Publishing', 'Alpine Ski House', 'Coho Winery'];
const ANIMALS = ['Heron', 'Lynx', 'Otter', 'Falcon', 'Ibis', 'Gazelle', 'Fennec', 'Orca', 'Puma', 'Kestrel', 'Bison', 'Marten'];
const ADDRESSES = ['14 Rue des Orangers, Rabat', '7 Avenue des Palmiers, Casablanca', '22 Elm Street, Springfield', '3 Rue du Moulin, Lyon', '18 Derb Lalla Aicha, Fès'];
const TEST_CARDS = ['4111111111111111', '5555555555554444', '4000056655665556', '6011111111111117', '378282246310005', '5105105105105100'];

const rnd = (n: number) => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
};
const pick = <T,>(arr: T[]) => arr[rnd(arr.length)];
const randDigits = (n: number) => Array.from({ length: n }, () => rnd(10)).join('');
const stripAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

export function keyOf(value: string, type: EntityType): string {
  if (DIGITISH.includes(type) || type === 'NATIONAL_ID') return type + ':' + value.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
  return stripAccents(value.replace(/\s+/g, ' ').trim().toLowerCase());
}

/** Regex source that matches a value even if separators/spaces change. */
export function flexiblePattern(value: string, type: EntityType): string {
  if (DIGITISH.includes(type)) {
    const chars = [...value.replace(/[^\p{L}\p{N}+]/gu, '')];
    return chars.map(escapeRe).join('[\\s.\\-]?');
  }
  return value.trim().split(/\s+/).map(escapeRe).join('\\s+');
}

export class Vault {
  entries = new Map<string, Entry>(); // key(real) -> entry
  private fakes = new Set<string>(); // lowercase fakes
  dateOffsetDays: number;
  private cardIdx = 0;
  private secretIdx = 0;

  constructor(dateOffsetDays?: number) {
    this.dateOffsetDays = dateOffsetDays ?? (rnd(2) ? 1 : -1) * (30 + rnd(300));
  }

  toJSON() {
    return { entries: [...this.entries.values()], dateOffsetDays: this.dateOffsetDays, cardIdx: this.cardIdx, secretIdx: this.secretIdx };
  }
  static fromJSON(j: any): Vault {
    const v = new Vault(j?.dateOffsetDays);
    for (const e of j?.entries ?? []) v.add(e);
    v.cardIdx = j?.cardIdx ?? 0;
    v.secretIdx = j?.secretIdx ?? 0;
    return v;
  }

  get size() {
    return this.entries.size;
  }

  private add(e: Entry) {
    this.entries.set(keyOf(e.real, e.type), e);
    this.fakes.add(e.fake.toLowerCase());
  }

  lookup(real: string, type: EntityType) {
    return this.entries.get(keyOf(real, type));
  }

  isFake(s: string) {
    return this.fakes.has(s.toLowerCase());
  }

  allFakes(): string[] {
    return [...this.entries.values()].map((e) => e.fake);
  }

  /** Get or create the fake for a real value. `context` = full user text, used to avoid collisions. */
  fakeFor(real: string, type: EntityType, context: string): Entry {
    const existing = this.lookup(real, type);
    if (existing) return existing;
    const ctx = context.toLowerCase();
    let fake = '';
    for (let i = 0; i < 25; i++) {
      fake = this.generate(real, type);
      const f = fake.toLowerCase();
      if (f !== real.toLowerCase() && !this.fakes.has(f) && !ctx.includes(f) && !this.collidesWithReal(f)) break;
    }
    const entry = { real, fake, type };
    this.add(entry);
    if (type === 'PERSON') this.mapNameParts(real, fake, context);
    return entry;
  }

  private collidesWithReal(f: string) {
    for (const e of this.entries.values()) if (e.real.toLowerCase() === f) return true;
    return false;
  }

  /** "Youssef Alami" -> "Karim Bennani" also maps "Youssef" -> "Karim" and "Alami" -> "Bennani". */
  private mapNameParts(real: string, fake: string, context: string) {
    const r = real.trim().split(/\s+/);
    const f = fake.trim().split(/\s+/);
    if (r.length < 2 || f.length < 2) return;
    const pairs: [string, string][] = [
      [r[0], f[0]],
      [r[r.length - 1], f[f.length - 1]],
    ];
    for (const [rp, fp] of pairs) {
      if (rp.length < 3 || this.lookup(rp, 'PERSON')) continue;
      if (context.toLowerCase().includes(fp.toLowerCase()) && !context.toLowerCase().includes(rp.toLowerCase())) continue;
      this.add({ real: rp, fake: fp, type: 'PERSON' });
    }
  }

  private generate(real: string, type: EntityType): string {
    switch (type) {
      case 'PERSON':
        return this.fakePerson(real);
      case 'EMAIL': {
        const c: Culture = pick(['MA', 'FR', 'EN']);
        const first = pick(FIRST_NAMES[c][pick(['m', 'f'] as Gender[])]);
        const last = pick(LAST_NAMES[c]);
        return `${stripAccents(first).toLowerCase()}.${stripAccents(last).toLowerCase().replace(/\s+/g, '')}@example.com`;
      }
      case 'PHONE':
        return fakePhone(real);
      case 'CARD': {
        const card = TEST_CARDS[this.cardIdx++ % TEST_CARDS.length];
        const sep = real.match(/\d([ -])\d/)?.[1] ?? ' ';
        return card.replace(/(\d{4})(?=\d)/g, `$1${sep}`);
      }
      case 'IBAN': {
        const compact = real.replace(/\s+/g, '');
        if (/^\d+$/.test(compact)) return groupLike(real, randDigits(compact.length)); // Moroccan RIB
        // check digits "00" are never valid, so this can never be a real account
        const body = compact.slice(4).replace(/[0-9]/g, () => String(rnd(10)));
        return groupLike(real, compact.slice(0, 2) + '00' + body);
      }
      case 'NATIONAL_ID': {
        if (/^\d{3}-\d{2}-\d{4}$/.test(real)) return `9${randDigits(2)}-${randDigits(2)}-${randDigits(4)}`; // 9xx: never issued
        return real.replace(/[A-Z]/g, () => String.fromCharCode(65 + rnd(26))).replace(/\d/g, () => String(rnd(10)));
      }
      case 'IP':
        return `${pick(['192.0.2', '198.51.100', '203.0.113'])}.${1 + rnd(254)}`; // TEST-NET, reserved
      case 'SECRET':
        return `REDACTED_SECRET_${++this.secretIdx}`;
      case 'DATE':
        return shiftDate(real, this.dateOffsetDays) ?? real;
      case 'ORG':
        return pick(FICTIONAL_ORGS);
      case 'ADDRESS':
        return pick(ADDRESSES);
      case 'POLICY':
      default: {
        if (/^(project|projet|operation|opération)\b/i.test(real)) return `${real.split(/\s+/)[0]} ${pick(ANIMALS)}`;
        if (/\.(internal|corp|local|lan)\b/i.test(real)) return `host-${rnd(900) + 100}.example.internal`;
        if (/^[A-Z]{2,}-\d+$/.test(real)) return real.replace(/\d/g, () => String(rnd(10)));
        if (/^[\p{L}&'’ ]{2,40}$/u.test(real) && real.trim().split(/\s+/).length <= 4) return pick(FICTIONAL_ORGS); // client / company names
        return `Term-${pick(ANIMALS)}`;
      }
    }
  }

  private fakePerson(real: string): string {
    const words = real.trim().split(/\s+/);
    const arabic = /[؀-ۿ]/.test(real);
    // reuse existing part mappings to stay consistent across messages
    const firstMap = this.lookup(words[0], 'PERSON');
    const lastMap = words.length > 1 ? this.lookup(words[words.length - 1], 'PERSON') : undefined;
    const info = lookupFirstName(words[0]);
    const lastCulture = lookupLastName(words[words.length - 1]);
    const culture: Culture = arabic ? 'AR' : info?.culture ?? lastCulture ?? 'EN';
    const gender: Gender = info?.gender ?? pick(['m', 'f'] as Gender[]);
    const fFirst = firstMap?.fake ?? pick(FIRST_NAMES[culture][gender].filter((n) => n.toLowerCase() !== words[0].toLowerCase()));
    const fLast = lastMap?.fake ?? pick(LAST_NAMES[culture].filter((n) => n.toLowerCase() !== words[words.length - 1].toLowerCase()));
    if (words.length === 1) return lastCulture && !info ? fLast : fFirst;
    return `${fFirst} ${fLast}`;
  }

  /** Replace every occurrence of every known real value (not only the detected spans). */
  seal(text: string, spans: Span[]): { sealed: string; used: Entry[] } {
    for (const s of spans) this.fakeFor(s.value, s.type, text);
    const used = new Map<string, Entry>();
    const entries = [...this.entries.values()].sort((a, b) => b.real.length - a.real.length);
    if (!entries.length) return { sealed: text, used: [] };
    const re = new RegExp(entries.map((e) => `(?<![\\p{L}\\p{N}])(?:${flexiblePattern(e.real, e.type)})(?![\\p{L}\\p{N}])`).join('|'), 'giu');
    const sealed = text.replace(re, (m) => {
      const e = this.findByReal(m);
      if (!e) return m;
      // names are only names when capitalised ("Said" the person vs "said" the verb)
      if (e.type === 'PERSON' && /^[a-z]/.test(m)) return m;
      used.set(e.fake, e);
      return matchCase(m, e.fake);
    });
    return { sealed, used: [...used.values()] };
  }

  private findByReal(m: string): Entry | undefined {
    for (const t of ['PERSON', 'EMAIL', 'POLICY', 'ORG', 'ADDRESS', 'SECRET', 'DATE'] as EntityType[]) {
      const e = this.entries.get(keyOf(m, t));
      if (e) return e;
    }
    for (const t of [...DIGITISH, 'NATIONAL_ID'] as EntityType[]) {
      const e = this.entries.get(keyOf(m, t));
      if (e) return e;
    }
    // obfuscated / spelled variants are stored verbatim
    for (const e of this.entries.values()) if (e.real.toLowerCase() === m.toLowerCase()) return e;
    return undefined;
  }

  /** Put the real values back. Returns what was restored and fakes that came back altered. */
  restore(answer: string): { text: string; restored: number; unrestored: string[] } {
    const entries = [...this.entries.values()].sort((a, b) => b.fake.length - a.fake.length);
    if (!entries.length) return { text: answer, restored: 0, unrestored: [] };
    const byFake = new Map<string, Entry>();
    for (const e of entries) byFake.set(keyOf(e.fake, e.type), e);
    const re = new RegExp(entries.map((e) => `(?<![\\p{L}\\p{N}])(?:${flexiblePattern(e.fake, e.type)})(?![\\p{L}\\p{N}])`).join('|'), 'giu');
    let restored = 0;
    const text = answer.replace(re, (m) => {
      let e: Entry | undefined;
      for (const t of new Set(entries.map((x) => x.type))) {
        e = byFake.get(keyOf(m, t));
        if (e) break;
      }
      if (!e) return m;
      restored++;
      return e.real;
    });
    // near-misses: the cloud reformatted a fake so it could not be matched exactly
    const unrestored: string[] = [];
    for (const e of entries) {
      if (DIGITISH.includes(e.type)) {
        const tail = e.fake.replace(/\D/g, '').slice(-6);
        if (tail.length === 6 && new RegExp(tail.split('').join('[\\s.\\-]?')).test(text)) unrestored.push(e.fake);
      } else if (e.type === 'EMAIL') {
        const local = e.fake.split('@')[0];
        if (text.toLowerCase().includes(local)) unrestored.push(e.fake);
      } else if (e.type === 'PERSON' || e.type === 'POLICY' || e.type === 'ORG') {
        const f = stripAccents(e.fake.toLowerCase());
        if (f.length >= 4 && stripAccents(text.toLowerCase()).includes(f) && !text.includes(e.real)) unrestored.push(e.fake);
      }
    }
    return { text, restored, unrestored: [...new Set(unrestored)] };
  }
}

function matchCase(src: string, fake: string) {
  if (src.length > 2 && src === src.toUpperCase() && /[A-Z]/.test(src)) return fake.toUpperCase();
  return fake;
}

function groupLike(original: string, compactNew: string): string {
  // keep the original spacing pattern
  let i = 0;
  return original.replace(/[A-Za-z0-9]/g, () => compactNew[i++] ?? '');
}

function fakePhone(real: string): string {
  const spelled = /[a-zé]/i.test(real);
  if (spelled) return `06 ${randDigits(2)} ${randDigits(2)} ${randDigits(2)} ${randDigits(2)}`;
  // keep country prefix and first national digit, randomise the rest, keep separators
  const m = real.match(/^(\+\d{1,3}|00\d{1,3}|0)?([\s.-]?\(?\d)/);
  const keep = m ? m[0].length : 0;
  const head = real.slice(0, keep);
  const tail = real.slice(keep).replace(/\d/g, () => String(rnd(10)));
  return head + tail;
}

export function shiftDate(s: string, days: number): string | null {
  let d: Date, fmt: (d: Date) => string;
  const pad = (n: number) => String(n).padStart(2, '0');
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    fmt = (x) => `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
  } else if ((m = s.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{2,4})$/))) {
    const [, a, sep, b, y] = m;
    const year = y.length === 2 ? 2000 + +y : +y;
    const dayFirst = +b <= 12 || +a > 12 ? +a > 12 || +b <= 12 : false; // D/M/Y unless impossible
    const day = dayFirst ? +a : +b;
    const mon = dayFirst ? +b : +a;
    d = new Date(Date.UTC(year, mon - 1, day));
    fmt = (x) => {
      const dd = pad(x.getUTCDate());
      const mm = pad(x.getUTCMonth() + 1);
      const yy = y.length === 2 ? String(x.getUTCFullYear()).slice(2) : String(x.getUTCFullYear());
      return dayFirst ? `${dd}${sep}${mm}${sep}${yy}` : `${mm}${sep}${dd}${sep}${yy}`;
    };
  } else return null;
  if (isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}
