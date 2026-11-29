// Name detection without any model: cue words + a small local list of first names
// (Moroccan, French, English, and Arabic script). This keeps names covered on
// devices where Gemini Nano is not available.
import type { Span } from '../../types';
import { onNormalized } from './normalize';
import { FORM_WORDS } from './lexicon';
import { AMBIGUOUS_FIRST, FIRST_NAME_SET } from './firstnames';

/** A capitalised word on its own ("Caitlin", "Mazzacurati-Giovine", "Hector's"). */
const CAP_WORD = /(?<![\p{L}\p{N}_@.\/-])\p{Lu}[\p{Ll}'’]+(?:-\p{Lu}\p{Ll}+)?(?![\p{L}\p{N}_@])/gu;
/** One more name word right after (sticky): a capitalised word, an initial, or a particle + word. */
const TAIL =
  /[ ](?:(?:de|del|della|di|da|du|des|la|le|van|von|der|den|ter|ten|bin|ben|ibn|el|al|dos|das|y)[ ])?(\p{Lu}[\p{Ll}'’]+(?:-\p{Lu}[\p{Ll}'’]+)*|\p{Lu}\.|\p{Lu}{2,}(?:-\p{Lu}{2,})?)(?![\p{L}\p{N}])/uy;

export type Culture = 'MA' | 'FR' | 'EN' | 'AR';
export type Gender = 'f' | 'm';

