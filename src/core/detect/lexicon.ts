// Ported from Nassime's engine (packages/core/src/lexicon.ts).
// Word lists shared by the rules, the token vault and the leak check.
// Names and languages cross borders (a UK HR note can quote "Youssef El Amrani" or a French
// "arrêt maladie"), so these lists are always on: locale packs only switch identifier formats.

/** Surname particles, lower case. Skipped when matching aliases ("Mr van der Berg" = "Pieter van der Berg"). */
export const NAME_PARTICLES: ReadonlySet<string> = new Set([
  'van', 'von', 'de', 'der', 'den', 'del', 'della', 'degli', 'dei', 'des', 'di', 'da', 'das', 'do', 'dos',
  'du', 'la', 'le', 'les', 'lo', 'ter', 'ten', 'te', 'zu', 'af', 'el', 'al', 'ben', 'bin', 'bint', 'bel',
  'ibn', 'abu', 'ait', 'ou', 'st',
]);

/** Particles allowed between name words by the person rules (upper-case forms are plain name words). */
export const NAME_PARTICLE_PATTERN =
  '(?:van|von|de|der|den|del|della|degli|dei|des|di|da|das|do|dos|du|la|le|ter|ten|zu|el|al|ben|bin|bint|bel|ibn|abu|ait|aït|ou)';

/** Courtesy and professional titles (English, French, German, Spanish, Dutch, Indian). */
export const TITLES = [
  'Mr', 'Mrs', 'Ms', 'Miss', 'Mx', 'Dr', 'Prof', 'Pr', 'Sir', 'Dame', 'Mme', 'Mlle', 'Me', 'Maître', 'Maitre',
  'Docteur', 'Herr', 'Frau', 'Sr', 'Sra', 'Srta', 'Dhr', 'Mevr', 'Shri', 'Smt',
];

/** Words that introduce a person ("patient Emily Carter", "salarié Karim Tazi"). */
export const PERSON_CUES = [
  'named', 'called', 'client', 'patient', 'employee', 'worker', 'tenant', 'landlord', 'plaintiff', 'defendant',
  'claimant', 'respondent', 'applicant', 'candidate', 'colleague', 'manager', 'supervisor', 'director', 'nurse',
  'doctor', 'witness', 'beneficiary', 'policyholder', 'insured', 'partner', 'spouse', 'son', 'daughter', 'wife',
  'husband', 'mother', 'father', 'brother', 'sister', 'guardian',
  'nommé', 'nommée', 'dénommé', 'dénommée', 'cliente', 'patiente', 'salarié', 'salariée', 'employé', 'employée',
  'locataire', 'demandeur', 'défendeur', 'témoin', 'époux', 'épouse', 'fils', 'fille', 'mère', 'père', 'frère',
  'sœur', 'conjoint', 'conjointe', 'directeur', 'directrice',
];

