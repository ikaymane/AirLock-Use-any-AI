// Name detection without any model: cue words + a small local list of first names
// (Moroccan, French, English, and Arabic script). This keeps names covered on
// devices where Gemini Nano is not available.
import type { Span } from '../../types';

export type Culture = 'MA' | 'FR' | 'EN' | 'AR';
export type Gender = 'f' | 'm';

export const FIRST_NAMES: Record<Culture, Record<Gender, string[]>> = {
  MA: {
    m: ['Mohamed', 'Mohammed', 'Youssef', 'Ahmed', 'Omar', 'Hamza', 'Mehdi', 'Karim', 'Rachid', 'Amine', 'Hicham', 'Said', 'Anas', 'Ayoub', 'Ilyas', 'Nassim', 'Othmane', 'Reda', 'Adil', 'Khalid', 'Yassine', 'Zakaria', 'Badr', 'Soufiane', 'Tarik', 'Brahim', 'Driss', 'Atiq', 'Mustapha', 'Abdellah'],
    f: ['Fatima', 'Fatima-Zahra', 'Khadija', 'Amina', 'Salma', 'Meryem', 'Imane', 'Hajar', 'Nadia', 'Zineb', 'Sara', 'Hiba', 'Kawtar', 'Loubna', 'Houda', 'Rim', 'Asmae', 'Ghita', 'Yasmine', 'Najat', 'Samira', 'Latifa', 'Malika', 'Siham', 'Chaimae'],
  },
  FR: {
    m: ['Jean', 'Pierre', 'Louis', 'Lucas', 'Hugo', 'Thomas', 'Nicolas', 'Julien', 'Antoine', 'Mathieu', 'Olivier', 'François', 'Philippe', 'Laurent', 'Benoît'],
    f: ['Marie', 'Camille', 'Léa', 'Chloé', 'Manon', 'Julie', 'Claire', 'Sophie', 'Isabelle', 'Nathalie', 'Céline', 'Élodie', 'Inès', 'Aurélie', 'Margaux'],
  },
  EN: {
    m: ['James', 'John', 'Robert', 'Michael', 'David', 'William', 'Daniel', 'Matthew', 'Andrew', 'Ryan', 'Kevin', 'Brian', 'George', 'Edward', 'Peter'],
    f: ['Mary', 'Jennifer', 'Linda', 'Sarah', 'Emily', 'Jessica', 'Emma', 'Olivia', 'Laura', 'Rachel', 'Anna', 'Hannah', 'Grace', 'Alice', 'Kate'],
  },
  AR: {
    m: ['محمد', 'يوسف', 'أحمد', 'عمر', 'حمزة', 'كريم', 'رشيد', 'أمين', 'خالد', 'ياسين'],
    f: ['فاطمة', 'خديجة', 'أمينة', 'سلمى', 'مريم', 'إيمان', 'هاجر', 'نادية', 'زينب', 'سارة'],
  },
};

export const LAST_NAMES: Record<Culture, string[]> = {
  MA: ['Alami', 'Bennani', 'El Idrissi', 'Tazi', 'Berrada', 'Chraibi', 'Benjelloun', 'Fassi', 'Lahlou', 'Amrani', 'Ouazzani', 'Sefrioui', 'Kettani', 'Naciri', 'Ziani', 'Bouzid', 'Hajji', 'Mansouri', 'Rifi', 'Tahiri'],
  FR: ['Martin', 'Bernard', 'Dubois', 'Durand', 'Lefebvre', 'Moreau', 'Laurent', 'Simon', 'Michel', 'Garcia', 'Roux', 'Fournier', 'Girard', 'Bonnet', 'Lambert'],
  EN: ['Smith', 'Johnson', 'Brown', 'Taylor', 'Wilson', 'Davies', 'Evans', 'Thomas', 'Roberts', 'Walker', 'Wright', 'Hughes', 'Green', 'Hall', 'Clarke'],
  AR: ['العلمي', 'بناني', 'الإدريسي', 'التازي', 'برادة', 'الشرايبي', 'الفاسي', 'العمراني', 'الزياني', 'المنصوري'],
};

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
const CAP = "[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ'’-]+";
const NAME_SEQ = `${CAP}(?:[ ](?:El |Ben |Ait |de |du |van |von )?${CAP}){0,2}`;
const CUE_RE = new RegExp(`(?:^|[\\s(,;:])(${CUES.join('|')})\\.?[ \\t\\n]+(${NAME_SEQ})`, 'g');

const STOP = new Set(['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof', 'Mme', 'Mlle', 'M', 'Monsieur', 'Madame', 'Mademoiselle', 'Me', 'Maître', 'Sidi', 'Lalla', 'Si', 'Dear', 'Hi', 'Hello', 'Bonjour', 'Cher', 'Chère', 'Call', 'Email', 'Write', 'Ask', 'Tell', 'Contact', 'Remind', 'The', 'This', 'That', 'Team', 'All', 'Everyone', 'There', 'Monday', 'Tuesday', 'Lundi', 'Please', 'Merci', 'Thanks', 'Regards', 'Sir', 'Madam', 'Client', 'Patient']);

export function detectNames(text: string): Span[] {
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
  return out;
}

export function isFemaleCue(cue: string) {
  return FEMALE_CUES.test(cue.trim());
}

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