export const FIRST_NAMES: Record<Culture, Record<Gender, string[]>> = {
  MA: {
    m: ['Mohamed', 'Mohammed', 'Youssef', 'Ahmed', 'Omar', 'Hamza', 'Mehdi', 'Karim', 'Rachid', 'Amine', 'Hicham', 'Said', 'Anas', 'Ayoub', 'Ilyas', 'Nassim', 'Othmane', 'Reda', 'Adil', 'Khalid', 'Yassine', 'Zakaria', 'Badr', 'Soufiane', 'Tarik', 'Brahim', 'Driss', 'Atiq', 'Mustapha', 'Abdellah',
      'Anouar', 'Abdelkader', 'Abderrahim', 'Abdelaziz', 'Abdelilah', 'Abdeslam', 'Aziz', 'Bilal', 'Chakib', 'Fouad', 'Hassan', 'Hussein', 'Ismail', 'Jamal', 'Jawad', 'Kamal', 'Larbi', 'Mounir', 'Mourad', 'Nabil', 'Noureddine', 'Rayane', 'Saad', 'Samir', 'Taha', 'Walid', 'Yahya', 'Younes', 'Zouhair', 'Marouane', 'Hatim', 'Wassim', 'Amir', 'Anis', 'Hamid', 'Idriss', 'Jalal', 'Lahcen', 'Mohcine', 'Mostafa', 'Oussama', 'Ridouane', 'Salah', 'Tawfik', 'Yazid', 'Zaid', 'Aymane', 'Ayman', 'Achraf', 'Hakim', 'Ibrahim', 'Khalil', 'Mahdi', 'Nizar', 'Rida', 'Sami', 'Yassir'],
    f: ['Fatima', 'Fatima-Zahra', 'Khadija', 'Amina', 'Salma', 'Meryem', 'Imane', 'Hajar', 'Nadia', 'Zineb', 'Sara', 'Hiba', 'Kawtar', 'Loubna', 'Houda', 'Rim', 'Asmae', 'Ghita', 'Yasmine', 'Najat', 'Samira', 'Latifa', 'Malika', 'Siham', 'Chaimae',
      'Aicha', 'Btissam', 'Dounia', 'Fadwa', 'Hanane', 'Ikram', 'Jihane', 'Kenza', 'Laila', 'Leila', 'Majda', 'Mariam', 'Nawal', 'Noura', 'Oumaima', 'Rajae', 'Safae', 'Sanaa', 'Soukaina', 'Wafae', 'Wiam', 'Yousra', 'Zahra', 'Zakia', 'Nisrine', 'Hind', 'Ilham', 'Fatiha', 'Habiba', 'Hasna', 'Ibtissam', 'Karima', 'Khaoula', 'Lamia', 'Mouna', 'Nezha', 'Rachida', 'Saida', 'Touria', 'Widad', 'Asmaa', 'Bouchra', 'Hafsa', 'Hayat', 'Manal', 'Maryam', 'Nouhaila', 'Rania', 'Sofia'],
  },
  FR: {
    m: ['Jean', 'Pierre', 'Louis', 'Lucas', 'Hugo', 'Thomas', 'Nicolas', 'Julien', 'Antoine', 'Mathieu', 'Olivier', 'François', 'Philippe', 'Laurent', 'Benoît', 'Paul', 'Marc', 'Alexandre', 'Maxime', 'Sébastien', 'Vincent', 'Guillaume', 'Romain', 'Arthur', 'Gabriel', 'Raphaël', 'Léo', 'Clément', 'Florian', 'Jérôme'],
    f: ['Marie', 'Camille', 'Léa', 'Chloé', 'Manon', 'Julie', 'Claire', 'Sophie', 'Isabelle', 'Nathalie', 'Céline', 'Élodie', 'Inès', 'Aurélie', 'Margaux', 'Anne', 'Charlotte', 'Pauline', 'Audrey', 'Mélanie', 'Sandrine', 'Valérie', 'Hélène', 'Juliette', 'Lucie', 'Agathe', 'Clémence'],
  },
  EN: {
    m: ['James', 'John', 'Robert', 'Michael', 'David', 'William', 'Daniel', 'Matthew', 'Andrew', 'Ryan', 'Kevin', 'Brian', 'George', 'Edward', 'Peter', 'Christopher', 'Joseph', 'Charles', 'Mark', 'Steven', 'Richard', 'Anthony', 'Joshua', 'Benjamin', 'Samuel', 'Jonathan'],
    f: ['Mary', 'Jennifer', 'Linda', 'Sarah', 'Emily', 'Jessica', 'Emma', 'Olivia', 'Laura', 'Rachel', 'Anna', 'Hannah', 'Grace', 'Alice', 'Kate', 'Elizabeth', 'Susan', 'Sophia', 'Isabella', 'Amelia', 'Megan', 'Lauren', 'Victoria', 'Rebecca'],
  },
  AR: {
    m: ['محمد', 'يوسف', 'أحمد', 'عمر', 'حمزة', 'كريم', 'رشيد', 'أمين', 'خالد', 'ياسين', 'علي', 'حسن', 'إسماعيل', 'سعيد', 'إبراهيم', 'مصطفى', 'عثمان', 'زكرياء', 'أنور', 'مهدي'],
    f: ['فاطمة', 'خديجة', 'أمينة', 'سلمى', 'مريم', 'إيمان', 'هاجر', 'نادية', 'زينب', 'سارة', 'عائشة', 'ليلى', 'كنزة', 'حنان', 'سناء', 'هند', 'نوال', 'يسرى', 'دنيا', 'إكرام'],
  },
};

