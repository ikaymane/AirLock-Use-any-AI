// Labelled values: forms, e-mails, JSON, XML, YAML, config files. "Patient: Ana Ruiz", "IBAN = …",
// "employee_id": "Kc-66154", <firstName>Ana</firstName>. The label says what the value is even when
// the value alone looks harmless (a first name in no list, a code with no known shape).
// Linear: every separator is looked at once, with a bounded look-back for its label and a bounded
// look-ahead for its value; no regex runs over unbounded text with nested quantifiers.
import type { EntityType, Span } from '../../types';
import { columnType, normLabel } from './table';

const MAX_LABEL = 48;
const MAX_VALUE = 160;

/** Labels whose value is a handle, not a sentence: "username: tw_erica551", "login = a.dupont". */
const HANDLE = /\b(user ?name|username|login|handle|pseudo|screen ?name|nickname|user id|userid)\b/;
/** "Account balance", "Card limit", "Tax amount": an amount, whatever the account/card/tax word says. */
const MONEY_LABEL = /\b(balance|solde|amount|montant|total|salary|salaire|wage|price|prix|fee|fees|cost|limit|plafond|paid|premium|deductible|income|revenue)\b/;
/** Short password aliases are also everyday words ("pass: build ok", "code: 3 bugs"): their value must look like a secret. */
const SECRET_ALIAS = /^(pass|pwd|pw|mdp|code|pin|otp)$/;
const NOT_A_SECRET =
  /^(?:required|optional|mandatory|password|passwd|pin|token|secret|key|none|hidden|masked|encrypted|hashed\w*|\w*_password|\w*_token|changed|reset|expired|same|case|ref|ok|valid|invalid|_+|\.+|\*+|•+)$/i;
/** Words that head a form section, not a person: "Name:\nInformation", "Patient: Demographics". */
const FORM_WORD =
  /^(?:information|informations|details|detail|signature|name|names|number|first|last|middle|full|phone|email|address|date|form|forms|consent|demographics|record|records|summary|report|statement|statements|history|notes?|data|profile|agreement|policy|plan|section|overview|contact|account|lessor|lessee|tenant|landlord|borrower|lender|buyer|seller|applicant|insured|insurer|employer|employee|customer|client|patient|guarantor|beneficiary|witness|party|parties|for|the|to|of|by|and|n\/a)$/i;