/** Common first names from many regions, used by the Basic-mode person heuristic. */
export const FIRST_NAMES = [
  // Arabic and North African
  'Mohamed', 'Mohammed', 'Mohammad', 'Muhammad', 'Ahmed', 'Ahmad', 'Youssef', 'Yousef', 'Yusuf', 'Omar', 'Hassan',
  'Hussein', 'Ali', 'Karim', 'Rachid', 'Said', 'Saïd', 'Mustapha', 'Mustafa', 'Abdellah', 'Abdelkader',
  'Abdelaziz', 'Abderrahim', 'Hamza', 'Mehdi', 'Ayoub', 'Yassine', 'Yassin', 'Anas', 'Amine', 'Ilyas', 'Ismail',
  'Driss', 'Hicham', 'Khalid', 'Nabil', 'Reda', 'Soufiane', 'Tarik', 'Zakaria', 'Adil', 'Jamal', 'Brahim',
  'Ibrahim', 'Othmane', 'Badr', 'Hakim', 'Larbi', 'Nouredine', 'Samir', 'Walid', 'Younes', 'Fatima', 'Fatiha',
  'Khadija', 'Aicha', 'Aïcha', 'Aisha', 'Amina', 'Meryem', 'Maryam', 'Salma', 'Imane', 'Nadia', 'Zineb', 'Zaynab',
  'Hajar', 'Hind', 'Houda', 'Laila', 'Leila', 'Loubna', 'Malika', 'Naima', 'Nawal', 'Rajae', 'Saida', 'Samira',
  'Siham', 'Souad', 'Wafae', 'Yasmine', 'Ghita', 'Kawtar', 'Asmae', 'Btissam', 'Chaimae', 'Hanane', 'Ilham',
  'Karima', 'Latifa', 'Rim',
  // English
  'John', 'James', 'Michael', 'David', 'Robert', 'William', 'Thomas', 'Daniel', 'Paul', 'Mark', 'Peter',
  'Richard', 'Charles', 'Joseph', 'George', 'Edward', 'Henry', 'Oliver', 'Harry', 'Jacob', 'Ethan', 'Noah',
  'Liam', 'Benjamin', 'Matthew', 'Andrew', 'Christopher', 'Anthony', 'Steven', 'Kevin', 'Brian', 'Jason',
  'Ryan', 'Samuel', 'Emily', 'Olivia', 'Sophia', 'Isabella', 'Charlotte', 'Amelia', 'Jessica', 'Jennifer',
  'Elizabeth', 'Margaret', 'Susan', 'Linda', 'Patricia', 'Barbara', 'Karen', 'Nancy', 'Lisa', 'Sarah', 'Sara',
  'Rachel', 'Rebecca', 'Hannah', 'Lucy', 'Chloe', 'Emma', 'Laura', 'Julia', 'Anna', 'Mary', 'Helen', 'Kate',
  'Catherine', 'Megan', 'Ashley', 'Amanda', 'Michelle', 'Nicole', 'Stephanie',
  // French
  'Pierre', 'Jean', 'Nicolas', 'Julien', 'François', 'Philippe', 'Antoine', 'Louis', 'Hugo', 'Lucas', 'Mathieu',
  'Sébastien', 'Guillaume', 'Thierry', 'Camille', 'Léa', 'Chloé', 'Manon', 'Marie', 'Claire', 'Sophie',
  'Isabelle', 'Nathalie', 'Céline', 'Aurélie', 'Élodie', 'Juliette',
  // Spanish, Portuguese, Italian
  'María', 'Maria', 'José', 'Juan', 'Carlos', 'Luis', 'Javier', 'Miguel', 'Alejandro', 'Diego', 'Pablo',
  'Lucía', 'Carmen', 'Ana', 'Sofía', 'Elena', 'Isabel', 'João', 'Pedro', 'Rafael', 'Giuseppe', 'Marco', 'Luca',
  'Giulia', 'Francesca', 'Alessandro', 'Matteo', 'Chiara',
  // German, Dutch, Nordic
  'Hans', 'Klaus', 'Jürgen', 'Stefan', 'Wolfgang', 'Lukas', 'Jonas', 'Felix', 'Anke', 'Petra', 'Ursula',
  'Pieter', 'Daan', 'Bram', 'Sanne', 'Lotte', 'Annika', 'Lars', 'Sven', 'Ingrid', 'Astrid',
  // South Asian
  'Priya', 'Rahul', 'Amit', 'Anjali', 'Arjun', 'Rohan', 'Sanjay', 'Vikram', 'Deepak', 'Pooja', 'Neha', 'Ravi',
  'Suresh', 'Ramesh', 'Lakshmi', 'Aarav', 'Ananya', 'Aditya', 'Kavya', 'Rajesh', 'Sunita',
  // East Asian, African, Slavic
  'Hiroshi', 'Yuki', 'Kenji', 'Haruto', 'Wei', 'Kwame', 'Amara', 'Chidi', 'Ngozi', 'Thabo',
  'Oluwaseun', 'Olga', 'Ivan', 'Dmitri', 'Anastasia', 'Katarzyna', 'Piotr', 'Agnieszka',
];