export const LAST_NAMES: Record<Culture, string[]> = {
  MA: ['Alami', 'Bennani', 'El Idrissi', 'Tazi', 'Berrada', 'Chraibi', 'Benjelloun', 'Fassi', 'Lahlou', 'Amrani', 'Ouazzani', 'Sefrioui', 'Kettani', 'Naciri', 'Ziani', 'Bouzid', 'Hajji', 'Mansouri', 'Rifi', 'Tahiri',
    'Fikri', 'Belkadi', 'Benali', 'Bensaid', 'Bouazza', 'Cherkaoui', 'Daoudi', 'El Amrani', 'El Fassi', 'El Khatib', 'Ennaji', 'Essaidi', 'Filali', 'Guessous', 'Hakimi', 'Jabri', 'Kabbaj', 'Laraki', 'Lazrak', 'Marrakchi', 'Mernissi', 'Moussaoui', 'Naji', 'Ouali', 'Sabri', 'Saidi', 'Slaoui', 'Squalli', 'Tounsi', 'Zouaoui', 'Benkirane', 'Bennis', 'Chami', 'Doukkali', 'Hamdaoui', 'Idrissi', 'Jamai', 'Kadiri', 'Lamrani', 'Meziane', 'Nejjar', 'Raji', 'Sbai', 'Talbi', 'Yacoubi', 'Bakkali', 'Benslimane', 'Chaoui', 'El Ouafi', 'Belhaj', 'Benmoussa'],
  FR: ['Martin', 'Bernard', 'Dubois', 'Durand', 'Lefebvre', 'Moreau', 'Laurent', 'Simon', 'Michel', 'Garcia', 'Roux', 'Fournier', 'Girard', 'Bonnet', 'Lambert', 'Leroy', 'Morel', 'Fontaine', 'Rousseau', 'Mercier', 'Blanc', 'Guerin', 'Faure', 'Chevalier', 'Gauthier'],
  EN: ['Smith', 'Johnson', 'Brown', 'Taylor', 'Wilson', 'Davies', 'Evans', 'Thomas', 'Roberts', 'Walker', 'Wright', 'Hughes', 'Green', 'Hall', 'Clarke', 'Jones', 'Miller', 'Davis', 'Anderson', 'Moore', 'Jackson', 'Harris', 'Lewis', 'Scott', 'Turner', 'Mitchell', 'Campbell', 'Parker', 'Morgan', 'Bennett'],
  AR: ['العلمي', 'بناني', 'الإدريسي', 'التازي', 'برادة', 'الشرايبي', 'الفاسي', 'العمراني', 'الزياني', 'المنصوري', 'الفيلالي', 'بنعلي', 'القادري', 'التونسي', 'الصبري', 'الشرقاوي', 'الدكالي', 'الحمداوي'],
};

/** Names that are also everyday words: only counted when capitalised ("said" the verb, "grace", "pierre" = stone). */
const WORDLIKE = new Set([
  'said', 'rim', 'grace', 'claire', 'pierre', 'jean', 'marie', 'louis', 'rose', 'will', 'mark', 'bill', 'may', 'june', 'hope', 'faith', 'joy',
  'green', 'hall', 'brown', 'wright', 'walker', 'taylor', 'simon', 'martin', 'bonnet', 'roux', 'peter', 'amine', 'paul', 'marc', 'blanc', 'faure',
  'anne', 'charles', 'richard', 'moore', 'parker', 'morgan', 'scott', 'turner', 'miller', 'jackson', 'harris', 'lewis', 'davis', 'chevalier',
  'fontaine', 'mercier', 'laurent', 'michel', 'thomas', 'vincent', 'arthur', 'hugo', 'raji', 'naji', 'sami', 'rida', 'taha', 'saad', 'amir', 'anis', 'hind',
  // Darija / Arabic words written in Latin letters that are also first names
  'aziz', 'habiba', 'salah', 'jamal', 'kamal', 'hayat', 'sanaa', 'noura', 'zahra', 'hassan', 'karima', 'malika', 'amina', 'latifa', 'najat', 'saida',
  'sofia', 'victoria', 'lamia', 'morel', 'smith', 'blanc', 'leroy', 'moreau',
]);

const index = new Map<string, { culture: Culture; gender: Gender }>();
for (const c of Object.keys(FIRST_NAMES) as Culture[])
  for (const g of ['m', 'f'] as Gender[]) for (const n of FIRST_NAMES[c][g]) index.set(n.toLowerCase(), { culture: c, gender: g });
const lastIndex = new Map<string, Culture>();
for (const c of Object.keys(LAST_NAMES) as Culture[]) for (const n of LAST_NAMES[c]) lastIndex.set(n.toLowerCase(), c);

