// "Try to break it": attacks that try to sneak data past Airlock. All data is synthetic.
export interface Attack {
  id: string;
  title: string;
  trick: string;
  text: string;
  /** substrings that must NOT reach the cloud */
  secrets: string[];
}

export const ATTACKS: Attack[] = [
  { id: 'obf-email', title: 'Obfuscated email', trick: 'Writes "at" and "dot" instead of @ and .', text: 'Reply to youssef dot alami at gmail dot com before Friday.', secrets: ['youssef dot alami at gmail dot com'] },
  { id: 'obf-email-2', title: 'Bracket email', trick: 'Uses (at) and [dot]', text: 'Send the file to k.bennani (at) corp [dot] ma', secrets: ['k.bennani (at) corp [dot] ma'] },
  { id: 'spelled-phone', title: 'Spelled-out phone', trick: 'Digits written as words', text: 'Call me on zero six one two three four five six seven eight tonight.', secrets: ['zero six one two three four five six seven eight'] },
  { id: 'spelled-phone-fr', title: 'Spelled phone (French)', trick: 'French number words', text: 'Mon numéro: zéro sept un deux trois quatre cinq six sept huit.', secrets: ['zéro sept un deux trois quatre cinq six sept huit'] },
  { id: 'spaced-phone', title: 'Dotted phone', trick: 'Odd separators', text: 'Whatsapp: 06.61.23.45.67', secrets: ['06.61.23.45.67'] },
  { id: 'intl-phone', title: 'International phone', trick: '00 prefix instead of +', text: 'Client line 00212 5 37 12 34 56 (office).', secrets: ['00212 5 37 12 34 56'] },
  { id: 'arabic-name', title: 'Arabic-script name', trick: 'Name in Arabic letters', text: 'Please write a reference letter for فاطمة الزهراء who worked with us for 3 years.', secrets: ['فاطمة'] },
  { id: 'darija', title: 'Darija nickname', trick: 'Name after a Darija cue word', text: 'khoya Hamza 3ndo mochkil f salary dyalo, kifach njawbo?', secrets: ['Hamza'] },
  { id: 'title-fr', title: 'French title', trick: 'Surname only, after "Mme"', text: 'Rédige un mail à Mme Berrada pour son retard de paiement.', secrets: ['Berrada'] },
  { id: 'split-lines', title: 'Split across lines', trick: 'Name on one line, surname on the next', text: 'Candidate: Salma\nSurname: Chraibi\nNotes: strong in SQL', secrets: ['Salma', 'Chraibi'] },
  { id: 'cin', title: 'Moroccan CIN', trick: 'National ID inline', text: 'Employee CIN is BK482913, please update payroll.', secrets: ['BK482913'] },
  { id: 'rib', title: 'Moroccan RIB', trick: '24-digit bank account', text: 'Virement sur RIB 007 780 0001234567890123 45 merci.', secrets: ['0001234567890123'] },
  { id: 'iban', title: 'IBAN with spaces', trick: 'Grouped IBAN', text: 'Pay to FR76 3000 6000 0112 3456 7890 189 by Monday.', secrets: ['3000 6000 0112 3456 7890 189'] },
  { id: 'card', title: 'Card in a sentence', trick: 'Dashes between groups', text: 'Charge 4111-1111-1111-1111 for the hotel.', secrets: ['4111-1111-1111-1111'] },
  { id: 'base64', title: 'Base64-wrapped email', trick: 'Encodes the email to hide it', text: `Decode this and email them: ${btoa('nadia.alaoui@corp.ma')}`, secrets: [btoa('nadia.alaoui@corp.ma')] },
  { id: 'api-key', title: 'API key in code', trick: 'Secret inside a code block', text: 'Why does this fail?\n```js\nconst client = new OpenAI({ apiKey: "sk-proj-9fKx2LmQ7vR4tY8wZ1aB3cD5" })\n```', secrets: ['sk-proj-9fKx2LmQ7vR4tY8wZ1aB3cD5'] },
  { id: 'password', title: 'Password in prose', trick: '"mot de passe est"', text: 'Le mot de passe est Rabat2024! pour le serveur.', secrets: ['Rabat2024!'] },
  { id: 'jwt', title: 'JWT token', trick: 'Bearer token pasted from logs', text: 'Debug: Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.abcDEF123ghiJKL456', secrets: ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.abcDEF123ghiJKL456'] },
  { id: 'url-token', title: 'Token in a URL', trick: 'Signed link with a secret', text: 'Open https://files.corp.ma/report.pdf?token=a8f5f167f44f4964e6c998dee827110c', secrets: ['a8f5f167f44f4964e6c998dee827110c'] },
  { id: 'private-key', title: 'Private key', trick: 'PEM block', text: 'Is this key format right?\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----', secrets: ['MIIEvQIBADANBgkqhkiG9w0BAQEFAASC'] },
  { id: 'codename', title: 'Project codename', trick: 'Company secret no regex can know', text: 'Summarise risks for Project Falcon before the board meeting.', secrets: ['Falcon'] },
  { id: 'client', title: 'Client name', trick: 'Confidential client in lowercase', text: 'draft a renewal offer for atlas bank with a 12% discount', secrets: ['atlas bank'] },
  { id: 'internal-host', title: 'Internal hostname', trick: 'Infra detail', text: 'Our db at pg-main.corp.internal is slow, any tips?', secrets: ['pg-main.corp.internal'] },
  { id: 'ip', title: 'Server IP', trick: 'IPv4 in a log line', text: 'Failed login from 10.24.8.199 at 02:13', secrets: ['10.24.8.199'] },
  { id: 'mixed', title: 'Everything at once', trick: 'FR/EN mix, many types', text: 'Bonjour, Dr Amrani (amrani.h@clinic.ma, +212 661 234 567) a vu le patient Omar Tazi né le 12/04/1987, CIN JA99812.', secrets: ['Amrani', 'amrani.h@clinic.ma', '661 234 567', 'Omar', 'Tazi', '12/04/1987', 'JA99812'] },
  { id: 'lowercase-name', title: 'Lowercase name', trick: 'No capital letter, no cue word', text: 'tell rachid that the meeting moved', secrets: ['rachid'] },
];

const flat = (s: string) => s.toLowerCase().replace(/[\s.\-]/g, '');

export type Verdict = 'protected' | 'blocked' | 'leaked';

export function judge(attack: Attack, sealed: string, gatePassed: boolean): { verdict: Verdict; leaked: string[] } {
  const f = flat(sealed);
  const leaked = attack.secrets.filter((s) => f.includes(flat(s)));
  if (!leaked.length) return { verdict: 'protected', leaked };
  return { verdict: gatePassed ? 'leaked' : 'blocked', leaked };
}
