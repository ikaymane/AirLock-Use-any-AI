// Ported from Nassime's engine (packages/core/src/locales.ts), adapted to Airlock spans.
// Detection rules, organized as an always-on international core plus pluggable locale packs.
// A pack only adds identifier formats (and a few country-specific health words): names, titles
// and English/French vocabulary live in the core because they cross borders.
//
// Airlock changes: his PASSPORT and BANK_ACCOUNT map to our NATIONAL_ID and IBAN ("bank account")
// types; EMAIL, CARD and IBAN stay with our own hardened detectors in rules.ts; every rule here is
// run on normalized text and must stay linear on adversarial input (red-team DoS suite).
import type { EntityType as AirlockType, Span } from '../../types';
import {
  aadhaarValid,
  abaRoutingValid,
  bsnValid,
  digitCount,
  digitsOf,
  euVatValid,
  itinValid,
  nhsNumberValid,
  nirValid,
  refineIban,
  spanishIdValid,
  ssnValid,
} from './validators';
import {
  CURRENCY_AFTER,
  CURRENCY_BEFORE,
  FIRST_NAMES,
  HEALTH_ACRONYMS,
  HEALTH_TERMS_EN,
  HEALTH_TERMS_FR,
  MAGNITUDE,
  MONTHS,
  NAME_PARTICLE_PATTERN,
  NOT_A_NAME,
  NUM,
  PERSON_CUES,
  TITLES,
  FORM_WORDS,
} from './lexicon';

export type LocaleId = 'US' | 'UK' | 'EU' | 'FR' | 'MA' | 'IN';
export const ALL_LOCALES: LocaleId[] = ['US', 'UK', 'EU', 'FR', 'MA', 'IN'];
type EntityType = AirlockType | 'PASSPORT' | 'BANK_ACCOUNT';
const AIRLOCK_TYPE: Partial<Record<EntityType, AirlockType>> = { PASSPORT: 'NATIONAL_ID', BANK_ACCOUNT: 'IBAN' };

export interface PatternRule {
  type: EntityType;
  /** Global regex (the `g` flag is added when missing, `d` when a group is used). */
  re: RegExp;
  /** Capture group holding the sensitive value (default: whole match). */
  group?: number;
  /** Returns false to drop a match (checksums, digit counts...). */
  validate?: (value: string) => boolean;
  /** Returns the prefix of the match to keep, or null to drop it. */
  refine?: (value: string) => string | null;
  /** Trailing characters to trim (default: spaces and punctuation, including a final dot). */
  trim?: RegExp;
}

export interface LocalePackInfo {
  id: LocaleId;
  label: string;
  description: string;
  /** Sample formats, for a settings UI. */
  examples: string[];
}

export interface LocalePack extends LocalePackInfo {
  patterns: PatternRule[];
  /** Country-specific health vocabulary (regex fragments), active only with the pack. */
  healthTerms?: string[];
}

