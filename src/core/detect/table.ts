// Tables (CSV, TSV, semicolon, markdown) carry their own labels: a header "full_name", "iban",
// "gross_salary" or "absence" says what every cell below it is, even when the cell alone ("Declan
// Ashworth", "EMP-2021-0102") would look harmless. HR and accounting exports are mostly tables.
// Linear: one pass over the characters, no regex backtracking on cell content.
import type { EntityType, Span } from '../../types';
import { isLabel, labelledValue } from './fields';

/** Header / label text -> what its values are. Order matters: "employee_id" is an ID, "due_date" a
 *  date, "account pin" a secret, "company name" an organisation, "file name" nothing. */
const COLUMNS: [RegExp, EntityType | null][] = [
  [/\b(file|product|project|item|program|programme|course|event|brand|model|subject|title|status|type|category|description|note|comment|method|mode|currency|language|unit|quantity|qty|version)\b/, null],
  [/\b(date|dob|birth|birthday|naissance|born|hired|embauche|due|expiry|expiration|issued|geburtsdatum|geboren|nascita|nato il|nata il|nacimiento|nacido|geboortedatum|geboren op|fodelsedatum|fodselsdato|data urodzenia|datum narozeni)\b/, 'DATE'],
  [/\b(e ?mail|courriel|mail|correo|correo electronico|posta elettronica|e post|epost|sahkoposti)\b/, 'EMAIL'],
  [/\b(password|passwd|pwd|pass|passcode|passphrase|pin|otp|cvv|cvc|cvv2|security code|secret|token|api key|apikey|access key|private key|cookie|session|mot de passe|mdp)\b/, 'SECRET'],
  [/\b(phone|tel|telephone|mobile|portable|gsm|fax|whatsapp|cell|telefono|telefon|telefoon|telefone|movil|celular|cellulare|handy|natel|puhelin|tlf|tfn)\b/, 'PHONE'],
  [/\b(ip|ip address|ipv4|ipv6|adresse ip)\b/, 'IP'],
  [/\b(card|carte|credit card|debit card|cc|pan number)\b/, 'CARD'],
  [/\b(national|ssn|social security|nir|insee|securite sociale|cin|cnss|passport|passeport|aadhaar|aadhar|pan|nino|ni number|nin|tax id|taxpayer|nif|dni|nie|bsn|codice fiscale|id card|identity card|carte d identite|cni|driver s? licen[cs]e|driving licen[cs]e|permis de conduire|socialnumber|idcard|driverlicense|personnummer|personnr|fodselsnummer|personal id|personalausweis|ausweis|ausweisnummer|reisepass|steuer id|steuernummer|steueridentifikationsnummer|sozialversicherungsnummer|svnr|documento|documento de identidad|cedula|cpf|carta d identita|numero fiscale|burgerservicenummer|pesel|hetu|cnp|egn|oib|amka|afm|nss|numero de securite sociale)\b/, 'NATIONAL_ID'],
  [/\b(iban|rib|bban|account|compte|sort code|routing|aba|konto|kontonummer|bankkonto|cuenta|numero de cuenta|conto|conto corrente|rekening|rekeningnummer|kontonr|bankgiro|clearing)\b/, 'IBAN'],
  [/\b(absence|leave|conge|sick|maladie|medical condition|diagnos\w*|disability|handicap|condition|treatment|traitement|allerg\w*|medication)\b/, 'HEALTH'],
  [/\b(id|no|nr|number|num|numero|matricule|ref|reference|invoice|facture|order|commande|contract|contrat|policy|dossier|case|ticket|vat|tva|siret|siren|ice|rc|badge|mrn|medical record|record|swift|bic|licen[cs]e|plate|vin|vehicle|registration|immatriculation|device|mac|imei|serial|uuid|guid|udid|coordinates?|latitude|longitude|lat|lng|lon|gps|geo|username|user name|user|login|handle|pseudo|identifier|member|beneficiary number)\b/, 'ID'],
  [/\b(company|vendor|supplier|societe|entreprise|raison sociale|employer|bank|banque|client|customer|org|organisation|organization|insurer|merchant)\b/, 'ORG'],
  [/\b(name|nom|prenom|first|last|surname|given|givenname\d?|lastname\d?|employee|employe|salarie|contact|manager|beneficiary|beneficiaire|holder|titulaire|patient|candidate|candidat|person|signatory|signed by|lessee|lessor|tenant|landlord|applicant|insured|policyholder|recipient|sender|attn|attention|guarantor|spouse|parent|guardian|physician|doctor|dr|nome|nombre|nombres|naam|namn|navn|nimi|vorname|nachname|familienname|cognome|apellido|apellidos|achternaam|voornaam|fornamn|efternamn|fornavn|etternavn|titolare|intestatario|kontoinhaber|inhaber|empfanger|absender|mittente|destinatario|remitente|ontvanger|afzender|mottagare|avsandare|begunstigter|begunstigde|paciente|paziente|arzt|medico|huurder|verhuurder|mieter|vermieter|inquilino|arrendatario|locatario|arrendador|soggetto|interessato|firmante|unterzeichner|ondertekenaar)\b/, 'PERSON'],
  [/\b(salary|salaire|wage|gross|brut|net|amount|montant|total|price|prix|paid|balance|solde|bonus|prime|cost|cout|pay|rate|ttc|ht)\b/, 'MONEY'],
  [/\b(address|adresse|street|rue|billing|shipping|home|domicile|city|ville|zip|postal|postcode|code postal|building|secaddress|indirizzo|direccion|domicilio|adres|anschrift|wohnort|wohnadresse|endereco|morada|strasse|straße|straat|gatuadress|residenza|adresa|postadresse|postadress|postnummer|plz|codigo postal)\b/, 'ADDRESS'],
];

