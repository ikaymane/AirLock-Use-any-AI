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

/** The consonants of a name, the same for both alphabets. */
export function consonants(word: string): string {
  let w: string;
  if (ARABIC.test(word)) w = [...word.replace(/[ً-ٟـ]/g, '').replace(/^ال(?=..)/, '')].map((c) => AR[c] ?? '').join('');
  else {
    w = word.toLowerCase().replace(/ç/g, 's').normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (const [re, to] of LATIN) w = w.replace(re, to);
  }
  return w.replace(/h$/, '').replace(/(.)\1+/g, '$1');
}

const ARTICLE = /^(?:el|al|ال)$/i;
const WORD = /[\p{L}\p{M}'’]+/gu;

interface Word {
  at: number;
  end: number;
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
      : [...text.matchAll(WORD)]
          .filter((m) => m[0].length > 1 && !ARTICLE.test(m[0]) && ARABIC.test(m[0]) === arabic && (arabic || /^\p{Lu}/u.test(m[0])))
          .map((m) => ({ at: m.index!, end: m.index! + m[0].length, c: consonants(m[0]) })));
}

/**
 * Where a person's stand-in is written in the other alphabet. A whole name needs both its words side by side; one word
 * alone needs four consonants ("Salma" and "سلام" share three).
 */
export function rewritten(fake: string, text: string): string | null {
  const arabic = ARABIC.test(fake);
  const parts = (fake.match(WORD) ?? []).filter((w) => !ARTICLE.test(w)).map(consonants);
  if (!parts.length || parts.some((p) => !p)) return null;
  const words = wordsOf(text, !arabic);
  const whole = parts.length > 1 && parts.join('').length >= 4;
  for (let i = 0; i < words.length; i++) {
    if (whole && i + parts.length <= words.length) {
      const run = words.slice(i, i + parts.length);
      const near = run.every((w, k) => !k || w.at - run[k - 1].end <= 5);
      if (near && run.every((w, k) => w.c === parts[k])) return text.slice(run[0].at, run[run.length - 1].end);
    }
    if (words[i].c.length >= 4 && parts.includes(words[i].c)) return text.slice(words[i].at, words[i].end);
  }
  return null;
}