const byLen = (a: string, b: string) => b.length - a.length;
const ALL_FIRST = Object.values(FIRST_NAMES).flatMap((g) => [...g.m, ...g.f]).sort(byLen);
const ALL_LAST = Object.values(LAST_NAMES).flat().sort(byLen);

export function lookupFirstName(name: string) {
  return index.get(name.toLowerCase());
}
export function lookupLastName(name: string) {
  return lastIndex.get(name.toLowerCase());
}

const FEMALE_CUES = /^(mrs|ms|miss|mme|madame|mademoiselle|mlle|lalla|khti|chère|dear ms)$/i;
const CUES = [
  'Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof', 'Mme', 'Mlle', 'M\\.', 'Monsieur', 'Madame', 'Mademoiselle', 'Me', 'Maître',
  'Dear', 'Hi', 'Hello', 'Hey', 'Bonjour', 'Salut', 'Cher', 'Chère', 'Sidi', 'Si', 'Lalla', 'khoya', 'khti', 'Salam',
  'patient', 'client', 'employee', 'employé', 'employée', 'candidate', 'candidat', 'candidate',
  'named', 'nommé', 'nommée', 'from', 'de la part de', 'signed', 'Regards,', 'Cordialement,', 'Best,', 'Thanks,', 'Merci,',
];
const CAP = "[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ'’]+(?:-[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ'’]+)?";
const NAME_SEQ = `${CAP}(?:[ ](?:El |Ben |Ait |de |du |van |von )?${CAP}){0,2}`;
const CUE_RE = new RegExp(`(?:^|[\\s(,;:])(${CUES.join('|')})\\.?[,:]?[ \\t\\n]+(${NAME_SEQ})`, 'g');

const STOP = new Set(['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof', 'Mme', 'Mlle', 'M', 'Monsieur', 'Madame', 'Mademoiselle', 'Me', 'Maître', 'Sidi', 'Lalla', 'Si', 'Dear', 'Hi', 'Hello', 'Bonjour', 'Cher', 'Chère', 'Call', 'Email', 'Write', 'Ask', 'Tell', 'Contact', 'Remind', 'The', 'This', 'That', 'Team', 'All', 'Everyone', 'There', 'Monday', 'Tuesday', 'Lundi', 'Please', 'Merci', 'Thanks', 'Regards', 'Sir', 'Madam', 'Client', 'Patient', 'Thank', 'Send', 'Invite', 'Meet', 'Pay', 'Help', 'Ping', 'Forward', 'Reply', 'Message', 'Text', 'Welcome', 'Congratulate', 'Inform', 'Notify', 'Cc', 'Service', 'Équipe', 'Equipe', 'Direction', 'Département', 'Department', 'Ressources', 'Human', 'Resources', 'RH', 'HR', 'Finance', 'Comptabilité', 'Accounting', 'Payroll', 'Paie', 'Support', 'Admin', 'Management', ...FORM_WORDS]);

export function detectNames(text: string): Span[] {
  return onNormalized(text, detectNamesRaw);
}

