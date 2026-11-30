// Gemini Nano entity extraction, through Firebase AI Logic in ONLY_ON_DEVICE mode.
// Raw text only ever goes to this on-device model. If Nano is missing, slow or
// still downloading, we return [] and the rules tier carries on. Never the cloud.
import type { EntityType, Span } from '../../types';
import { localGenerateStream } from '../../ai/models';
import { isStopWord } from './names';

const SCHEMA = {
  type: 'object',
  properties: {
    // bounded on purpose: constrained decoding enforces these, so one prompt can never generate an
    // endless list (a runaway prompt kept running after our timeout and blocked Nano for minutes)
    entities: {
      type: 'array',
      maxItems: 40,
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['PERSON', 'ORG', 'ADDRESS', 'NATIONAL_ID', 'EMAIL', 'PHONE', 'IBAN', 'SECRET', 'OTHER'] },
          text: { type: 'string', maxLength: 120 },
        },
        required: ['type', 'text'],
      },
    },
  },
  required: ['entities'],
};

const PROMPT = (chunk: string, ignore: string[]) => `You are a data-protection scanner running on the user's device.
List every piece of personal or confidential information in the TEXT: people's names (any language or script, including Arabic and Darija), companies/clients, street addresses, ID numbers, emails, phone numbers, bank accounts, passwords or keys.
Copy each item EXACTLY as written in the text. Do not invent items. Return an empty list if there is nothing.
${ignore.length ? `Ignore these placeholder values: ${ignore.slice(0, 60).join(', ')}\n` : ''}
TEXT:
"""
${chunk}
"""`;

const NANO_TYPES = ['PERSON', 'ORG', 'ADDRESS', 'NATIONAL_ID', 'EMAIL', 'PHONE', 'IBAN', 'SECRET'];
const CHUNK = 2500; // characters: a part with many names must fit in one 8 s prompt

// Circuit breaker: after two timeouts in a row (a busy machine, another page using Nano) Nano is skipped for a
// minute: each message then gets the rules tier at once instead of waiting for nothing.
let timeoutsInARow = 0;
let pausedUntil = 0;
const PAUSE_MS = 60_000;

/** Nano needs a few seconds to start, then writes ~115 characters a second: a part full of names needs time. */
const timeFor = (chunk: string) => (chunk.length > 1200 ? 20_000 : 10_000);

type NanoEntity = { type: string; text: string };

/** One prompt on one chunk: what Nano lists, before it is placed in the text. */
export async function askNano(chunk: string, opts: { ignore?: string[]; timeoutMs?: number; giveWay?: () => boolean } = {}): Promise<{ entities: NanoEntity[]; complete: boolean }> {
  const r = await localGenerateStream(PROMPT(chunk, opts.ignore ?? []), SCHEMA, opts.timeoutMs ?? timeFor(chunk), (soFar) => runaway(soFar) || !!opts.giveWay?.());
  if (r.complete) return { entities: parseEntities(r.text).entities ?? [], complete: true };
  // cut short: the items already written still count
  return { entities: wholeItems(r.text), complete: false };
}

/** The complete items at the beginning of an unfinished answer. */
export function wholeItems(raw: string): NanoEntity[] {
  const out: NanoEntity[] = [];
  for (const m of raw.matchAll(/\{\s{0,20}"type"\s{0,20}:\s{0,20}"([^"\\]{1,30})"\s{0,20},\s{0,20}"text"\s{0,20}:\s{0,20}("(?:[^"\\]|\\.){0,400}")\s{0,20}\}/g)) {
    try {
      out.push({ type: m[1], text: String(JSON.parse(m[2])) });
    } catch {
      // a broken escape: skip that item
    }
  }
  return out;
}

/** Nano is going round in circles: the same item again and again, or nothing but blanks. */
export function runaway(soFar: string): boolean {
  if (/\s{80}$/.test(soFar.slice(-80))) return true;
  const last = soFar.lastIndexOf('{"type"');
  const item = last > 0 ? soFar.slice(last).trimEnd() : '';
  if (!item.endsWith('}') || item.length < 20) return false;
  let n = 0;
  for (let i = soFar.indexOf(item); i !== -1 && n < 4; i = soFar.indexOf(item, i + item.length)) n++;
  return n >= 4;
}

