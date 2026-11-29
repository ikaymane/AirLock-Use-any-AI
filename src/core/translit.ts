// A stand-in written by the AI in the other alphabet ("حمزة برادة" answered as "Hamza Barrada"): it cannot be swapped
// back by its letters, but it can be recognised. Only the consonants are compared: spellings differ in the vowels.

const ARABIC = /[ء-يٱ-ۓ]/;
const AR: Record<string, string> = {
  ب: 'b', پ: 'b', ت: 't', ط: 't', ث: 't', ج: 'j', ح: 'h', ه: 'h', خ: 'k', د: 'd', ض: 'd', ذ: 'd', ر: 'r', ز: 'z', ظ: 'z', س: 's', ص: 's',
  ش: 's', غ: 'g', گ: 'g', ف: 'f', ڤ: 'f', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n',
};
// two letters for one sound, then the letters written in several ways
const LATIN: [RegExp, string][] = [
  [/kh/g, 'k'], [/ch|sh/g, 's'], [/th/g, 't'], [/dh/g, 'd'], [/gh/g, 'g'], [/ph/g, 'f'], [/ck|qu|q/g, 'k'], [/ss|ç|c(?=[eiy])/g, 's'], [/c/g, 'k'],
  [/g(?=[eiy])/g, 'j'], [/x/g, 'ks'], [/v/g, 'f'], [/p/g, 'b'], [/[^bdfghjklmnrstz]/g, ''],
];

const arabicLetters = (w: string) => [...w.replace(/[ً-ٟـ]/g, '')].map((c) => AR[c] ?? '').join('');
const plainLatin = (w: string) => w.toLowerCase().replace(/ç/g, 's').normalize('NFD').replace(/[̀-ͯ]/g, '');
const once = (s: string) => s.replace(/(.)\1+/g, '$1');

/** The consonants of a name, the same for both alphabets. */
export function consonants(word: string): string {
  let w: string;
  if (ARABIC.test(word)) w = arabicLetters(word.replace(/^ال(?=..)/, ''));
  else {
    w = plainLatin(word);
    for (const [re, to] of LATIN) w = w.replace(re, to);
  }
  return once(w.replace(/h$/, ''));
}

// French and English are written in Arabic as they sound: "Guillaume Bonnet" is غيوم بونيه, "Jones" جونز. One pass over
// the Latin word, each group with the Arabic consonants it can become; the longest groups first.
const SOUNDS: [RegExp, string][] = [
  [/^wr/, 'r'], [/^kn/, 'n'], [/^abd/, 'bdl?'], [/^ddin/, 'l?dn'], [/^tch/, 't?s'], [/^sch/, 's'], [/^(?:kh|ck|qu|q)/, 'k'], [/^ch/, '(?:t?s|k)'], [/^sh/, 's'],
  [/^th/, '[tzs]'], [/^dh/, '[dz]'], [/^gh/, '[gkj]?'], [/^ph/, 'f'], [/^ill/, 'l?'], [/^ss|^c(?=[eiy])/, 's'], [/^c/, 'k'],
  // what French does not pronounce at the end of a word
  [/^er$/, 'r?'], [/^(?:ts|ds)$/, '[td]?s?'], [/^[tdp]s?$/, 'SAME?s?'], [/^s$/, '[sz]?'], [/^z$/, '[zs]?'], [/^x$/, '(?:ks)?'],
  [/^x/, '(?:ks|kz|gz|s|z)'], [/^g(?=u?[eiy])/, '[jgk]'], [/^g/, '[gkj]'], [/^j/, '[jgz]'], [/^v/, '[fb]'], [/^p/, 'b'], [/^h/, 'h?'], [/^s/, '[sz]'],
  [/^[bdfklmnrtz]/, 'SAME'],
];
const heard = new Map<string, RegExp>();

/** Could this Arabic word be how the Latin one is heard? Looser than the same consonants: only for whole names. */
function sound(latin: string): RegExp {
  let re = heard.get(latin);
  if (!re) {
    let left = plainLatin(latin);
    let out = '';
    while (left) {
      const hit = SOUNDS.find(([r]) => r.test(left));
      const taken = hit ? hit[0].exec(left)![0] : left[0];
      const letter = taken[0] === 'p' ? 'b' : taken[0];
      // a doubled letter counts once, whatever it becomes
      if (hit && !(taken.length === 1 && left[1] === taken)) out += hit[1].replace('SAME', letter);
      left = left.slice(taken.length);
    }
    re = new RegExp(`^${out}h?$`);
    if (heard.size > 2000) heard.clear();
    heard.set(latin, re);
  }
  return re;
}

export const soundsLike = (latin: string, arabic: string) => {
  const re = sound(latin);
  return re.test(arabicLetters(arabic.replace(/^ال(?=..)/, ''))) || re.test(arabicLetters(arabic));
};

/** Not a word of a name by itself: an article, "son of", "from". */
const ARTICLE = /^(?:el|al|ال|بن|ابن|بنت|من|عن)$/i;
const WORD = /[\p{L}\p{M}'’]+/gu;
// "Abderrahim" and "Noureddine" are two words in Arabic
const ARABIC_WORD = /(?<!\p{L})عبد ال\p{L}+|\p{L}+ الدين(?!\p{L})|[\p{L}\p{M}'’]+/gu;

interface Word {
  at: number;
  end: number;
  w: string;
  c: string;
}
let last: { text: string; arabic?: Word[]; latin?: Word[] } = { text: '' };

/** The words of one alphabet (in Latin letters: the capitalised ones). One text is asked about many stand-ins. */
function wordsOf(text: string, arabic: boolean): Word[] {
  if (last.text !== text) last = { text };
  const key = arabic ? 'arabic' : 'latin';
  return (last[key] ??=
    arabic && !ARABIC.test(text)
      ? []
      : [...text.matchAll(arabic ? ARABIC_WORD : WORD)]
          .filter((m) => m[0].length > 1 && !ARTICLE.test(m[0]) && ARABIC.test(m[0]) === arabic && (arabic || /^\p{Lu}/u.test(m[0])))
          .map((m) => ({ at: m.index!, end: m.index! + m[0].length, w: m[0], c: consonants(m[0]) })));
}

/**
 * Where a person's stand-in is written in the other alphabet. A whole name needs both its words side by side, the same
 * or heard the same; one word alone needs four consonants, the same ("Salma" and "سلام" share three).
 */
export function rewritten(fake: string, text: string): string | null {
  const arabic = ARABIC.test(fake);
  const names = (fake.match(WORD) ?? []).filter((w) => !ARTICLE.test(w));
  const parts = names.map(consonants);
  if (!parts.length || parts.some((p) => !p)) return null;
  const words = wordsOf(text, !arabic);
  const whole = parts.length > 1;
  const same = (k: number, x: Word) => x.c === parts[k] || (arabic ? soundsLike(x.w, names[k]) : soundsLike(names[k], x.w));
  for (let i = 0; i < words.length; i++) {
    if (whole && i + parts.length <= words.length) {
      const run = words.slice(i, i + parts.length);
      const near = run.every((w, k) => !k || w.at - run[k - 1].end <= 5);
      // enough was really compared, on the side that is written as it sounds
      const said = arabic ? parts.join('') : run.map((x) => x.c).join('');
      if (near && said.length >= 4 && run.every((w, k) => same(k, w))) return text.slice(run[0].at, run[run.length - 1].end);
    }
    if (words[i].c.length >= 4 && parts.includes(words[i].c)) return text.slice(words[i].at, words[i].end);
  }
  return null;
}