/** "firstName", "first_name", "First Name:" -> "first name" */
export const normLabel = (h: string) =>
  h.replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[_\-./'’#()]+/g, ' ').replace(/\s+/g, ' ').trim();

export function columnType(header: string): EntityType | null {
  const h = normLabel(header);
  if (!h || h.length > 40) return null;
  for (const [re, t] of COLUMNS) if (re.test(h)) return t;
  return null;
}

interface Cell {
  start: number;
  end: number;
}

/** Split one line into cells, honouring "quoted, cells". Offsets are absolute. */
function cells(text: string, from: number, to: number, sep: string): Cell[] {
  const out: Cell[] = [];
  let i = from;
  while (i <= to) {
    if (text[i] === '"') {
      const s = i + 1;
      let j = s;
      while (j < to && !(text[j] === '"' && text[j + 1] !== '"')) j += text[j] === '"' ? 2 : 1;
      out.push({ start: s, end: Math.min(j, to) });
      i = j + 1;
      while (i < to && text[i] !== sep) i++;
      i++;
      continue;
    }
    let j = i;
    while (j < to && text[j] !== sep) j++;
    out.push({ start: i, end: j });
    i = j + 1;
  }
  return out;
}

// A header is a row of short labels (no sentence: "Name, address and phone are required." is prose),
// with enough of them known: two, or one in a two-column table.
const looksLikeHeader = (labels: string[]) =>
  labels.length >= 2 &&
  labels.every((l) => l.length <= 40 && l.split(/\s+/).length <= 4 && !/@|\d{3,}|[.!?]$/.test(l)) &&
  labels.filter((l) => columnType(l)).length >= Math.min(2, labels.length);

export function detectTables(text: string, opts: { amounts?: boolean } = {}): Span[] {
  const out: Span[] = [];
  // line offsets
  const lines: [number, number][] = [];
  for (let s = 0, i = 0; i <= text.length; i++) if (i === text.length || text[i] === '\n') (lines.push([s, i > s && text[i - 1] === '\r' ? i - 1 : i]), (s = i + 1));

  let li = 0;
  while (li < lines.length) {
    const [hs, he] = lines[li];
    const line = text.slice(hs, he);
    // JSON, code and "key: value" lines are not table rows (the fields detector reads those)
    const codeLike = /["'][^"']*["']\s*:|^\s*[{}[\]]|[{};]\s*$|=/.test(line);
    let sep = codeLike ? null : (['\t', ';', '|', ','].find((d) => line.split(d).length - 1 >= 1 && (d !== '|' || line.trim().startsWith('|'))) ?? null);
    // a comma header needs 3+ columns: "Name, address" is more often prose than a CSV
    if (sep === ',' && line.split(',').length < 3) sep = null;
    if (!sep) {
      li++;
      continue;
    }
    const headCells = cells(text, hs, he, sep).filter((c) => !(sep === '|' && text.slice(c.start, c.end).trim() === '' && (c.start === hs || c.end === he)));
    const labels = headCells.map((c) => text.slice(c.start, c.end).trim());
    // "| Phone Number | 907-835-3771 |": a key/value table, one labelled field per row
    if ((sep === '|' || sep === '\t') && labels.length === 2 && isLabel(labels[0]) && labels[1] && !isLabel(labels[1])) {
      const found = labelledValue(text, headCells[1].start, headCells[1].end, labels[0], opts);
      if (found) out.push({ ...found, confidence: 0.85 });
      li++;
      continue;
    }
    if (!looksLikeHeader(labels)) {
      li++;
      continue;
    }
    const types = labels.map(columnType);
    let ri = li + 1;
    for (; ri < lines.length; ri++) {
      const [rs, re] = lines[ri];
      const row = text.slice(rs, re);
      if (!row.trim()) break;
      if (sep === '|' && /^\s*\|?\s*:?-{2,}/.test(row)) continue; // markdown separator
      if (!row.includes(sep)) break;
      let rc = cells(text, rs, re, sep);
      if (sep === '|') rc = rc.filter((c, k) => !((k === 0 || k === rc.length - 1) && !text.slice(c.start, c.end).trim()));
      // a CSV row has the header's shape; a line that does not is where the table ends
      else if (rc.length !== headCells.length) break;
      // another header row ("| Last Name | Email |" of the next table) is labels, not data
      if (looksLikeHeader(rc.map((c) => text.slice(c.start, c.end).trim()))) break;
      rc.forEach((c, k) => {
        if (!types[k]) return;
        const found = labelledValue(text, c.start, c.end, labels[k], opts);
        if (found) out.push({ ...found, confidence: 0.85 });
      });
    }
    li = ri;
  }
  return out;
}