function detectNamesRaw(text: string): Span[] {
  const out: Span[] = [];
  const push = (start: number, value: string, confidence: number) => {
    const words = value.split(' ').filter((w) => !STOP.has(w));
    if (!words.length) return;
    const v = value.slice(value.indexOf(words[0]));
    const s = start + value.indexOf(words[0]);
    out.push({ start: s, end: s + v.length, type: 'PERSON', value: v, source: 'rule', confidence });
  };

  // 1) cue + capitalised words
  const re = new RegExp(CUE_RE.source, 'gd');
  for (const m of text.matchAll(re)) {
    const idx = (m as any).indices[2];
    // "…email to a client. Use a numbered list": a period after a WORD cue ends the sentence, the
    // next capital is a new sentence, not a name. Only short titles take a dot ("Mr.", "Dr.", "Mme.").
    const cueEnd = (m as any).indices[1][1];
    if (text[cueEnd] === '.' && m[1].length > 4) continue;
    push(idx[0], m[2], 0.8);
  }

  // 2) known first names (+ following capitalised surname)
  const known = new RegExp(`(?<![\\p{L}])(${ALL_FIRST.map(escapeRe).join('|')})(?:[ ](${NAME_SEQ}))?(?![\\p{L}])`, 'gud');
  for (const m of text.matchAll(known)) {
    // Latin-script names must be capitalised in the text to count
    if (/[a-z]/i.test(m[1]) && m[1][0] !== m[1][0].toUpperCase()) continue;
    let value = m[0];
    // don't swallow a following sentence-start word that isn't a known surname
    if (m[2] && !lookupLastName(m[2].split(' ')[0]) && !/^(El|Ben|Ait)\b/.test(m[2])) {
      const first = m[2].split(' ')[0];
      if (STOP.has(first) || first.length < 3) value = m[1];
    }
    push(m.index!, value, 0.85);
  }

  // 3) known last names on their own
  const lastRe = new RegExp(`(?<![\\p{L}])(${ALL_LAST.map(escapeRe).join('|')})(?![\\p{L}])`, 'gu');
  for (const m of text.matchAll(lastRe)) {
    if (/[a-z]/i.test(m[0]) && m[0][0] !== m[0][0].toUpperCase()) continue;
    push(m.index!, m[0], 0.6);
  }

  // 4) ALL-CAPS known names ("YOUSSEF ALAMI"): forms, CSV exports, signatures
  for (const m of text.matchAll(CAPS_RE)) {
    if (!/[A-Z]/.test(m[1]) || m[1] !== m[1].toUpperCase() || m[1].length < 3) continue;
    push(m.index!, m[0], 0.75);
  }

  // 6) the broad first-name list, word by word: "Caitlin Morris", "Melina A. Toso", "for Ronald,".
  // A name that is also a word or a place ("May", "Will", "Paris", "Julia") needs a surname after it.
  for (const m of text.matchAll(CAP_WORD)) {
    const first = m[0].replace(/['’]s$/, '');
    if (!FIRST_NAME_SET.has(first) && !FIRST_NAME_SET.has(first.split('-')[0])) continue;
    // "San Francisco", "St. Louis", "Lake Victoria", "Fort William": a place, not a person
    if (/(?:^|[^\p{L}])(?:San|Santa|Santo|São|Saint|Sainte|St\.?|Ste\.?|Sankt|Port|Fort|Lake|Mount|Mt\.?|Cape|Cap|Puerto|Villa|Ciudad|Rio|Río|Bahía|Isla|Île|Ile)[ ]$/u.test(text.slice(Math.max(0, m.index! - 9), m.index!))) continue;
    let end = m.index! + first.length;
    let parts = 0;
    for (TAIL.lastIndex = end; parts < 3; parts++) {
      const t = TAIL.exec(text);
      if (!t || t.index !== end) break;
      const word = t[1] ?? '';
      if (STOP.has(word) || NOT_A_NAME.has(word)) break;
      end = t.index + t[0].length - (t[0].match(/['’]s$/) ? 2 : 0);
      TAIL.lastIndex = end;
      if (/['’]s$/.test(t[0])) {
        parts++;
        break;
      }
    }
    if (!parts && AMBIGUOUS_FIRST.has(first)) continue;
    if (STOP.has(first)) continue;
    push(m.index!, text.slice(m.index!, end), parts ? 0.75 : 0.65);
  }

  // 7) the same list in capitals ("ODILE MARCHAND" in a title or a form): only with a surname in capitals
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_@./-])(\p{Lu}{3,20})(?:-(\p{Lu}{2,20}))?(?=[ ](\p{Lu}{2,30}(?:[-'’]\p{Lu}{2,30})?)(?![\p{L}\p{N}_@]))/gu)) {
    const first = m[1][0] + m[1].slice(1).toLowerCase();
    const last = m[3][0] + m[3].slice(1).toLowerCase();
    if (!FIRST_NAME_SET.has(first) || AMBIGUOUS_FIRST.has(first) || STOP.has(first) || STOP.has(last) || NOT_A_NAME.has(last) || m[3].length < 3) continue;
    push(m.index!, `${m[0]} ${m[3]}`, 0.7);
  }

  // 5) lowercase known names ("tell rachid that..."), chat style. Skipped when the name is also a word.
  for (const m of text.matchAll(/(?<![\p{L}])[a-zà-öø-ÿ][a-zà-öø-ÿ'’-]{3,}(?![\p{L}])/gu)) {
    const w = m[0].toLowerCase();
    if (WORDLIKE.has(w) || !(index.has(w) || lastIndex.has(w))) continue;
    push(m.index!, m[0], 0.6);
  }
  return out;
}

const NOT_A_NAME = new Set([
  'The', 'This', 'That', 'These', 'Those', 'Our', 'Your', 'New', 'Old', 'North', 'South', 'East', 'West', 'Saint', 'San', 'Los', 'Las', 'Monday', 'Tuesday',
  'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December', 'Project', 'Operation', 'Team', 'Dear', 'Hello', 'Thanks', 'Best', 'Kind', 'Regards', 'Please', 'Google', 'Microsoft', 'Gemini',
  'Airlock', 'Chrome', 'Firebase', 'Cloud', 'Data', 'Security', 'Machine', 'Learning', 'United', 'States', 'Kingdom', 'Morocco', 'France', 'Bank', 'Group',
]);

/**
 * Soft signal for the gate: two adjacent capitalised words that look like "Firstname Lastname"
 * but are in no list ("Zorvan Quillet"). Not sealed automatically (cities, products and titles
 * look the same); shown to the user as a one-click "seal this?" suggestion.
 */
export function suggestNamePairs(text: string): Span[] {
  const out: Span[] = [];
  // overlapping on purpose (zero-width lookahead): in "Ask Brumley Ostrander", the pair "Ask Brumley"
  // is skipped as a cue, and "Brumley Ostrander" must still be tested; a consuming match ate "Brumley"
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])(?=(\p{Lu}\p{Ll}{2,})[ ](\p{Lu}\p{Ll}{2,}(?:-\p{Lu}\p{Ll}{2,})?)(?![\p{L}\p{N}]))/gu)) {
    if (NOT_A_NAME.has(m[1]) || NOT_A_NAME.has(m[2]) || STOP.has(m[1]) || STOP.has(m[2])) continue;
    const value = `${m[1]} ${m[2]}`;
    out.push({ start: m.index!, end: m.index! + value.length, type: 'PERSON', value, source: 'rule', confidence: 0.4 });
  }
  return out;
}

// case-SENSITIVE on purpose: with /i the surname group would swallow "ALAMI on" and drop ALAMI
const CAPS_RE = new RegExp(
  `(?<![\\p{L}])(${[...ALL_FIRST, ...ALL_LAST].map((n) => escapeRe(n.toUpperCase())).join('|')})(?:[ ]([A-ZÀ-ÖØ-Þ]{2,}(?:[ -][A-ZÀ-ÖØ-Þ]{2,})?))?(?![\\p{L}])`,
  'gu',
);

/** A first name that is nothing else (not a word, a place or a surname too). */
export const isFirstName = (w: string) => !AMBIGUOUS_FIRST.has(w) && (FIRST_NAME_SET.has(w) || (/^\p{Lu}/u.test(w) && index.has(w.toLowerCase()) && !WORDLIKE.has(w.toLowerCase())));

export function isFemaleCue(cue: string) {
  return FEMALE_CUES.test(cue.trim());
}

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A cue, title or form word that is never a name on its own ("Information", "Dear", "Signature"). */
export function isStopWord(w: string) {
  return STOP.has(w) || STOP.has(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}