const NUMBER_WORD = /(?:^|[^\p{L}])(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple|zéro|un|deux|trois|quatre|cinq|sept|huit|neuf|vingt|trente|quarante|cinquante|soixante)(?![\p{L}])/giu;

function fitsType(type: EntityType, t: string): boolean {
  if (type === 'EMAIL') return /[@＠]|(?:^|[^\p{L}])(?:at|arobase|chez|dot|point)(?![\p{L}])/iu.test(t);
  if (type === 'PHONE' || type === 'IBAN' || type === 'NATIONAL_ID') return /\p{Nd}/u.test(t) || (t.match(NUMBER_WORD)?.length ?? 0) >= 3;
  return true;
}

const CURRENCY = '(?:€|\\$|£|¥|₹|EUR|USD|GBP|CHF|MAD|DH|DHS|CAD|AUD|INR|JPY|CNY|AED|SAR|TND|DZD|XOF|euros?|dollars?|pounds?|dirhams?|livres?|francs?|roupies?|rupees?)';
/** "4 250", "1,250.00", "4250": the way an amount is written, not a phone number or an ID. */
const AMOUNT = /^(?:\d{1,3}(?:[ \u00a0\u202f.,'’]\d{3}){1,4}|\d{1,6})(?:[.,]\d{1,2})?$/;
const AMOUNT_IN = new RegExp(`^(?:${CURRENCY}\\s{0,2})?(\\d[\\d \u00a0\u202f.,'’]{0,24}?)\\s{0,2}(?:${CURRENCY})?$`, 'iu');
const CURRENCY_AFTER = new RegExp(`^\\s{0,2}${CURRENCY}(?![\\p{L}\\p{N}])`, 'iu');
const CURRENCY_BEFORE = new RegExp(`(?<![\\p{L}\\p{N}])${CURRENCY}\\s{0,2}$`, 'iu');
const CURRENCY_IN = new RegExp(`^${CURRENCY}|${CURRENCY}$`, 'iu');

/** Nano calls "4 250 EUR" a phone number: an amount of money, with its currency in the item or right beside it. */
function isAmount(t: string, before: string, after: string): boolean {
  const n = AMOUNT_IN.exec(t)?.[1]?.trim();
  return !!n && AMOUNT.test(n) && (CURRENCY_IN.test(t) || CURRENCY_AFTER.test(after) || CURRENCY_BEFORE.test(before));
}
const MAYBE_AMOUNT: EntityType[] = ['PHONE', 'IBAN', 'NATIONAL_ID', 'ID', 'ORG'];

/** The type to seal with, or null for an item that says nothing about anyone. */
function typeOf(type: string, t: string): EntityType | null {
  // a type outside the schema (Nano does not always follow it) is treated as an organisation
  const known = (NANO_TYPES.includes(type) ? type : 'ORG') as EntityType;
  // "in the other files" as an EMAIL: an item that cannot be what its type says is ordinary words, unless a
  // capital or a digit in it could be something real
  // one word without a number ("Box", "Lyon") is not an address
  if (known === 'ADDRESS' && !/\p{Nd}|\p{L}[^\p{L}]+\p{L}/u.test(t)) return null;
  if (!fitsType(known, t)) return /\p{Lu}|\p{Nd}/u.test(t) || !/^[\p{Script=Latin}\s'’,.-]+$/u.test(t) ? 'ORG' : null;
  if (known !== 'ORG' || /\p{L}/u.test(t)) return known;
  // an "organisation" without a letter is a number: a quantity or a year says nothing, a longer one is an ID
  const digits = t.replace(/\P{Nd}/gu, '');
  return digits.length < 4 || /^(?:19|20)\d\d$/.test(digits) ? null : 'ID';
}

const PLACEHOLDER_WORDS = new Set(
  'redacted|masked|hidden|removed|anonymized|anonymised|anonymous|withheld|unknown|n/a|none|null|undefined|caviardé|masqué|anonyme|anonymisé|inconnu|inconnue|supprimé'.split('|'),
);

/** "[Redacted]", "N/A", "XXXX", "____": already hidden, there is nothing to protect. */
function isPlaceholder(t: string): boolean {
  if (t.length > 40) return false;
  const bare = t.replace(/[[\](){}<>"'*_.:]/g, '').trim().toLowerCase();
  return !bare || /^(?:x{2,}|[\s\-–—•#█]+)$/.test(bare) || PLACEHOLDER_WORDS.has(bare);
}

const FUNCTION_WORDS = new Set(
  'the a an he she it we you they i me him her us them his its our your their this that le la les un une il elle on nous vous ils elles ce cet cette ces lui leur je tu moi toi these those every each any chaque aucun aucune plusieurs'.split(' '),
);
/** Roles and groups: they name no one. Only in lower case (or at the start of a sentence): "Patron" is a surname too. */
const GENERIC_NOUNS = new Set(
  ('people person persons team teams member members client clients customer customers user users employee employees staff worker workers colleague colleagues manager managers director directors boss owner owners ' +
    'patient patients doctor doctors nurse nurses teacher teachers student students child children parent parents mother father brother sister son daughter wife husband friend friends family families man men woman women ' +
    'guest guests visitor visitors candidate candidates applicant applicants tenant tenants landlord buyer seller supplier suppliers vendor vendors partner partners company companies bank banks office offices department ' +
    'departments school schools hospital hospitals government project projects document documents file files section sections name names email emails address addresses phone number numbers password passwords account accounts ' +
    'everyone everybody someone somebody anyone anybody nobody all other others two three both ' +
    'personne personnes gens équipe équipes membre membres cliente clientes utilisateur utilisateurs employé employée employés employées salarié salariée salariés collègue collègues responsable responsables directeur directrice patron ' +
    'médecin médecins infirmier infirmière élève élèves étudiant étudiante étudiants enfant enfants mère père frère sœur fils fille femme femmes mari ami amie amis famille familles homme hommes locataire locataires propriétaire ' +
    'acheteur vendeur fournisseur fournisseurs partenaire partenaires société sociétés entreprise entreprises banque banques bureau école écoles hôpital projet projets document fichier nom noms adresse téléphone numéro compte ' +
    'tous toutes autre autres deux trois quelqu un une des du de ' +
    'list table paragraph sentence summary answer reply letter message contract contracts invoice invoices clause clauses text version versions reminder line lines word words letters heading headings title titles ' +
    'liste tableau paragraphe phrase résumé réponse lettre contrat contrats facture factures texte rappel ligne lignes mot mots titre titres accountant comptable senior junior unpaid impayé impayée one four five quatre cinq').split(' '),
);
/** How a follow-up begins: "Now", "Okay", "Ensuite". Only at the start of a sentence: "Next" is a shop too. */
const OPENERS = new Set(
  ('now then next again also okay ok good great fine perfect thanks please yes no not nothing just only same still first finally maintenant ensuite puis encore aussi merci oui non rien bien parfait seulement enfin voilà voici').split(' '),
);
/** "Dr Naima Berrada": the title stays readable, or the answer's "Dear Dr. <twin>" comes back as "Dear Dr. Dr Naima". */
const TITLE_START = /^(?:Mrs?|Ms|Miss|Dr|Prof|Mme|Mlle|Monsieur|Madame|Herr|Frau)\b\.?\s{1,3}(?=\p{Lu})/u;
const TITLE_BEFORE = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Miss|Dr|Prof|M|Mme|Mlle|Me|Monsieur|Madame|Sir|Si|Sidi|Lalla)\.?\s$/iu;

const LINK_WORDS = new Set('and or of in on for to with from by about at as et ou dans sur pour avec par chez au aux en'.split(' '));
const ARTICLE = /^(?:the|a|an|my|your|this|these|all|le|la|les|un|une|des|mon|ma|mes|ce|cet|cette|ces)$/;

/** After a verb, never after a name: "List every person" (but "Ahmed the teacher"). */
const EACH = /^(?:every|each|any|all|these|those|chaque|tous|toutes)$/;

/** "1 March", "30 juin", "March 1st": a day of some year names no one. With a year, the rules decide. */
const MONTH = '(?:jan(?:uary|vier)?|feb(?:ruary)?|f[ée]v(?:rier)?|mar(?:ch|s)|a(?:pril|vril)|ma[yi]|ju(?:ne|in)|ju(?:ly|illet)|aug(?:ust)?|ao[uû]t|sep(?:tember|tembre)|oct(?:ober|obre)|nov(?:ember|embre)|d[eé]c(?:ember|embre))';
const DAY_MONTH = new RegExp(`^(?:(?:le|the|on) )?(?:\\d{1,2}(?:st|nd|rd|th|er)?(?: of)? ${MONTH}|${MONTH} \\d{1,2}(?:st|nd|rd|th)?)$`, 'i');

/** A word of everyday language, whatever its case: an article, a role, a form word. */
export const isEverydayWord = (w: string) => {
  const l = w.toLowerCase();
  return FUNCTION_WORDS.has(l) || GRAMMAR_WORDS.has(l) || LINK_WORDS.has(l) || GENERIC_NOUNS.has(l) || isStopWord(w);
};

/**
 * Only articles, pronouns, roles and form words ("Le", "Policy Summary", "and the people with an email"): not a
 * name of anyone. In a phrase the first word may be a verb, when an article follows ("List the two people").
 */
function onlyGenericWords(t: string): boolean {
  if (t.length > 120 || /\p{Nd}{3}/u.test(t)) return false;
  const words = t.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  const generic = (w: string) => FUNCTION_WORDS.has(w.toLowerCase()) || isStopWord(w) || GRAMMAR_WORDS.has(w) || GENERIC_NOUNS.has(w);
  if (words.length < 3) return words.length > 0 && !/\p{N}/u.test(t) && words.every(generic);
  return words.every((w, i) => generic(w) || LINK_WORDS.has(w) || (i === 0 && (words.length >= 4 && ARTICLE.test(words[1]) || EACH.test(words[1]))));
}

const GRAMMAR_WORDS = new Set([
  ...FUNCTION_WORDS,
  ...'my your is are was do does did can could should would what who how why when where which est sont mon ma mes ton ta tes son sa ses quel quelle quels quelles qui que quoi comment pourquoi moi'.split(' '),
]);
const SENTENCE_START = /(?:^|[.!?:…\n])["'«“(\s]{0,3}$/u;

/** Acronyms everybody uses: never the name of a client. */
const PUBLIC_ACRONYMS = new Set(
  ('TVA VAT HT TTC CDD CDI RH HR AI IA API SQL HTML CSS JS PHP XML JSON CSV PDF URL HTTP HTTPS TCP UDP IP DNS VPN USB CPU GPU RAM SSD OS PC TV SEO CRM ERP KPI ROI PIB GDP CEO CTO CFO PDG DG RTT SMIC URSSAF RSA APL CAF ' +
    'USA US UK EU UE ONU UN OMS WHO OTAN NATO FAQ FYI ASAP RSVP OK MBA PHD ISO RGPD GDPR TOEFL IELTS SMS MMS GPS LED DIY BTC ETF NFT LLM GPT').split(' '),
);

/** Asked for all the time ("in Arabic"), and the name of no client. */
const LANGUAGES = new Set('Arabic English French Spanish German Italian Portuguese Dutch Chinese Japanese Korean Russian Turkish Hindi Darija Amazigh Tamazight Berber Latin Greek Hebrew Polish Swedish Ukrainian Python JavaScript TypeScript Excel Word PowerPoint Markdown'.split(' '));

/** Words of a plain sentence that could be a name: capitalised, not its first word (unless cut from a longer one), not a public acronym. */
function namesIn(t: string, middle = false): { at: number; word: string }[] {
  return [...t.matchAll(/(?<![\p{L}'’])\p{Lu}[\p{L}'’-]*/gu)]
    .filter((m) => (m.index! > 0 || middle) && !/[.!?]\s{1,3}$/.test(t.slice(Math.max(0, m.index! - 4), m.index!)) && !PUBLIC_ACRONYMS.has(m[0]) && !LANGUAGES.has(m[0]) && m[0] !== 'I' && m[0].length > 1)
    .map((m) => ({ at: m.index!, word: m[0] }));
}

/**
 * Nano sometimes returns the request itself as "OTHER" ("Traduis ce texte en anglais"): sealed as a
 * company, the AI would receive a fake company instead of the question. Deliberately narrow: no digit,
 * no symbol, Latin script, at least one grammar word; its capitalised words (a possible name) are still
 * protected, one by one. Typed items (SECRET, ADDRESS…) never reach this; an "ORG" or a "PERSON" only when it is long.
 */
function isPlainSentence(type: EntityType, nanoType: string, t: string): boolean {
  if ((type !== 'ORG' && type !== 'PERSON') || t.length > 400) return false;
  // "under 80 words", never a longer number
  if (!/^\p{Script=Latin}[\p{Script=Latin}\s'’,;:.!?…-]*$/u.test(t.replace(/(?<=\s)\p{Nd}{1,2}(?=\s\p{L})/gu, ''))) return false;
  const words = t.toLowerCase().match(/\p{L}+/gu) ?? [];
  return words.length >= (type === 'PERSON' ? 7 : nanoType === 'ORG' ? 5 : 3) && words.some((w) => GRAMMAR_WORDS.has(w));
}

/** Cut from the middle of the request ("same list in Arabic, with every name..."): long, with the small words of a sentence. */
function isPartOfSentence(t: string): boolean {
  const words = t.toLowerCase().match(/\p{L}+/gu) ?? [];
  return words.length >= 7 && words.filter((w) => GRAMMAR_WORDS.has(w) || LINK_WORDS.has(w)).length >= 2;
}

/** Nano's list -> spans in the chunk. */
export function nanoSpans(chunk: string, entities: NanoEntity[], opts: { ignore?: string[]; offset?: number } = {}): Span[] {
  const off = opts.offset ?? 0;
  const out: Span[] = [];
  for (const e of entities) {
    const said = String(e?.text ?? '').trim();
    const t = e?.type === 'PERSON' ? said.replace(TITLE_START, '') : said;
    if (t.length < 2 || opts.ignore?.some((i) => i.toLowerCase() === t.toLowerCase())) continue;
    const type = typeOf(e.type, t);
    if (!type || isPlaceholder(t)) continue;
    if (DAY_MONTH.test(t) && type !== 'SECRET') continue;
    // "http://host": only the host is swapped, so what leaves is still a link (and restore treats it as one)
    const skip = type === 'ORG' ? (/^[a-z][a-z0-9+.-]{0,15}:\/\//i.exec(t)?.[0].length ?? 0) : 0;
    if (t.length - skip < 2) continue;
    const generic = (type === 'PERSON' || type === 'ORG') && onlyGenericWords(t);
    const sentence = isPlainSentence(type, e.type, t);
    const part = sentence && isPartOfSentence(t);
    const opener = (type === 'PERSON' || type === 'ORG') && OPENERS.has(t.replace(/[,.!:]$/, '').toLowerCase());
    for (const pos of findAll(chunk, t)) {
      if (MAYBE_AMOUNT.includes(type) && isAmount(chunk.slice(pos, pos + t.length), chunk.slice(Math.max(0, pos - 12), pos), chunk.slice(pos + t.length, pos + t.length + 12))) continue;
      // the list's word may differ in case from the text's: what counts is the text
      if ((type === 'PERSON' || type === 'ORG') && !generic && onlyGenericWords(chunk.slice(pos, pos + t.length))) continue;
      const starts = (sentence || opener) && SENTENCE_START.test(chunk.slice(Math.max(0, pos - 4), pos));
      if (opener && (starts || chunk[pos] === chunk[pos].toLowerCase())) continue;
      if (sentence && (starts || part)) {
        // the request itself: only the words in it that could be a name are protected
        for (const k of namesIn(t, !starts)) out.push({ start: off + pos + k.at, end: off + pos + k.at + k.word.length, type, value: chunk.slice(pos + k.at, pos + k.at + k.word.length), source: 'nano', confidence: 0.6 });
        continue;
      }
      // "Le", "He" and "An" are surnames too: after a title they are kept
      if (generic && !TITLE_BEFORE.test(chunk.slice(Math.max(0, pos - 14), pos))) continue;
      const a = pos + skip;
      const b = pos + t.length;
      out.push({ start: off + a, end: off + b, type, value: chunk.slice(a, b), source: 'nano', confidence: 0.75 });
    }
  }
  return out;
}

/** A line this app writes around an attached file or image: not text to read, and the parts start after it. */
const MARKER = /^--- (?:end of )?(?:file|image)-\d{1,2}(?:\.[a-z0-9]{1,10})?(?: \(read on this device(?: by Gemini Nano)?\))? ---$/gm;

/** Cut at a line end or a space, so a name is never split between two prompts; files are cut on their own. */
export function nanoChunks(text: string): { off: number; chunk: string }[] {
  const out: { off: number; chunk: string }[] = [];
  const part = (from: number, to: number) => {
    for (let off = from; off < to; ) {
      let end = Math.min(to, off + CHUNK);
      if (end < to) {
        const line = text.lastIndexOf('\n', end);
        const space = text.lastIndexOf(' ', end);
        if (line > off + CHUNK / 2) end = line + 1;
        else if (space > off + CHUNK / 2) end = space + 1;
      }
      if (text.slice(off, end).trim()) out.push({ off, chunk: text.slice(off, end) });
      off = end;
    }
  };
  let pos = 0;
  for (const m of text.matchAll(MARKER)) {
    part(pos, m.index!);
    pos = m.index! + m[0].length;
  }
  part(pos, text.length);
  return out;
}

// What Nano answered for a part of a text, in memory only: a file is read once, from the moment it is
// attached (a message, while it is being typed), and not again when it is sent or checked.
interface Reading {
  entities: NanoEntity[];
  complete: boolean;
  /** Second reading, told what the first one found: what else could be personal? Null when not done. */
  second: NanoEntity[] | null;
  /** The second reading, while it is being done in the background. */
  later?: Promise<void>;
}
const CACHE_MAX = 400;
const cache = new Map<string, Promise<Reading>>();
export const forgetNano = () => cache.clear();

// Nano answers one prompt at a time. Prompts wait here, not inside Chrome, so their time limit starts when
// their turn comes; a message being sent goes before files being read in the background, and interrupts them.
let waiting = 0; // messages that want Nano now
const wanted = new Map<string, number>(); // parts of the messages being sent: a background reading of one is not interrupted
const typed = new Map<string, number>(); // the typed part of those: its second reading is not interrupted either
const count = (m: Map<string, number>, k: string, n: number) => ((m.get(k) ?? 0) + n > 0 ? m.set(k, (m.get(k) ?? 0) + n) : m.delete(k));
let busy = false;
const queue: { go: () => void; background: boolean }[] = [];

function turn(background: boolean): Promise<void> {
  if (!busy) {
    busy = true;
    return Promise.resolve();
  }
  return new Promise((go) => {
    const at = background ? -1 : queue.findIndex((q) => q.background);
    if (at < 0) queue.push({ go, background });
    else queue.splice(at, 0, { go, background });
  });
}

function nextTurn() {
  const n = queue.shift();
  if (n) n.go();
  else busy = false;
}

/** Something else that asks Nano (reading an image): one prompt at a time, or both are slow and time out. */
export async function inNanoQueue<T>(run: () => Promise<T>): Promise<T> {
  await turn(false);
  try {
    return await run();
  } finally {
    nextTurn();
  }
}

async function askNow(chunk: string, o: { ignore?: string[]; timeoutMs?: number; background?: boolean; stale?: () => boolean }): ReturnType<typeof askNano> {
  const background = !!o.background;
  if (!background) waiting++;
  try {
    await turn(background);
    try {
      return await askNano(chunk, background ? { ...o, giveWay: () => (waiting > 0 && !(o.ignore ? typed : wanted).has(chunk.trim())) || !!o.stale?.() } : o);
    } finally {
      nextTurn();
    }
  } finally {
    if (!background) waiting--;
  }
}

function askOnce(chunk: string, o: { timeoutMs?: number; background?: boolean; stale?: () => boolean }): Promise<Reading> {
  const key = chunk.trim();
  const known = cache.get(key);
  if (known) return known;
  const p = (async (): Promise<Reading> => {
    const reading: Reading = { ...(await askNow(chunk, o)), second: null };
    // in the background there is time for a second opinion too; it never holds the first one back
    if (o.background && reading.complete) reading.later = secondReading(chunk, reading, o);
    return reading;
  })();
  cache.set(key, p);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  // a failed or unfinished answer is asked again next time
  p.then((r) => r.complete || cache.delete(key), () => cache.delete(key));
  return p;
}

/** Told what the first reading found: what else could be personal? */
async function secondReading(chunk: string, reading: Reading, o: { timeoutMs?: number; background?: boolean; stale?: () => boolean }): Promise<void> {
  const known = [...new Set(reading.entities.map((e) => String(e.text).trim()))].filter(Boolean);
  const again = await askNow(chunk, { ...o, ignore: known }).catch(() => null);
  if (again?.complete) reading.second = again.entities.filter((e) => !known.some((k) => k.toLowerCase() === String(e.text).trim().toLowerCase()));
}

const KEEP_CUT_MS = 120_000; // a reading cut short twice is used again this long, then Nano is asked again
const BUDGET_MS = 60_000; // all the prompts for one text (a long attached document)

export interface NanoResult {
  spans: Span[];
  complete: boolean;
  /** What the second readings add (never sealed by itself: offered to the user), null when one is missing. */
  second: Span[] | null;
}

/**
 * What Nano found, or null when it read nothing. `complete` is false when only a part was read (one
 * prompt failed, or a long document ran out of time): what it did find still counts, but the caller
 * must not say the whole text had Nano's reading.
 */
export async function detectNano(text: string, opts: { ignore?: string[]; timeoutMs?: number; budgetMs?: number; background?: boolean; stale?: () => boolean } = {}): Promise<NanoResult | null> {
  const ignore = opts.ignore ?? [];
  const spans: Span[] = [];
  if (Date.now() < pausedUntil && !opts.background) return null;
  const until = Date.now() + (opts.budgetMs ?? BUDGET_MS);
  let answered = 0;
  let read = 0; // to the end
  const chunks = nanoChunks(text);
  const sending = !opts.background && !ignore.length;
  const keys = sending ? chunks.map((c) => c.chunk.trim()) : [];
  // what the user typed stands before the first file
  const files = text.search(MARKER);
  const own = sending && files >= 0 ? keys.filter((_, i) => chunks[i].off < files) : [];
  for (const k of keys) count(wanted, k, 1);
  for (const k of own) count(typed, k, 1);
  if (sending) waiting++; // also while it waits for a reading begun in the background
  const seen: { off: number; chunk: string; found: Reading }[] = [];
  for (const { off, chunk } of chunks) {
    if (Date.now() > until || opts.stale?.()) break;
    try {
      while (opts.background && waiting > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
      const ask = () => (ignore.length ? askNow(chunk, { ignore, timeoutMs: opts.timeoutMs }).then((r): Reading => ({ ...r, second: null })) : askOnce(chunk, opts));
      let found = await ask();
      if (!found.complete && !ignore.length && Date.now() < until) {
        // once more: Nano rarely goes round in circles twice on the same text
        const again = await ask().catch(() => found);
        found = { entities: [...found.entities, ...again.entities], complete: again.complete, second: again.second };
        // cut short twice: "Protect & send" on the same text must not wait for both again
        const key = chunk.trim();
        if (!found.complete && !opts.background && found.entities.length && !cache.has(key)) {
          const twice = Promise.resolve(found);
          cache.set(key, twice);
          setTimeout(() => cache.get(key) === twice && cache.delete(key), KEEP_CUT_MS);
        }
      }
      for (const s of nanoSpans(chunk, found.entities, { ignore, offset: off })) spans.push(s);
      seen.push({ off, chunk, found });
      timeoutsInARow = 0;
      answered++;
      if (found.complete) read++;
    } catch (err) {
      const msg = (err as Error).message;
      console.info('[airlock] Nano did not read a part, rules tier only there:', msg);
      if (!/timed out/i.test(msg)) {
        if (!answered) break; // not available at all: do not try the rest
      } else if (!opts.background && ++timeoutsInARow >= 2) {
        pausedUntil = Date.now() + PAUSE_MS;
        timeoutsInARow = 0;
        console.info('[airlock] Gemini Nano is busy: rules tier only for the next minute');
        break;
      }
    }
  }
  if (sending) waiting--;
  for (const k of keys) count(wanted, k, -1);
  const complete = !!answered && read === chunks.length;
  let second: Span[] | null = null;
  if (complete && sending && files >= 0) {
    // Files Nano has read to the end are not read again to be sent (like a long document): what a second reading in
    // the background had time to find counts, and only the typed part is asked about now.
    const mine = seen.slice(0, own.length);
    for (const x of mine) {
      if (!x.found.second) await x.found.later; // begun while it was typed
      if (!x.found.second) await secondReading(x.chunk, x.found, { timeoutMs: 8000 });
    }
    if (mine.every((x) => x.found.second)) second = seen.flatMap((x) => nanoSpans(x.chunk, x.found.second ?? [], { offset: x.off }));
  } else if (complete && seen.every((x) => x.found.second)) second = seen.flatMap((x) => nanoSpans(x.chunk, x.found.second!, { offset: x.off }));
  for (const k of own) count(typed, k, -1);
  return answered ? { spans, complete, second } : null;
}

/** Nano's JSON, even wrapped in a ```json fence or a sentence; anything unreadable throws (rules tier carries on). */
export function parseEntities(raw: string): { entities?: { type: string; text: string }[] } {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a === -1 || b < a) throw new Error(`Nano did not return JSON: ${raw.slice(0, 40)}`);
  const parsed = JSON.parse(raw.slice(a, b + 1));
  if (!parsed || typeof parsed !== 'object' || (parsed.entities !== undefined && !Array.isArray(parsed.entities))) throw new Error('Nano returned an unexpected shape');
  return parsed;
}

const LATIN = /[\p{Script=Latin}]/u;
const LOWER = /\p{Ll}/u;
const UPPER = /\p{Lu}/u;

/**
 * Does the match at [a, b) start and end where a word does? "Al" inside "also" is not the person Al
 * (widening to whole words would then seal "also"). A join such as "AnaRuiz", "ana_ruiz" or "ana99" counts as
 * an edge, and so does any other script: Arabic writes "and" and "to" glued to the name.
 */
function wholeWord(hay: string, a: number, b: number): boolean {
  const edge = (l: string, r: string) =>
    !l || !r || !LATIN.test(l) || !LATIN.test(r) || (LOWER.test(l) && UPPER.test(r));
  return edge(hay[a - 1] ?? '', hay[a]) && edge(hay[b - 1], hay[b] ?? '');
}

/** Every occurrence; those inside a longer word only when Nano's item never stands on its own. */
function findAll(hay: string, needle: string): number[] {
  const res: number[] = [];
  const h = hay.toLowerCase();
  const n = needle.toLowerCase();
  // a character whose lower case is longer ("İ") would shift every position after it
  if (h.length !== hay.length || n.length !== needle.length) {
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) res.push(i);
  } else for (let i = h.indexOf(n); i !== -1; i = h.indexOf(n, i + 1)) res.push(i);
  const whole = res.filter((i) => wholeWord(hay, i, i + needle.length));
  return whole.length ? whole : res;
}