const TALK = /^(?:i|i'm|i’m|we|we're|you|you're|thank|thanks|hello|hi|dear|please|sorry|yes|no|ok|okay|sure|great|welcome|could|can|would|will|what|how|why|when|is|are|do|does|my|our|your|this|that|it|it's|let|here|there|just|of)$/i;
/** Labels that count something or name a thing, not a person: "Number of employees: 2500". */
const NOT_A_FIELD = /^(number of|no of|nombre de|nb|total number|count|how many|page|step|item|line|version|page \d+)\b|\b(name of the (product|project|file|company))\b/;
const PARTICLE = /^(de|del|della|di|da|du|des|la|le|van|von|der|den|ter|ten|bin|ben|ibn|el|al|ait|y|e|dos|das)$/i;
const PLACEHOLDER = /^(?:\[.*\]|<.*>|\{\{.*|\(.*\)|n\/?a|none|null|nil|undefined|unknown|tbd|tba|xxx+|x+|\*+|-+|—|redacted|masked|hidden|not (?:provided|available|applicable)|same|see (?:above|below)|example|sample|test|true|false|yes|no|oui|non)$/i;

type Kind = EntityType | 'HANDLE';

/** What the label before a separator means, or null. `name` wins over the generic id/account words: "Account Name: J. Doe". */
function labelKind(raw: string): Kind | null {
  const h = normLabel(raw);
  if (!h || h.length > 40 || h.split(' ').length > 5 || NOT_A_FIELD.test(h)) return null;
  if (HANDLE.test(h)) return 'HANDLE';
  const t = columnType(raw);
  // a town or a country alone says little about a person, and the AI needs it for the answer
  if (t === 'ADDRESS' && /^(city|ville|town|country|pays|state|region|province|county)$/.test(h)) return null;
  if (/\b(name|nom|prenom|surname|given)\b/.test(h) && t !== 'ORG' && t !== null && t !== 'PERSON') return 'PERSON';
  if (t && ['IBAN', 'CARD', 'ID', 'NATIONAL_ID'].includes(t) && MONEY_LABEL.test(h)) return 'MONEY';
  // "Total due", "Amount paid": an amount; "Due date" stays a date
  if (t === 'DATE' && MONEY_LABEL.test(h) && !/\b(date|dob|birth)\b/.test(h)) return 'MONEY';
  return t;
}

const isWordCh = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);

/** Label text that ends right before position `i` (a ':' or '='), or null. */
function labelBefore(text: string, i: number): { label: string; quoted: boolean } | null {
  let j = i;
  while (j > 0 && (text[j - 1] === ' ' || text[j - 1] === '\t' || text[j - 1] === '*')) j--;
  const q = text[j - 1];
  if (q === '"' || q === "'") {
    // JSON / YAML / attribute: "first_name": …
    let k = j - 2;
    const stop = Math.max(0, j - 2 - MAX_LABEL);
    while (k >= stop && text[k] !== q && text[k] !== '\n') k--;
    if (k < stop || text[k] !== q) return null;
    return { label: text.slice(k + 1, j - 1), quoted: true };
  }
  if (!isWordCh(text[j - 1]) && text[j - 1] !== ')' && text[j - 1] !== '.' && text[j - 1] !== '#') return null;
  // bare label: back to a line start, bullet, punctuation or tag, at most MAX_LABEL characters
  let k = j;
  const stop = Math.max(0, j - MAX_LABEL);
  while (k > stop && !/[\n\r,;|{}<>\[\]"'•·:=]/.test(text[k - 1])) k--;
  if (k === stop && k > 0 && !/[\n\r,;|{}<>\[\]"'•·:=\s]/.test(text[k - 1])) {
    // too long to be a label: keep the last few words only ("... for the patient name")
    const tail = text.slice(stop, j);
    const words = tail.split(/\s+/).filter(Boolean);
    return words.length ? { label: words.slice(-3).join(' '), quoted: false } : null;
  }
  const label = text.slice(k, j).replace(/^[\s\-–—*>#]+/, '').trim();
  // prose before the colon ("please send it to the following address") is not a label: at most 4 words
  const words = label.split(/\s+/);
  return { label: words.length > 4 ? words.slice(-3).join(' ') : label, quoted: false };
}

const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|\p{Lu}\.)$/u;

/** First value of the given kind starting at `s` (already past the separator), bounded by `end`. */
function valueAt(text: string, s: number, end: number, kind: Kind, quoted: boolean, label = ''): [number, number] | null {
  // quoted value: everything inside the quotes, refined below
  let a = s;
  let b = end;
  const q = text[a];
  if (q === '"' || q === "'" || q === '“' || q === '«') {
    const close = q === '“' ? '”' : q === '«' ? '»' : q;
    const c = text.indexOf(close, a + 1);
    if (c === -1 || c > end) return null;
    a++;
    b = c;
  } else if (quoted) {
    // JSON numbers / booleans: up to the next , } or newline
    let c = a;
    while (c < end && !/[,}\]\n\r]/.test(text[c])) c++;
    b = c;
  }
  while (a < b && /[\s*]/.test(text[a])) a++;
  while (b > a && /[\s*,;]/.test(text[b - 1])) b--;
  if (a >= b) return null;
  const v = text.slice(a, b);
  if (PLACEHOLDER.test(v) || v.startsWith('{{') || v.startsWith('${')) return null;
  // "$15,000" under a tax or account label is an amount, not an identifier
  if (kind !== 'MONEY' && /^[$€£¥₹]|^(?:USD|EUR|GBP|MAD)\s?\d/.test(v)) return null;
  // a link is not the value of an "identifier scheme" (secrets inside URLs have their own rules)
  if (kind !== 'SECRET' && /^(?:https?:\/\/|www\.|urn:)/i.test(v)) return null;

  const tokens = () => {
    const out: [number, number][] = [];
    // a ":" before a capitalised word starts the next field ("130223Details:Transfer"); MAC and IPv6 keep theirs
    for (const m of text.slice(a, b).matchAll(/(?:[^\s,;:"'<>\[\]{}|]|:(?!\p{Lu}\p{Ll}{2}))+/gu)) out.push([a + m.index!, a + m.index! + m[0].length]);
    return out;
  };

  switch (kind) {
    case 'PERSON': {
      // up to five capitalised words, particles allowed in between: "Ana de la Cruz", "MÜLLER, Hans" is two fields
      const toks = tokens();
      let last = -1;
      let words = 0;
      for (let k = 0; k < toks.length && words < 6; k++) {
        const w = text.slice(toks[k][0], toks[k][1]).replace(/[.,]$/, '');
        if (k > 0 && toks[k][0] - toks[k - 1][1] > 1) break; // one space between words
        if (/[()]/.test(w)) break;
        if (NAME_WORD.test(w) && /\p{L}{2}|\p{Lu}\./u.test(w)) {
          last = k;
          words++;
        } else if (k > 0 && PARTICLE.test(w)) continue;
        else break;
      }
      if (last < 0) return null;
      let e = toks[last][1];
      if (text[e - 1] === '.' && !/^\p{Lu}\.$/u.test(text.slice(toks[last][0], e))) e--;
      // "Patient: Information", "Name: First Last" are form headings, not people
      if (text.slice(toks[0][0], e).split(/\s+/).every((w) => FORM_WORD.test(w.replace(/[.,:]$/, '')) || PARTICLE.test(w))) return null;
      return [toks[0][0], e];
    }
    case 'EMAIL': {
      const t = tokens().find(([x, y]) => text.slice(x, y).includes('@'));
      return t ?? null;
    }
    case 'HANDLE': {
      const t = tokens()[0];
      if (!t) return null;
      let [x, y] = t;
      while (y > x && /[.:]/.test(text[y - 1])) y--;
      const w = text.slice(x, y);
      return w.length >= 3 && w.length <= 64 && /^[@\p{L}\p{N}][\p{L}\p{N}._@-]*$/u.test(w) ? [x, y] : null;
    }
    case 'SECRET': {
      // the first token, as typed ("5Ae\"7" keeps its symbols); a word like "Required" is not a secret
      let x = a;
      let y = a;
      while (y < b && !/\s/.test(text[y])) y++;
      while (y > x && /[,;]/.test(text[y - 1])) y--;
      const w = text.slice(x, y);
      if (w.length < 3 || w.length > 256 || NOT_A_SECRET.test(w) || /:$/.test(w)) return null;
      if (SECRET_ALIAS.test(normLabel(label)) && !/[\d\W_]/.test(w)) return null;
      return [x, y];
    }
    case 'ID':
    case 'NATIONAL_ID':
    case 'IBAN':
    case 'PHONE':
    case 'CARD':
    case 'IP': {
      // tokens while they carry a digit or are a short upper-case group: "ZZ 57 31 99 T", "GB29 NWBK 6016"
      const toks = tokens();
      let first = -1;
      let last = -1;
      for (let k = 0; k < toks.length; k++) {
        const w = text.slice(toks[k][0], toks[k][1]).replace(/[.]$/, '');
        if (k > first && first >= 0 && toks[k][0] - toks[last][1] > 1) break;
        const ok = /\d/.test(w) || /^[A-Z]{1,4}$/.test(w) || (/^[A-Z][A-Z0-9.-]{2,}$/.test(w) && kind === 'ID');
        if (!ok) break;
        if (first < 0) first = k;
        last = k;
      }
      if (first < 0) return null;
      let e = toks[last][1];
      while (e > toks[first][0] && /[.:]/.test(text[e - 1])) e--;
      const w = text.slice(toks[first][0], e);
      const digits = (w.match(/\d/g) ?? []).length;
      // an ID carries a digit or is a code (upper case, 6+): "GZUTXK-HSL4V9", "DEUTDEFF"; a phone has 7+ digits
      if (kind === 'ID' ? w.length < 4 || !(digits || /^[A-Z][A-Z-]{5,23}$/.test(w)) : digits < (kind === 'PHONE' ? 7 : 2)) return null;
      // a date under an ID-ish label ("Policy date") is the date rule's job: it shifts dates consistently
      if (/^\d{4}-\d{2}-\d{2}$|^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(w)) return null;
      return [toks[first][0], e];
    }
    case 'ADDRESS': {
      // to the end of the line, or to the next field on it ("12 Elm St  Phone: …", "… | City: …")
      const next = /\t| {2,}| \| |\s\p{L}[\p{L} ]{0,25}:\s/u.exec(v);
      let e = next ? a + next.index : b;
      while (e > a && /[\s,;.]/.test(text[e - 1])) e--;
      if (e - a < 3 || !/\p{L}|\d/u.test(text.slice(a, e))) return null;
      return [a, e];
    }
    case 'DATE': {
      let e = a;
      while (e < b && !/[;\n|]/.test(text[e]) && !(text[e] === ',' && !/\s\d/.test(text.slice(e + 1, e + 3))) && e - a < 32) e++;
      while (e > a && /[\s.]/.test(text[e - 1])) e--;
      return /\d/.test(text.slice(a, e)) ? [a, e] : null;
    }
    default: {
      // ORG, HEALTH, MONEY: to the first , ; . ( or end, at most 60 characters
      let e = a;
      const digitsAround = (k: number) => /\d/.test(text[k - 1] ?? '') && /\d/.test(text[k + 1] ?? ''); // "$5,600"
      while (e < b && !(/[;(\n]/.test(text[e]) || (text[e] === ',' && !digitsAround(e))) && !(text[e] === '.' && /\s/.test(text[e + 1] ?? ' ')) && e - a < 60) e++;
      while (e > a && /\s/.test(text[e - 1])) e--;
      if (e - a < 2 || !/\p{L}|\d/u.test(text.slice(a, e))) return null;
      const words = text.slice(a, e).split(/\s+/);
      // a chat line ("Customer: Thank you for that") or a sentence is not a company or a diagnosis
      if (TALK.test(words[0].replace(/[,.!?]$/, '')) || words.length > 6) return null;
      if (kind === 'ORG') {
        if (!/^[\p{Lu}\d]/u.test(text[a])) return null;
        // company names: capitalised words, "&", "of", "and", particles
        if (!words.every((w) => /^[\p{Lu}\d&]/u.test(w) || /^(of|and|for|the|et|de|du|des|la|le|und|y|&)$/i.test(w))) return null;
      }
      return [a, e];
    }
  }
}

const span = (text: string, a: number, b: number, type: EntityType, confidence = 0.8): Span => ({ start: a, end: b, type, value: text.slice(a, b), source: 'rule', confidence });

/** The value of `label` found in text[a, b) (a table cell, a key/value row), typed by the label. */
export function labelledValue(text: string, a: number, b: number, label: string, opts: { amounts?: boolean } = {}): Span | null {
  const kind = labelKind(label);
  if (!kind || (kind === 'MONEY' && !opts.amounts)) return null;
  const v = valueAt(text, a, b, kind, false, label);
  return v ? span(text, v[0], v[1], kind === 'HANDLE' ? 'ID' : kind) : null;
}

/** Whether a cell reads as a label ("Phone Number", "Employee ID") rather than a value. */
export const isLabel = (s: string) => !!labelKind(s) && !/\d/.test(s);

export function detectFields(text: string, opts: { amounts?: boolean } = {}): Span[] {
  const out: Span[] = [];
  const push = (kind: Kind, a: number, b: number) => {
    if (kind === 'MONEY' && !opts.amounts) return;
    out.push(span(text, a, b, kind === 'HANDLE' ? 'ID' : kind));
  };

  // "label: value", "label = value", "label" : "value", key="value"
  for (let i = text.indexOf(':'), j = text.indexOf('='); i !== -1 || j !== -1; ) {
    const at = i === -1 ? j : j === -1 ? i : Math.min(i, j);
    if (at === i) i = text.indexOf(':', i + 1);
    else j = text.indexOf('=', j + 1);
    const sep = text[at];
    // not "http://", not "10:30", not "==", "=>", ":="
    if (sep === ':' && (text[at + 1] === '/' || (/\d/.test(text[at - 1] ?? '') && /\d/.test(text[at + 1] ?? '')))) continue;
    if (text[at + 1] === '=' || text[at + 1] === '>' || text[at - 1] === '=' || text[at - 1] === '!' || text[at - 1] === '<' || text[at - 1] === '>') continue;
    const lab = labelBefore(text, at);
    if (!lab) continue;
    const kind = labelKind(lab.label);
    if (!kind) continue;
    let s = at + 1;
    while (s < text.length && (text[s] === ' ' || text[s] === '\t' || text[s] === '*')) s++;
    // value on the next line only for a bare "Label:" that ends its line ("Name:\nAna Ruiz")
    if (text[s] === '\n' || text[s] === '\r') {
      if (lab.quoted) continue;
      while (s < text.length && /[\r\n \t]/.test(text[s]) && s - at < 6) s++;
    }
    let end = s;
    // (an escaped "\n" inside a JSON string or a log line ends the line too)
    while (end < text.length && text[end] !== '\n' && text[end] !== '\r' && !(text[end] === '\\' && /[nrt]/.test(text[end + 1] ?? '')) && end - s < MAX_VALUE) end++;
    // a next line that is itself "Label: value" is not this label's value
    if (s > at + 1 && /[\r\n]/.test(text.slice(at + 1, s)) && text.slice(s, end).includes(':')) continue;
    const v = valueAt(text, s, end, kind, lab.quoted, lab.label);
    if (v) push(kind, v[0], v[1]);
  }

  // <firstName>Ana</firstName>, <id scheme="ISIN">FR…</id>
  for (const m of text.matchAll(/<([A-Za-z][\w:.-]{0,40})(?:\s[^<>\n]{0,200})?>([^<>\n]{1,160})<\/\1>/g)) {
    const kind = labelKind(m[1].replace(/^\w+:/, ''));
    if (!kind) continue;
    const a = m.index! + m[0].indexOf('>') + 1;
    const v = valueAt(text, a, a + m[2].length, kind, false, m[1]);
    if (v) push(kind, v[0], v[1]);
  }
  return out;
}