/** Month names (English, French, German, Spanish, Dutch) for date rules. */
export const MONTHS =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|' +
  'Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|janvier|février|mars|avril|mai|juin|juillet|août|septembre|' +
  'octobre|novembre|décembre|Januar|Februar|März|Juni|Juli|Oktober|Dezember|enero|febrero|marzo|abril|mayo|' +
  'junio|julio|agosto|septiembre|octubre|noviembre|diciembre|januari|februari|maart|mei|augustus)';

/** Weekday and month words that must never be taken for a name after a cue word. */
/** Form and document words that follow a role word ("Applicant Information", "Patient Name", "Tenant Signature"). */
export const FORM_WORDS = [
  'Information', 'Informations', 'Info', 'Details', 'Detail', 'Signature', 'Name', 'Names', 'Number', 'No', 'ID', 'Form',
  'Statement', 'Statements', 'Record', 'Records', 'Summary', 'Report', 'Demographics', 'Consent', 'Contact', 'Account',
  'History', 'Notes', 'Note', 'Data', 'Profile', 'Agreement', 'Policy', 'Plan', 'Section', 'Overview', 'Address', 'Phone',
  'Email', 'Date', 'Dates', 'Portal', 'Status', 'Type', 'Review', 'Period', 'Score', 'Scores', 'Rating', 'Ratings', 'Guide',
  'Services', 'Service', 'Support', 'Satisfaction', 'Feedback', 'Survey', 'Responsibilities', 'Rights', 'Obligations',
  'Lessor', 'Lessee', 'Party', 'Parties', 'Identification', 'Verification', 'Declaration', 'Authorization', 'Authorisation',
  'Coordonnées', 'Nom', 'Prénom', 'Adresse', 'Téléphone', 'Numéro', 'Dossier', 'Fiche',
];

export const NOT_A_NAME =
  '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|' +
  `August|September|October|November|December|${FORM_WORDS.join('|')})`;

/** Health acronyms, matched case-sensitively ("aids" or "copd" in lower case are not meant). */
export const HEALTH_ACRONYMS = ['HIV', 'AIDS', 'COPD', 'PTSD', 'ADHD', 'IVF', 'VIH', 'IVG', 'AVC'];

/** Health terms in English (regex fragments, matched case-insensitively). */
export const HEALTH_TERMS_EN = [
  'diabetes', 'diabetic', 'type [12] diabetes', 'hypertension', 'high blood pressure', 'asthma',
  'cancer', '(?:breast|lung|prostate|colon|skin) cancer', 'tumou?r', 'leuka?emia', 'lymphoma', 'chemotherapy',
  'radiotherapy', 'hepatitis [ABC]?', 'depression', 'depressive episode',
  'major depressive disorder', 'anxiety disorder', 'panic attacks?', 'post-traumatic stress disorder',
  'autism', 'burn-?out', 'bipolar disorder', 'schizophrenia', 'eating disorder', 'anorexia', 'bulimia',
  'epilepsy', 'seizures?', 'dementia', "alzheimer(?:['’]s)?", "parkinson(?:['’]s)?", 'multiple sclerosis',
  'pregnant', 'pregnancy', 'miscarriage', 'abortion', 'sick leave', 'medical leave', 'sick note',
  'medical certificate', 'surgery', 'appendectomy', 'mastectomy', 'herniated disc', 'fracture', 'concussion',
  'covid(?:-19)?', 'long covid', 'tuberculosis', 'insulin', 'antidepressants?', 'antiretrovirals?',
  'psychiatric', 'psychiatrist', 'psychotherapy', 'rehab', 'rehabilitation', 'addiction', 'alcoholism',
  'substance abuse', 'overdose', 'disability', 'migraines?', 'heart attack', 'myocardial infarction', 'stroke',
  'cardiac arrhythmia', 'atrial fibrillation', 'heart failure', 'kidney failure', 'dialysis', 'chest pain',
  'mental health', 'sleep apnea', 'obesity', 'hypothyroidism', 'rheumatoid arthritis', 'arthritis', 'lupus',
  "crohn(?:['’]s)?(?: disease)?", 'celiac disease', 'metformin', 'lisinopril', 'amlodipine', 'atorvastatin',
  'sertraline', 'fluoxetine', 'citalopram', 'escitalopram', 'venlafaxine', 'levothyroxine', 'warfarin',
  'methotrexate', 'salbutamol', 'albuterol', 'prednisone', 'oxycodone', 'methadone', 'buprenorphine',
];