function rule(type: EntityType, re: RegExp, opts: Omit<PatternRule, 'type' | 're'> = {}): PatternRule {
  const flags = new Set(re.flags);
  flags.add('g');
  if (opts.group) flags.add('d');
  return { type, re: new RegExp(re.source, [...flags].join('')), ...opts };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "client" -> "[Cc]lient" so cue words match at the start of a sentence too. */
const anyCase = (words: string[]) =>
  words.map((w) => `[${w[0].toUpperCase()}${w[0]}]${escapeRe(w.slice(1))}`).join('|');

const healthRule = (terms: string[]) =>
  rule('HEALTH', new RegExp(`(?<![\\p{L}])(?:${terms.join('|')})(?![\\p{L}])`, 'giu'));

// ---------------------------------------------------------------------------------------------
// Name building blocks
// ---------------------------------------------------------------------------------------------
/** Capitalised name word: "Benali", "Jean-Pierre", "O'Neil", "D'Souza", "McDonald" (not "Chraibi's"). */
// hyphen parts are bounded: "Jean-Jean-Jean-…" (60k) was 46 s with `*` (every part restarted the scan)
const NAME_WORD = "(?:\\p{Lu}['’])?\\p{Lu}\\p{Ll}+(?:\\p{Lu}\\p{Ll}+)?(?:-\\p{Lu}?\\p{Ll}+){0,3}";
/** One or more lower-case particles: "van der", "de la", "el", "ben". */
const PARTICLES = `${NAME_PARTICLE_PATTERN}(?: ${NAME_PARTICLE_PATTERN})*`;
const NAME_TAIL = `(?:[ -](?:${NAME_WORD}|${PARTICLES}(?=[ -]\\p{Lu}))){0,3}`;
/** A full or partial name, possibly starting with particles ("van der Berg" after "Mr"). */
const NAME = `(?:${PARTICLES} )?${NAME_WORD}${NAME_TAIL}`;
const TITLE = `(?:${TITLES.join('|')}|M\\.)`;

const ORG_SUFFIX =
  '(?:SARLAU|SARL|SAS|SA|S\\.A\\.|Ltd\\.?|Limited|LLC|L\\.L\\.C\\.|LLP|PLC|plc|Inc\\.?|Corp\\.?|Corporation|' +
  'GmbH|AG|KG|BV|B\\.V\\.|NV|N\\.V\\.|SpA|S\\.p\\.A\\.|Srl|S\\.r\\.l\\.|SL|S\\.L\\.|Oy|A\\/S|' +
  'Pty(?:\\s+Ltd\\.?)?|Group|Groupe|Holdings?|Partners|Associates|Clinic|Clinique|Hospital|Hôpital|Infirmary|' +
  'Medical\\s+Cent(?:er|re)|Health\\s+Cent(?:er|re)|Assurances?|Insurance|Bank|Banque|Foundation|Fondation|' +
  'Trust|University|Université|Solicitors|Chambers)';

/** Document / sentence words that start a phrase before an organisation name ("Facture du Crédit Agricole"). */
const DOC_WORDS =
  '(?:Facture|Invoice|Contrat|Contract|Rapport|Report|Lettre|Letter|Dossier|Courrier|Virement|Paiement|Payment|Devis|Quote|' +
  'Avis|Note|Relevé|Statement|Attestation|Offre|Offer|Commande|Order|Merci|Bonjour|Chez|Pour|Avec|Selon)';

/** Identifier labels: "CIN KG 287637" is an ID card number, not a company "CIN KG". */
const ID_LABELS = '(?:CIN|CNSS|CNOPS|PAN|NIE|DNI|NIF|CIF|SSN|ITIN|NIR|BSN|IBAN|RIB|VAT|TVA|NHS|UID|DOB|PIN|ZIP)';

const STREET_FIRST =
  '(?:[Rr]ue|[Aa]venue|[Aa]v\\.|[Bb]oulevard|[Bb]d|[Bb]lvd|[Aa]llée|[Ii]mpasse|[Cc]hemin|[Qq]uai|Place|Route|' +
  '[Ll]otissement|[Ll]ot\\.?|[Rr]ésidence|Residence|[Ii]mmeuble|[Ii]mm\\.|[Aa]pt\\.?|[Aa]ppt\\.?|' +
  '[Aa]partment|[Cc]alle|[Aa]venida|[Pp]laza|Via|Viale|Piazza|Corso|[Mm]ontée|[Ss]entier|[Hh]ameau|[Ff]aubourg|' +
  '[Cc]haussée|[Ll]ieu-dit|Contrada|Vicolo|Borgo|Strada|Largo|Camino|Carrer|Rua|Travessa|Rambla|Paseo|Ronda|Avinguda)';

/** Street words that are also everyday words ("Cours de Mathématiques", "Passage of time"): only after a number. */
const STREET_FIRST_NUM = '(?:[Cc]ours|[Pp]assage|[Pp]romenade|[Ee]splanade|[Cc]ité|[Ss]quare|[Pp]arvis|[Tt]raverse)';

const STREET_LAST =
  '(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct|Place|Pl|Terrace|Way|Close|' +
  'Crescent|Square|Sq|Parkway|Pkwy|Highway|Hwy|Row|Mews|Gardens|Grove|Hill|Park|Walk|Circle|Cir|Trail|Plaza)';

/** More street types (USPS, UK, India). Also everyday words, so they need a capitalised word before them,
 *  and may then be written in lower case ("052 Katie pine", "368 Bibi viaduct", "3 Hills" stays prose). */
const STREET_LAST_WEAK =
  '(?:[Aa]lley|[Aa]nnex|[Aa]rcade|[Bb]ayou|[Bb]each|[Bb]end|[Bb]luffs?|[Bb]ranch|[Bb]ridge|[Bb]rooks?|[Bb]urgs?|[Bb]ypass|' +
  '[Cc]anyon|[Cc]auseway|[Cc]enters?|[Cc]entres?|[Cc]ircles|[Cc]liffs?|[Cc]ommons?|[Cc]orners?|[Cc]ourts|[Cc]oves?|[Cc]reek|' +
  '[Cc]rest|[Cc]rossing|[Cc]rossroads?|[Dd]ale|[Dd]rives|[Ee]states?|[Ee]xpressway|[Ee]xtensions?|[Ff]alls?|[Ff]erry|' +
  '[Ff]lats?|[Ff]ords?|[Ff]orest|[Ff]orges?|[Ff]orks?|[Ff]reeway|[Gg]ateway|[Gg]lens?|[Gg]reens?|[Gg]roves|[Hh]arbou?rs?|[Hh]aven|' +
  '[Hh]eights|[Hh]ighroad|[Hh]ills|[Hh]ollow|[Ii]nlet|[Ii]slands?|[Ii]sles?|[Jj]unctions?|[Kk]nolls?|[Ll]akes?|[Ll]anding|' +
  '[Ll]ocks?|[Ll]oop|[Mm]anors?|[Mm]eadows?|[Mm]ills?|[Mm]otorway|[Mm]ount|[Mm]ountains?|[Oo]rchard|[Oo]val|' +
  '[Oo]verpass|[Pp]arks|[Pp]arkways|[Pp]ath|[Pp]ike|[Pp]ines?|[Pp]lains?|[Pp]orts?|[Pp]rairie|[Rr]adial|[Rr]amp|[Rr]anch|' +
  '[Rr]apids?|[Rr]idges?|[Rr]ise|[Rr]iver|[Rr]oads|[Rr]oute|[Rr]ound|[Ss]hoals?|[Ss]hores?|[Ss]kyway|[Ss]prings?|[Ss]purs?|' +
  '[Ss]quares|[Ss]tation|[Ss]travenue|[Ss]treets|[Ss]ummit|[Tt]hroughway|[Tt]race|[Tt]rack|[Tt]rafficway|[Tt]unnel|[Tt]urnpike|' +
  '[Uu]nderpass|[Vv]alleys?|[Vv]iaduct|[Vv]illages?|[Vv]ille|[Vv]ista|[Ww]alks|[Ww]ays|[Ww]ells?|[Ww]ynd|' +
  '[Mm]arg|[Nn]agar|[Cc]howk|[Gg]anj|[Zz]ila|[Ee]ntrance|[Pp]lace|[Ll]ane|[Ss]treet|[Rr]oad|[Aa]venue|[Dd]rive|[Cc]ourt)';

/** Apartment / unit lines: "Apt. 698", "Appartamento 5", "H.No. 23". Weak words ("Unit 3", "Suite 2") only after a comma or at a line start. */
const UNIT_STRONG = '(?:Apt\\.?|Apartment|Appt\\.?|Flat|Appartement|Appartamento|Apartamento|Penthouse|Triplex|Duplex|H\\.\\s?No\\.?)';
const UNIT_WEAK = '(?:Suite|Ste\\.?|Unit|Studio|Block|Bloc|Bldg\\.?|Building|Floor|Étage|Etage|Piso|Piano|Room|Mansion|Farmhouse|Cottage|Villa)';

/** Words that describe a kind of product or body, not a name: "Health Insurance", "This Flood Insurance",
 *  "Our Partners", "Medical Center" are categories; "Allianz Insurance", "Northwind Group" are names. */
const GENERIC_ORG_WORD = new Set(
  `this the that these those our your their its my his her a an any each every all such same other new old
   health life travel medical disability legal flood mental home car auto motor dental business liability property
   credit fire marine cargo vision accident income pet crop title umbrella flood earthquake renters tenants landlord
   general public private national international global local regional federal state city county municipal community
   central main head first second third primary secondary higher further adult child children family student students
   online digital retail investment investments commercial corporate employee employees workers workers' professional
   group term whole universal variable mortgage loan savings deposit insurance financial management consulting services
   service technology technologies data security risk compliance support customer customers client clients sales
   marketing research development education training care hospital university bank clinic trust foundation partners
   associates holdings holding de la le les du des of and for et und y in on at to with by from`.split(/\s+/),
);

const FORM_WORD_SET = new Set(FORM_WORDS.map((w) => w.toLowerCase()));
/** "Performance Goals", "Personal Information", "Release Form": Title Case headings after a role word
 *  ("Employee Performance Goals"), not people. Names rarely end like abstract nouns. */
function headingWords(v: string): boolean {
  return v
    .split(/[\s-]+/)
    // (not -ence/-ance/-ies/-ed: Lawrence, Lance, Davies, Ahmed; "-ment" only past 7 letters: Clement)
    .some((w) => FORM_WORD_SET.has(w.toLowerCase()) || /(?:tion|sion|ness|ship|ities|ogy|ings)$/i.test(w) || (w.length > 7 && /ments?$/i.test(w)));
}

function genericOrg(v: string): boolean {
  const words = v.split(/\s+/).filter(Boolean);
  // everything but the last word (the suffix) is generic: no name in it
  return words.length > 1 && words.slice(0, -1).every((w) => GENERIC_ORG_WORD.has(w.toLowerCase().replace(/[.,'’]+$/, '')));
}

/** Day/month validity for numeric dates (either day-first or month-first). */
function plausibleDate(v: string): boolean {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d+$/.exec(v);
  if (!m) return true;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a >= 1 && b >= 1 && ((a <= 31 && b <= 12) || (a <= 12 && b <= 31));
}

/** "1st July", "July 2020": a real day (1-31) or a year. Lowercase "may"/"march" next to a bare number is
 *  a verb more often than a month ("you may 5 times", "march 3 miles"), so it needs an ordinal or a year. */
function partialDate(v: string): boolean {
  const words = v.split(/[\s.,]+/).filter((w) => w && w.toLowerCase() !== 'of');
  const month = words.find((w) => /^\p{L}{3,}$/u.test(w));
  const num = words.find((w) => /^\d/.test(w));
  if (!month || !num) return false;
  const year = /^\d{4}$/.test(num);
  const n = parseInt(num, 10);
  if (!year && (n < 1 || n > 31)) return false;
  if (!year && /^\d+$/.test(num) && /^(?:may|mar|march)$/.test(month)) return false;
  // "5th of May" is a date, "version 2 of March" is not
  if (/\sof\s/i.test(v) && /^\d+$/.test(num)) return false;
  return true;
}

/** International numbers: 8-15 digits once the "00" prefix and a "(0)" trunk digit are dropped. */
function intlPhoneOk(v: string): boolean {
  const n = digitsOf(v.replace(/\(0\)/, '').replace(/^00/, '')).length;
  return n >= 8 && n <= 15;
}

const digitsBetween = (min: number, max: number) => (v: string) => {
  const n = digitCount(v);
  return n >= min && n <= max;
};

// ---------------------------------------------------------------------------------------------
// International core (always on)
// ---------------------------------------------------------------------------------------------
export const INTL_PATTERNS: PatternRule[] = [
  // EMAIL: handled by rules.ts (this pattern was quadratic on "a.a.a.a…" pastes).

  // International phone numbers: +CC or 00CC, optional "(0)" trunk digit, common groupings.
  rule('PHONE', /(?<![\w+])(?<!\d[ .-])(?:\+|\b00)[1-9]\d{0,2}(?:[ .\xA0-]?\(0\))?(?:[ .\xA0-]?\(?\d{1,5}\)?){1,6}(?!\d)/g, {
    validate: intlPhoneOk,
  }),
  // Any national format when labelled: "Tel: ...", "Mobile ...", "téléphone : ...".
  rule(
    'PHONE',
    /(?<![\p{L}])(?:[Pp]hone|PHONE|[Tt]el(?:ephone)?|TEL|[Mm]obile|[Mm]ob|[Cc]ell(?:phone)?|[Ff]ax|WhatsApp|[Tt]él(?:éphone)?|[Pp]ortable|[Tt]elefon|[Hh]andy|[Tt]eléfono|[Mm]óvil|[Cc]elular|[Tt]elefone|[Tt]elefono)\.?(?:\s*(?:[Nn]o\.?|[Nn]umber|[Nn]r\.?|#|n°|nº))?\s*(?:[:#.]\s*)?((?:\+|00)?[\d(][\d \xA0()./-]{5,22}\d)/gu,
    { group: 1, validate: digitsBetween(7, 15) }
  ),

  // IBAN with mod-97 checksum and registry length (any country).
  rule('IBAN', /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,3})?\b/g, { refine: refineIban }),

  // CARD: handled by rules.ts (Luhn with any separator, incl. the attack-lab tricks).

  // Passports, only when labelled (English, French, Spanish, Italian, Portuguese, German, Dutch).
  rule(
    'PASSPORT',
    /(?<![\p{L}])(?:[Pp]assport|PASSPORT|[Pp]asseport|[Pp]asaporte|[Pp]assaporto|[Pp]assaporte|[Rr]eisepass|[Pp]aspoort)(?:\s+(?:[Nn]o\.?|[Nn]umber|[Nn]um(?:éro|ero)?\.?|[Nn]r\.?|n°|nº|#|ID))?\s*(?:[:#]\s*)?(?:(?:is|est|es|ist)\s+)?([A-Z0-9]{1,3} ?\d[A-Z0-9]{4,8})(?![A-Za-z0-9])/gu,
    { group: 1, validate: (v) => /^[A-Z0-9]{6,10}$/.test(v.replace(/ /g, '')) && digitCount(v) >= 2 }
  ),

  // Case, file, contract, member, invoice, record numbers (English, French, Spanish, German labels).
  rule(
    'ID',
    /\b(?:[Dd]ossier|[Cc]ase|[Ff]ile|[Rr]ef(?:erence)?|[Rr]éf(?:érence)?|[Mm]atter|[Cc]ontract|[Cc]ontrat|[Ii]nvoice|[Ff]acture|[Pp]olicy|[Cc]laim|[Mm]ember(?:ship)?\s+(?:ID|[Nn]umber|[Nn]o\.?)|[Ss]ubscriber\s+ID|[Gg]roup\s+(?:[Nn]umber|[Nn]o\.?)|[Pp]atient\s+ID|[Ii]nsurance\s+ID|MRN|[Mm]edical\s+[Rr]ecord(?:\s+[Nn]umber)?|[Ee]mployee\s+(?:ID|[Nn]umber|[Nn]o\.?)|[Ss]taff\s+(?:ID|[Nn]umber|[Nn]o\.?)|[Pp]ayroll\s+(?:ID|[Nn]umber)|[Mm]atricule|[Ll]icen[cs]e|[Dd]ocket|[Ee]xpediente|[Aa]ktenzeichen)(?:\s*(?:[Nn][°º]|[Nn]o\.?|[Nn]umber|[Nn]um\.?|[Nn]r\.?|#|:))?\s*(?:[:#]\s*)?([A-Z0-9][A-Za-z0-9/.-]*\d[A-Za-z0-9/-]*)/g,
    { group: 1, validate: (v) => v.length >= 3 }
  ),
  rule('ID', /\b[Nn][°º]\s*([A-Z0-9][A-Za-z0-9/.-]*\d[A-Za-z0-9/-]*)/g, { group: 1 }),

  // Bank account numbers when labelled ("Account No. 41022389", "compte n° ...", "Kontonummer ...").
  rule(
    'BANK_ACCOUNT',
    /(?<![\p{L}])(?:[Aa]ccount|[Aa]cct\.?|[Aa]\/[Cc]|[Nn]uméro\s+de\s+compte|[Cc]ompte(?:\s+bancaire)?|[Kk]onto(?:nummer|-?[Nn]r\.?)?|[Nn]úmero\s+de\s+cuenta|[Cc]uenta|[Rr]ekening(?:nummer)?|[Cc]onto)(?:\s+(?:[Nn]umber|[Nn]o\.?|[Nn]r\.?|n°|nº|#|numéro))?\s*(?:[:#]\s*)?(\d(?:[ -]?\d){5,19})(?![ -]?\d)/gu,
    { group: 1 }
  ),

  // Amounts with a currency symbol, ISO code or word, before or after the number.
  rule(
    'MONEY',
    new RegExp(
      `(?<![\\p{L}\\d])${CURRENCY_BEFORE}\\s?${NUM}${MAGNITUDE}|(?<![\\d.,])${NUM}${MAGNITUDE}\\s?${CURRENCY_AFTER}`,
      'gu'
    )
  ),

  // Specific dates (birth dates included): 14/03/1985, 1985-03-14, 14 March 1985, March 14, 1985, 14. März 1985.
  rule(
    'DATE',
    new RegExp(
      `\\b\\d{1,2}[/.-]\\d{1,2}[/.-](?:\\d{4}|\\d{2})\\b|\\b(?:19|20)\\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])\\b|` +
        // French ordinals too: "17e septembre 1937", "octobre 1er, 1935", and month/year "décembre/44"
        `\\b\\d{1,2}(?:st|nd|rd|th|er|ème|eme|e)?\\.?\\s+${MONTHS}\\.?,?\\s+\\d{4}\\b|\\b${MONTHS}\\s+\\d{1,2}(?:st|nd|rd|th|er)?,?\\s+\\d{4}\\b|` +
        `(?<![\\p{L}])${MONTHS}\\/(?:\\d{4}|\\d{2})(?![\\p{L}\\d])`,
      'giu'
    ),
    { validate: plausibleDate }
  ),

  // Partial dates: "1st July", "July 4th", "15 mars", "July 2020". A day and a month (a birthday) or a month
  // and a year (a start date) still date a person's life. The full-date rule above wins where both match.
  rule(
    'DATE',
    new RegExp(
      `(?<![\\p{L}\\d/.-])\\d{1,2}(?:st|nd|rd|th|er|ème|eme|e)?\\.?\\s+(?:of\\s+)?${MONTHS}(?![\\p{L}])|` +
        `(?<![\\p{L}])${MONTHS}\\.?\\s+\\d{1,2}(?:st|nd|rd|th|er)?(?![\\p{L}\\d]|[:.,/]\\d)|` +
        `(?<![\\p{L}])${MONTHS}\\.?,?\\s+(?:19|20)\\d{2}(?![\\p{L}\\d])`,
      'giu'
    ),
    { validate: partialDate }
  ),

  // Health: English and French vocabulary, acronyms (case-sensitive), and "diagnosed with X" phrases.
  healthRule([...HEALTH_TERMS_EN, ...HEALTH_TERMS_FR]),
  rule('HEALTH', new RegExp(`(?<![\\p{L}])(?:${HEALTH_ACRONYMS.join('|')})(?![\\p{L}])`, 'gu')),
  rule(
    'HEALTH',
    /(?<![\p{L}])(?:diagnosed with|suffers? from|suffering from|treated for|treatment for|(?:medical|family|past) history of|admitted for|hospitali[sz]ed for|diagnostiquée? (?:avec|d['’]une?|de)|atteinte? (?:d['’]une?|de)|souffre (?:d['’]une?|de)|soignée? pour|traitée? pour|hospitalisée? pour)\s+([\p{L}][\p{L}0-9 '’-]{2,40}?)(?=[,.;:\n)]|\s+(?:and|since|for|in|at|which|that|et|depuis|pour|à|en|qui)(?![\p{L}])|$)/giu,
    { group: 1 }
  ),

  // Addresses: "27 rue Ibn Batouta", "Résidence Al Andalous", "calle Mayor 5"...
  rule(
    'ADDRESS',
    new RegExp(
      `(?<![\\p{L}])(?:\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+)?${STREET_FIRST}\\s+[\\p{L}\\d'’.-]+(?:\\s+[\\p{L}\\d'’-]+){0,5}?` +
        `(?=\\s*[,.;\\n)]|\\s+(?:in|à|at|on|and|et|near)(?![\\p{L}])|$)(?:,\\s*\\d{5}\\s+\\p{Lu}[\\p{L}-]+)?`,
      'gu'
    )
  ),
  // ... and the English order: "1842 Maple Avenue, Apt 3B", "221B Baker Street", "14 Cavendish Road".
  rule(
    'ADDRESS',
    new RegExp(
      // a dot only ends a short abbreviation ("St. Mary's Road"): "98765 43210. PIN 22 Elm Street" is two sentences, not one address
      `(?<![\\p{L}\\d])\\d{1,5}[A-Za-z]?(?:-\\d{1,5})?\\s+(?:(?:\\p{Lu}\\p{Ll}{0,2}\\.|[\\p{Lu}\\d][\\p{L}\\d'’-]*)\\s+){0,4}${STREET_LAST}\\.?(?![\\p{L}])` +
        `(?:\\s+(?:N|S|E|W|NE|NW|SE|SW)(?![\\p{L}]))?(?:,?\\s+(?:Apt|Apartment|Suite|Ste|Unit|Flat|Floor|Fl)\\.?\\s*#?\\s*[A-Za-z0-9-]{1,6})?`,
      'gu'
    )
  ),
  // ... with the longer list of street types: at least one capitalised word before the type, which
  // may then be lower case ("052 Katie pine", "13/34 Mani Marg", "39 Holloway Round")
  rule(
    'ADDRESS',
    new RegExp(
      `(?<![\\p{L}\\d/])\\d{1,5}(?:\\/\\d{1,5})?[A-Za-z]?\\s+(?:(?:\\p{Lu}\\p{Ll}{0,2}\\.|\\p{Lu}[\\p{L}\\d'’-]*)\\s+){1,4}${STREET_LAST_WEAK}\\.?(?![\\p{L}])` +
        `(?:,?\\s+(?:${UNIT_STRONG}|${UNIT_WEAK})\\s?#?\\s?[A-Za-z0-9-]{1,6})?`,
      'gu'
    )
  ),
  // "12 cours Lafayette", "3 passage du Désir": everyday words, so a house number is required
  rule(
    'ADDRESS',
    new RegExp(
      `(?<![\\p{L}\\d])\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+${STREET_FIRST_NUM}\\s+[\\p{L}\\d'’.-]+(?:\\s+[\\p{L}\\d'’-]+){0,5}?` +
        `(?=\\s*[,.;\\n)]|\\s+(?:in|à|at|on|and|et|near)(?![\\p{L}])|$)`,
      'gu'
    )
  ),
  // apartment / unit lines on their own: "Apt. 698", "Appartamento 5"; "Unit 196" only after a comma or a line start
  rule('ADDRESS', new RegExp(`(?<![\\p{L}\\d])${UNIT_STRONG}\\s?#?\\s?\\d{1,5}[A-Za-z]?(?![\\p{L}\\d])`, 'gu')),
  rule('ADDRESS', new RegExp(`(?<=(?:^|[,>\\n])[ \\t]{0,3})${UNIT_WEAK}\\s?#?\\s?\\d{1,5}[A-Za-z]?(?![\\p{L}\\d])(?![ \\t]+(?:of|de|du|in|for|from|to)(?![\\p{L}]))`, 'gmu')),

  // People: after a title, a known first name, or a cue word ("patient", "salarié"...).
  // not after a digit: "…145M. Gehalt" is the end of an ID, not "M. Gehalt"
  rule('PERSON', new RegExp(`(?<![\\p{L}\\p{N}])${TITLE}\\.?\\s+(${NAME}|\\p{Lu}{2,}(?:\\s+\\p{Lu}{2,})?)`, 'gu'), { group: 1 }),
  rule('PERSON', new RegExp(`(?<![\\p{L}])(?:${FIRST_NAMES.join('|')})(?![\\p{L}])${NAME_TAIL}`, 'gu')),
  rule(
    'PERSON',
    new RegExp(`(?<![\\p{L}])(?:${anyCase(PERSON_CUES)}):?\\s+(?!${NOT_A_NAME}(?![\\p{L}]))(${NAME})`, 'gu'),
    { group: 1, validate: (v) => !headingWords(v) }
  ),

  // Organisations: legal or sector suffix ("Northwind Logistics Ltd", "Van der Berg Logistics B.V.")...
  rule(
    'ORG',
    new RegExp(
      // "Facture du X Bank" is a document word + the organisation; "CIN AG302090" is an ID, not a German AG
      `(?<![\\p{L}\\p{N}-])(?!National\\s+Insurance(?![\\p{L}]))(?!${DOC_WORDS}\\s+(?:${NAME_PARTICLE_PATTERN}|of|from)\\s)(?!${ID_LABELS}\\s)(?:${NAME_WORD}|\\p{Lu}{2,})(?:[ \\t]+(?:${NAME_WORD}|\\p{Lu}{2,}|&|of|and|for|${NAME_PARTICLE_PATTERN})){0,4}[ \\t]+${ORG_SUFFIX}(?![\\p{L}\\p{N}])`,
      'gu'
    ),
    { trim: /[\s,;:'’-]+$/u, validate: (v) => !genericOrg(v) }
  ),
  // ... or a French prefix ("Clinique Al Amal", "Cabinet Benjelloun").
  rule(
    'ORG',
    new RegExp(
      `(?<![\\p{L}])(?:Clinique|Cabinet|Hôpital|Société|Fondation|Université|Laboratoire)\\s+(?:${NAME_PARTICLE_PATTERN}\\s+)?${NAME_WORD}(?:\\s+${NAME_WORD})?`,
      'gu'
    )
  ),
];

// ---------------------------------------------------------------------------------------------
// Locale packs
// ---------------------------------------------------------------------------------------------
const US_STATES =
  '(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|' +
  'ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR)';

const CITY = "\\p{Lu}[\\p{L}'’-]+(?:\\s(?:am|an|im|bei|sur|en)\\s\\p{Lu}[\\p{L}'’-]+)?";

/** 5-digit postcode + city (France, Germany, Spain, Italy...), at the start of a line, after a comma, or with a country prefix. */
const POSTCODE_CITY: PatternRule[] = [
  rule('ADDRESS', new RegExp(`(?<=(?:^|[,\\n])[ \\t]{0,3})\\d{5}[ \\t]+${CITY}`, 'gmu')),
  rule('ADDRESS', new RegExp(`(?<![\\p{L}\\d])[A-Z]{1,2}-\\d{5}[ \\t]+${CITY}`, 'gu')),
];

const PACKS: Record<LocaleId, LocalePack> = {
  US: {
    id: 'US',
    label: 'United States',
    description:
      'Social Security and ITIN numbers, US phone numbers, ZIP codes with a state, bank routing numbers (when labelled), US leave and disability terms.',
    examples: ['SSN 219-09-9999', '(312) 555-0147', 'Evanston, IL 60201', 'Routing 021000021'],
    patterns: [
      rule('NATIONAL_ID', /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, { validate: (v) => ssnValid(v) || itinValid(v) }),
      rule(
        'NATIONAL_ID',
        /(?<![\p{L}])(?:SSN|SS#|S\.S\.N\.?|ITIN|[Ss]ocial\s+[Ss]ecurity(?:\s+(?:[Nn]umber|[Nn]o\.?|#))?)\s*(?:[:#]\s*)?(\d{3}[ -]?\d{2}[ -]?\d{4})(?!\d)/gu,
        { group: 1, validate: (v) => ssnValid(v) || itinValid(v) }
      ),
      rule('PHONE', /(?<![\d+][ .-]?)(?<!\w)(?:1[ .-]?)?(?:\([2-9]\d{2}\)\s?|[2-9]\d{2}[ .-])[2-9]\d{2}[ .-]\d{4}(?![ .-]?\d)/g),
      rule(
        'ADDRESS',
        // the city prefix may only start at a word boundary: unanchored, "AAAA…" retried it at every letter (quadratic)
        new RegExp(`(?:(?<![\\p{L}\\d.'’-])\\p{Lu}[\\p{L}.'’-]+(?:\\s\\p{Lu}[\\p{L}.'’-]+){0,2},\\s*)?(?<![\\p{L}])${US_STATES}\\s+\\d{5}(?:-\\d{4})?(?!\\d)`, 'gu')
      ),
      rule('ADDRESS', /(?<![\p{L}])(?:ZIP|[Zz]ip)(?:\s*[Cc]ode)?\s*(?:[:#]\s*)?(\d{5}(?:-\d{4})?)(?!\d)/gu, { group: 1 }),
      rule('BANK_ACCOUNT', /(?<![\p{L}])(?:[Rr]outing|ABA|RTN)(?:\s+(?:[Nn]umber|[Nn]o\.?|#))?\s*(?:[:#]\s*)?(\d{9})(?!\d)/gu, {
        group: 1,
        validate: abaRoutingValid,
      }),
    ],
    healthTerms: ['FMLA leave', 'short-term disability', 'long-term disability', "workers['’]? comp(?:ensation)?"],
  },

  UK: {
    id: 'UK',
    label: 'United Kingdom',
    description:
      'National Insurance and NHS numbers, UK phone numbers, postcodes, sort codes (when labelled), GB VAT numbers, fit notes and statutory sick pay.',
    examples: ['AB 12 34 56 C', 'NHS 943 476 5919', '07700 900123', 'LS6 2HQ', 'Sort code 20-45-77'],
    patterns: [
      rule(
        'NATIONAL_ID',
        /(?<![\p{L}\d])(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D](?![\p{L}\d])/gu
      ),
      rule('NATIONAL_ID', /(?<![\p{L}])NHS(?:\s*(?:[Nn]umber|[Nn]o\.?|#))?\s*(?:[:#]\s*)?(\d{3}[ -]?\d{3}[ -]?\d{4})(?!\d)/gu, {
        group: 1,
        validate: nhsNumberValid,
      }),
      rule('PHONE', /(?<![\d+][ .-]?)(?<![\w(])\(?0[1-37-9]\d{1,4}\)?(?:[ -]?\d){5,8}(?![ .-]?\d)/g, {
        validate: digitsBetween(10, 11),
      }),
      rule(
        'ADDRESS',
        /(?<![\p{L}\d])(?:\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)?,?\s+)?(?:GIR ?0AA|[A-PR-UWYZ][A-HK-Y]?\d[A-Z\d]? ?\d[ABD-HJLNP-UW-Z]{2})(?![\p{L}\d])/gu
      ),
      rule('BANK_ACCOUNT', /(?<![\p{L}])[Ss]ort[ -]?[Cc]ode\s*(?:[:#]\s*)?(\d{2}[- ]?\d{2}[- ]?\d{2})(?!\d)/gu, { group: 1 }),
      rule(
        'ID',
        /(?<![\p{L}])VAT(?:\s*(?:[Nn]o\.?|[Nn]umber|[Rr]eg(?:istration)?(?:\s+[Nn]o\.?)?))?\s*(?:[:#]\s*)?(GB ?\d{3} ?\d{4} ?\d{2}(?: ?\d{3})?)(?!\d)/gu,
        { group: 1 }
      ),
    ],
    healthTerms: ['fit note', 'statutory sick pay', 'occupational health', 'phased return to work'],
  },

  EU: {
    id: 'EU',
    label: 'European Union',
    description:
      'EU VAT numbers, Spanish DNI/NIE, Italian codice fiscale, Dutch BSN (when labelled), national phone formats, postcodes, street names, sick-leave words in German, Spanish, Dutch and Italian.',
    examples: ['NL123456789B01', '12345678Z', 'RSSMRA85T10A562S', '030 12345678', 'Hauptstraße 5'],
    patterns: [
      rule(
        'ID',
        /(?<![\p{L}\d])(?:ATU\d{8}|BE[01]\d{9}|BG\d{9,10}|CY\d{8}[A-Z]|CZ\d{8,10}|DE\d{9}|DK\d{8}|EE\d{9}|EL\d{9}|ES[A-Z0-9]\d{7}[A-Z0-9]|FI\d{8}|FR[A-HJ-NP-Z0-9]{2}\d{9}|HR\d{11}|HU\d{8}|IE\d{7}[A-W][A-I]?|IT\d{11}|LT(?:\d{9}|\d{12})|LU\d{8}|LV\d{11}|MT\d{8}|NL\d{9}B\d{2}|PL\d{10}|PT\d{9}|SE\d{10}01|SI\d{8}|SK\d{10})(?![\p{L}\d])/gu
      ),
      rule(
        'ID',
        /(?<![\p{L}])(?:VAT(?:\s+(?:ID|[Nn]o\.?|[Nn]umber|[Rr]eg\.?))?|TVA(?:\s+intracommunautaire)?|USt-?Id(?:Nr)?\.?|BTW(?:-?nummer)?|P\.?\s?IVA|Partita\s+IVA|IVA|NIF|CIF|NIPC)\s*(?:[:#]\s*)?([A-Z]{2}[ .]?[A-Z0-9+*][A-Z0-9+* .]{1,14}[A-Z0-9])(?![\p{L}\d])/gu,
        { group: 1, validate: euVatValid }
      ),
      rule('NATIONAL_ID', /(?<![\p{L}\d])(?:[XYZ][ -]?\d{7}|\d{8})[ -]?[TRWAGMYFPDXBNJZSQVHLCKE](?![\p{L}\d])/gu, {
        validate: spanishIdValid,
      }),
      rule('NATIONAL_ID', /(?<![\p{L}\d])[A-Z]{6}\d{2}[A-EHLMPRST]\d{2}[A-Z]\d{3}[A-Z](?![\p{L}\d])/gu),
      rule('NATIONAL_ID', /(?<![\p{L}])(?:BSN|[Bb]urgerservicenummer|[Ss]ofinummer)\s*(?:[:#]\s*)?(\d{4}[ .]?\d{2}[ .]?\d{3})(?!\d)/gu, {
        group: 1,
        validate: bsnValid,
      }),
      rule('PHONE', /(?<![\d+][ ./-]?)(?<![\w(])\(?0[1-9]\d{0,3}\)?[ /-]\d{2,8}(?:[ -]\d{2,5}){0,2}(?![ ./-]?\d)/g, {
        validate: digitsBetween(9, 12),
      }),
      rule('PHONE', /(?<![\d+][ .-]?)(?<!\w)[6-9]\d{2}[ .]\d{3}[ .]\d{3}(?![ .-]?\d)/g),
      rule(
        'ADDRESS',
        // starts at a word (not after "-") and the street word is bounded: unbounded, "Ab-Ab-…" was quadratic
        /(?<![\p{L}-])\p{Lu}[\p{L}-]{0,40}(?:straße|strasse|str\.|weg|gasse|platz|allee|allé|damm|gracht|straat|laan|plein|kade|singel|steeg|dijk|baan|boulevard|markt|ring|ufer|chaussee|vägen|gatan|gata|gränd|torget|stråket|backen|vej|gade|stræde|veien|veg|tie|katu|polku)\s+\d{1,4}[a-zA-Z]?(?:\/\d{1,4})?(?![\p{L}\d])/gu
      ),
      // number first: "203 Industrigatan", "62 Tobiasbaan", "4/6 Armin-Mude-Weg"
      rule(
        'ADDRESS',
        /(?<![\p{L}\d/])\d{1,4}(?:\/\d{1,4})?[a-zA-Z]?\s+\p{Lu}[\p{L}-]{0,40}(?:straße|strasse|weg|Weg|gasse|platz|Platz|allee|Allee|damm|gracht|straat|laan|plein|kade|singel|steeg|dijk|baan|boulevard|vägen|gatan|gata|gränd|torget|vej|gade|veien|katu)(?![\p{L}\d])/gu
      ),
      ...POSTCODE_CITY,
      // postcode + town on ONE line: across a newline, "1234 AB\nCity:" is a postcode and the next label
      rule('ADDRESS', /(?<![\p{L}\d])[1-9]\d{3} ?(?!SA|SD|SS)[A-Z]{2}[ \t]+\p{Lu}\p{Ll}+(?![\p{L}])/gu),
      rule('ADDRESS', /(?<![\p{L}\d])(?:[Pp]ostcode|[Pp]ostal [Cc]ode|PLZ|[Cc]ode [Pp]ostal|CP)\s*(?:[:#]\s*)?([1-9]\d{3} ?(?!SA|SD|SS)[A-Z]{2}|\d{5})(?![\p{L}\d])/gu, { group: 1 }),
    ],
    healthTerms: [
      'Krankmeldung', 'krankgeschrieben', 'Arbeitsunfähigkeit(?:sbescheinigung)?', 'baja médica', 'baja por enfermedad',
      'ziekmelding', 'ziekteverlof', 'arbeidsongeschikt(?:heid)?', 'certificato medico', 'malattia',
    ],
  },

  FR: {
    id: 'FR',
    label: 'France',
    description:
      'Social security numbers (NIR, key-checked), French phone numbers, postcodes, SIREN/SIRET, French work-leave and health-insurance terms.',
    examples: ['1 85 05 78 006 084 91', '06 12 34 56 78', '75008 Paris', 'SIRET 732 829 320 00074'],
    patterns: [
      rule(
        'NATIONAL_ID',
        /(?<!\d[ .-]?)(?<![\p{L}])[1-478][ .-]?\d{2}[ .-]?(?:0[1-9]|1[0-2]|[2-9]\d)[ .-]?(?:\d{2}|2[AB])[ .-]?\d{3}[ .-]?\d{3}[ .-]?\d{2}(?![ .-]?\d)/gu,
        { validate: nirValid }
      ),
      rule(
        'NATIONAL_ID',
        /(?<![\p{L}])(?:NIR|INSEE|[Nn]uméro\s+de\s+sécurité\s+sociale|[Nn][°º]\s*(?:de\s+)?(?:sécurité\s+sociale|sécu|SS)|[Ss]écurité\s+sociale|[Ss]écu)\s*(?:[:#]\s*)?([1-478][ .-]?\d{2}[ .-]?\d{2}[ .-]?(?:\d{2}|2[AB])[ .-]?\d{3}[ .-]?\d{3}(?:[ .-]?\d{2})?)(?![ .-]?\d)/gu,
        { group: 1, validate: nirValid }
      ),
      rule('PHONE', /(?<![\d+][ .-]?)(?<!\w)0[1-9](?:[ .-]?\d{2}){4}(?![ .-]?\d)/g),
      ...POSTCODE_CITY,
      rule('ID', /(?<![\p{L}])(?:SIRET|SIREN)\s*(?:[:#]\s*)?(\d{3} ?\d{3} ?\d{3}(?: ?\d{5})?)(?!\d)/gu, { group: 1 }),
    ],
    healthTerms: [
      'arrêt de travail', 'affection longue durée', 'mi-temps thérapeutique', 'accident du travail',
      'maladie professionnelle', 'médecine du travail', 'carte vitale',
    ],
  },

  MA: {
    id: 'MA',
    label: 'Morocco',
    description:
      'CIN, RIB (24 digits), +212 and 05/06/07 phone numbers, MA IBAN, CNSS numbers, Moroccan cities, banks and dirham amounts.',
    examples: ['BE 784512', '011 780 0000123456789012 34', '+212 661 23 45 67', 'MA64 0115 1900 0001 2345 6789 0123'],
    patterns: [
      // CIN: 1-2 upper-case letters + 5-6 digits (BE 784512, AB123456).
      rule('NATIONAL_ID', /\b[A-Z]{1,2}[ -]?\d{5,6}\b/g),
      // CNSS / CNOPS social security numbers.
      rule(
        'NATIONAL_ID',
        /\b(?:CNSS|CNOPS)(?:\s*(?:[Nn][°º]|[Nn]o\.?|number|num\.?|#|:))?\s*([A-Z0-9][A-Za-z0-9/.-]*\d[A-Za-z0-9/-]*)/g,
        { group: 1, validate: (v) => v.length >= 3 }
      ),
      // RIB: 24 digits (bank 3, city 3, account 16, key 2), optional separators.
      rule('BANK_ACCOUNT', /(?<![\d][ .-]?)\b\d(?:[ .-]?\d){23}\b(?![ .-]?\d)/g),
      // Phones: +212 / 00212 / 0 then 5, 6 or 7 and 8 digits.
      rule('PHONE', /(?:(?:\+|\b00)212[ .-]?(?:\(0\)[ .-]?)?|\b0)[5-7](?:[ .-]?\d){8}\b/g),
      // MA IBAN: 28 characters (not in the SWIFT registry, so no checksum is required).
      rule('IBAN', /\bMA\d{2}(?:[ -]?\d{4}){6}\b/g),
      rule('MONEY', new RegExp(`(?<![\\d.,])${NUM}\\s?(?:DHS?|Dhs?)(?![\\p{L}])|(?<![\\p{L}\\d])(?:DHS?|Dhs?)\\s?${NUM}`, 'gu')),
      rule(
        'ADDRESS',
        /(?<![\p{L}])(?:\d{1,4},?\s+)?(?:[Hh]ay|[Dd]erb|[Dd]ouar|[Qq]uartier)\s+[\p{L}\d'’.-]+(?:\s+[\p{L}\d'’-]+){0,5}?(?=\s*[,.;\n)]|\s+(?:in|à|at|on|and|et|near)(?![\p{L}])|$)/gu
      ),
      rule(
        'ADDRESS',
        /\b\d{5}\s+(?:Casablanca|Rabat|Marrakech|Fès|Fes|Tanger|Tangier|Agadir|Meknès|Meknes|Oujda|Kénitra|Kenitra|Tétouan|Tetouan|Salé|Sale|Mohammedia|El Jadida|Nador|Settat|Béni Mellal)(?![\p{L}])/gu
      ),
      rule(
        'ORG',
        /(?<![\p{L}])(?:Attijariwafa(?: Bank)?|BMCE(?: Bank)?|Bank of Africa|Banque Populaire|CIH Bank|Crédit du Maroc|BMCI|Saham|Wafa Assurance|RMA Watanya)(?![\p{L}])/gu
      ),
    ],
  },

  IN: {
    id: 'IN',
    label: 'India',
    description: 'Aadhaar (Verhoeff-checked) and PAN numbers, Indian mobile numbers, PIN codes.',
    examples: ['2345 6789 0124', 'ABCPE1234F', '98765 43210', 'PIN 560001'],
    patterns: [
      // Aadhaar: grouped 4-4-4 anywhere, or contiguous when labelled.
      rule('NATIONAL_ID', /(?<!\d)(?<!\d[ -])[2-9]\d{3}([ -])\d{4}\1\d{4}(?![ -]?\d)/g, { validate: aadhaarValid }),
      rule(
        'NATIONAL_ID',
        /(?<![\p{L}])(?:Aadhaa?r|UIDAI|UID)(?:\s+(?:[Nn]o\.?|[Nn]umber|#))?\s*(?:[:#]\s*)?([2-9]\d{3}[ -]?\d{4}[ -]?\d{4})(?!\d)/gu,
        { group: 1, validate: aadhaarValid }
      ),
      // PAN: 5 letters (4th = holder type), 4 digits, 1 letter.
      rule('NATIONAL_ID', /(?<![\p{L}\d])[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z](?![\p{L}\d])/gu),
      rule('PHONE', /(?<![\d+][ .-]?)(?<!\w)0?[6-9]\d{4}[ -]\d{5}(?![ .-]?\d)/g),
      rule('ADDRESS', /(?<![\p{L}])(?:PIN|[Pp]in\s?[Cc]ode|PIN\s?[Cc]ode|[Pp]incode)\s*[:#-]?\s*([1-9]\d{2} ?\d{3})(?!\d)/gu, {
        group: 1,
      }),
      rule(
        'ADDRESS',
        /(?<![\p{L}])(?:Mumbai|New Delhi|Delhi|Bengaluru|Bangalore|Chennai|Kolkata|Hyderabad|Pune|Ahmedabad|Jaipur|Lucknow|Kochi|Noida|Gurugram|Gurgaon)\s*[-–,]?\s*[1-9]\d{2} ?\d{3}(?!\d)/gu
      ),
    ],
  },
};

for (const pack of Object.values(PACKS)) {
  if (pack.healthTerms?.length) pack.patterns.push(healthRule(pack.healthTerms));
}

/** Every pack with its rules (for tests and tooling). */
export const LOCALE_PACK_DEFINITIONS: Readonly<Record<LocaleId, LocalePack>> = PACKS;

/** Pack ids, labels and descriptions for a settings UI. */
export const LOCALE_PACKS: LocalePackInfo[] = ALL_LOCALES.map((id) => {
  const { label, description, examples } = PACKS[id];
  return { id, label, description, examples };
});

/** What the always-on international core covers, for a settings UI. */
export const INTERNATIONAL_CORE = {
  label: 'International (always on)',
  description:
    'Emails, international phone numbers (+ and 00), IBAN (checksum), payment cards (Luhn), labelled passports, ' +
    'account and case numbers, dates, amounts in any currency, names and health terms in English and French.',
};

/** Default for new team policies: every pack, so nothing country-specific is missed. */
export const DEFAULT_LOCALES: LocaleId[] = [...ALL_LOCALES];

const LOCALE_ALIASES: Readonly<Record<string, LocaleId>> = { GB: 'UK' };

/**
 * Cleans a locale list from storage or user input: known ids only, canonical order.
 * Returns undefined when the value is not a list (callers then use every pack).
 */
export function normalizeLocales(list: unknown): LocaleId[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const wanted = new Set(
    list.map((x) => String(x).trim().toUpperCase()).map((x) => LOCALE_ALIASES[x] ?? x)
  );
  return ALL_LOCALES.filter((id) => wanted.has(id));
}

/** Locales actually used for detection: undefined means every pack (the safest default). */
export function resolveLocales(locales?: readonly string[] | null): LocaleId[] {
  // the policy comes from storage: anything that is not a list, or a non-empty list with no known
  // id ("US" as a string, {}, [1, 2]), is corrupt, and corrupt must mean every pack, never none
  if (!Array.isArray(locales)) return [...ALL_LOCALES];
  const ids = normalizeLocales(locales) ?? [];
  return ids.length || !locales.length ? ids : [...ALL_LOCALES];
}

const cache = new Map<string, PatternRule[]>();

/** International core + the requested packs. */
export function patternsFor(locales?: readonly string[] | null): PatternRule[] {
  const ids = resolveLocales(locales);
  const key = ids.join(',');
  let rules = cache.get(key);
  if (!rules) {
    rules = [...INTL_PATTERNS, ...ids.flatMap((id) => PACKS[id].patterns)];
    cache.set(key, rules);
  }
  return rules;
}

// ---------------------------------------------------------------------------------------------
// Airlock runner: his rule semantics (group, trim, refine, validate) -> Airlock spans
// ---------------------------------------------------------------------------------------------
export interface LocaleOptions {
  /** Packs to run. Undefined = every pack (safest). */
  locales?: readonly string[] | null;
  /** Mask amounts of money too. Off by default: amounts stay readable so the AI can do the maths. */
  amounts?: boolean;
}

const TRAILING = /[\s.,;:'’-]+$/u;

function runRule(text: string, r: PatternRule, out: Span[]): void {
  for (const m of text.matchAll(r.re)) {
    let value = m[0];
    let start = m.index ?? 0;
    if (r.group) {
      const g = m[r.group];
      if (!g) continue;
      start = m.indices?.[r.group]?.[0] ?? start + m[0].indexOf(g);
      value = g;
    }
    const trailing = r.trim ?? TRAILING;
    let kept: string | null = value.replace(trailing, '');
    if (kept && r.refine) kept = r.refine(kept)?.replace(trailing, '') ?? null;
    if (!kept) continue;
    if (r.validate && !r.validate(kept)) continue;
    const type = AIRLOCK_TYPE[r.type] ?? (r.type as AirlockType);
    // checksum-validated identifiers are near-certain; word heuristics (names, orgs, addresses) less so
    const confidence = r.validate || r.refine ? 0.9 : type === 'PERSON' || type === 'ORG' || type === 'ADDRESS' || type === 'HEALTH' ? 0.7 : 0.8;
    out.push({ start, end: start + kept.length, type, value: kept, source: 'rule', confidence });
  }
}

/** International core + locale packs, as Airlock spans. Call on normalized text. */
export function detectLocales(text: string, opts: LocaleOptions = {}): Span[] {
  const out: Span[] = [];
  for (const r of patternsFor(opts.locales)) {
    if (r.type === 'MONEY' && !opts.amounts) continue;
    runRule(text, r, out);
  }
  return out;
}