/** Health terms in French (regex fragments, matched case-insensitively). */
export const HEALTH_TERMS_FR = [
  'arrêt maladie', 'congé maladie', 'certificat médical', 'diabète', 'diabétique', 'hypertension artérielle',
  'asthme', 'cancer du (?:sein|poumon|côlon)', 'tumeur', 'leucémie', 'chimiothérapie', 'radiothérapie',
  'sida', 'hépatite', 'dépression', 'épisode dépressif', 'trouble anxieux', "crises? d['’]angoisse",
  'attaques? de panique', 'trouble bipolaire', 'schizophrénie', 'épilepsie', 'grossesse', 'enceinte',
  'fausse couche', 'chirurgie', 'hernie discale', 'tuberculose', 'insuline', 'antidépresseurs?',
  'psychiatrique', 'psychiatre', 'psychothérapie', 'handicap', 'infarctus',
  'accident vasculaire cérébral', 'insuffisance rénale', 'dialyse', 'douleurs? thoraciques?',
  'sclérose en plaques', 'maladie de crohn',
];

/** Number with thousands separators (incl. Indian lakh grouping and Swiss apostrophes) and decimals. */
export const NUM =
  // decimals never run into a following number or date: "£7,300,26/02/1988" is £7,300 then a date
  "(?:\\d{1,3}(?:,\\d{2})+,\\d{3}|\\d{1,3}(?:[ ,.\\u00A0\\u202F']\\d{3})+|\\d+)(?:[.,]\\d{1,2}(?![\\d/.\\-]))?";

/** Optional magnitude after an amount: "€45k", "$1.2m", "2,5 millions". */
export const MAGNITUDE =
  '(?:\\s?(?:k|K|m|M|bn|BN|million|billion|thousand|millions?|milliards?|mille)(?![\\p{L}]))?';

/** Currency symbols and ISO codes written before an amount. */
export const CURRENCY_BEFORE =
  '(?:US\\$|C\\$|A\\$|NZ\\$|HK\\$|S\\$|R\\$|Rs\\.?|USD|EUR|GBP|CHF|JPY|CNY|RMB|INR|CAD|AUD|NZD|SGD|HKD|AED|SAR|' +
  'QAR|KWD|ZAR|NGN|KES|EGP|BRL|MXN|SEK|NOK|DKK|PLN|CZK|HUF|RON|TRY|RUB|KRW|ILS|MAD|TND|DZD|XOF|XAF|€|\\$|£|¥|₹|₩|₽|₺|₪|₦|₱|฿)';

/** Currency symbols, ISO codes and words written after an amount. */
export const CURRENCY_AFTER =
  '(?:€|£|\\$|¥|₹|(?:USD|EUR|GBP|CHF|JPY|CNY|RMB|INR|CAD|AUD|NZD|SGD|HKD|AED|SAR|QAR|KWD|ZAR|NGN|KES|EGP|BRL|' +
  'MXN|SEK|NOK|DKK|PLN|CZK|HUF|RON|TRY|RUB|KRW|ILS|MAD|TND|DZD|XOF|XAF|euros?|dollars?|pounds?(?: sterling)?|' +
  'rupees?|dirhams?|francs?|yen|yuan|pesos?|reais|rand|kronor|kroner|zlotys?|złotych|dinars?|riyals?|liras?)(?![\\p{L}]))';
