// Ported from Nassime's engine (packages/core/src/validators.ts).
// Checksum and format validators used by the detection rules to keep false positives low.
// Pure functions, no dependencies. Inputs may contain spaces, dots or dashes.

export const digitsOf = (s: string): string => s.replace(/\D/g, '');
export const alnumOf = (s: string): string => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
export const digitCount = (s: string): number => digitsOf(s).length;

/** Remainder of a long decimal string modulo m (no BigInt needed). */
function modDecimal(digits: string, m: number): number {
  let rem = 0;
  for (const d of digits) rem = (rem * 10 + Number(d)) % m;
  return rem;
}

/** Luhn (mod 10) check used by payment cards. */
export function luhnValid(value: string): boolean {
  const d = digitsOf(value);
  if (d.length < 2) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let x = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  }
  return sum % 10 === 0;
}

/** Card issuer prefixes (Visa, Mastercard, Amex, Discover, Diners, JCB, UnionPay, Maestro). */
function knownCardIssuer(d: string): boolean {
  const p2 = Number(d.slice(0, 2));
  const p3 = Number(d.slice(0, 3));
  const p4 = Number(d.slice(0, 4));
  if (d[0] === '4') return true; // Visa
  if (p2 >= 50 && p2 <= 69) return true; // Mastercard 51-55, Maestro, Discover, UnionPay
  if (p4 >= 2221 && p4 <= 2720) return true; // Mastercard 2-series
  if (p2 === 34 || p2 === 37) return true; // Amex
  if ((p3 >= 300 && p3 <= 305) || p2 === 36 || p2 === 38 || p2 === 39) return true; // Diners
  if (p4 >= 3528 && p4 <= 3589) return true; // JCB
  return false;
}

/** Payment card: 13-19 digits, Luhn, known issuer, and a usual grouping (none, 4-4-4-4..., 4-6-5, 4-6-4). */
export function cardValid(value: string): boolean {
  const d = digitsOf(value);
  if (d.length < 13 || d.length > 19 || !luhnValid(d) || !knownCardIssuer(d)) return false;
  const seps = value.match(/[ -]/g) ?? [];
  if (!seps.length) return true;
  if (new Set(seps).size > 1) return false;
  const sizes = value.split(/[ -]/).map((g) => g.length);
  const last = sizes[sizes.length - 1];
  const fours = sizes.slice(0, -1).every((n) => n === 4) && last >= 1 && last <= 4 && sizes.length >= 3;
  const amex = sizes.length === 3 && sizes[0] === 4 && sizes[1] === 6 && (sizes[2] === 5 || sizes[2] === 4);
  return fours || amex;
}

/** IBAN lengths from the SWIFT IBAN registry. Countries not listed only need a valid checksum. */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28,
  CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18,
  FK: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22,
  IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20,
  LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18,
  NO: 15, OM: 23, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31,
  SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29,
  VA: 22, VG: 24, XK: 20, YE: 30,
};

/** ISO 13616 mod-97 check (letters count as 10..35). */
export function ibanChecksumValid(value: string): boolean {
  const c = alnumOf(value);
  if (c.length < 15 || c.length > 34 || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(c)) return false;
  const rearranged = c.slice(4) + c.slice(0, 4);
  let digits = '';
  for (const ch of rearranged) digits += /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
  return modDecimal(digits, 97) === 1;
}

/** Valid IBAN: checksum, plus the registry length when the country is known. */
export function ibanValid(value: string): boolean {
  const c = alnumOf(value);
  const len = IBAN_LENGTHS[c.slice(0, 2)];
  return (!len || c.length === len) && ibanChecksumValid(c);
}

/** Original-text prefix of `value` that holds its first `n` alphanumeric characters. */
export function alnumPrefix(value: string, n: number): string | null {
  let seen = 0;
  for (let i = 0; i < value.length; i++) {
    if (/[A-Za-z0-9]/.test(value[i]) && ++seen === n) return value.slice(0, i + 1);
  }
  return null;
}

/**
 * Finds the IBAN at the start of a candidate span. The candidate may have swallowed a following
 * upper-case word ("BE68 5390 0754 7034 THEN"), so it is cut to the registry length first.
 */
export function refineIban(candidate: string): string | null {
  const len = IBAN_LENGTHS[candidate.slice(0, 2).toUpperCase()];
  if (len) {
    const prefix = alnumPrefix(candidate, len);
    if (prefix && ibanChecksumValid(prefix)) return prefix;
  }
  return ibanChecksumValid(candidate) ? candidate : null;
}

/** US SSN: area not 000, 666 or 900-999; group not 00; serial not 0000. */
export function ssnValid(value: string): boolean {
  const d = digitsOf(value);
  if (d.length !== 9) return false;
  const area = d.slice(0, 3);
  return area !== '000' && area !== '666' && area[0] !== '9' && d.slice(3, 5) !== '00' && d.slice(5) !== '0000';
}

/** US ITIN: 9XX-[50-65|70-88|90-92|94-99]-XXXX. */
export function itinValid(value: string): boolean {
  const d = digitsOf(value);
  if (d.length !== 9 || d[0] !== '9') return false;
  const g = Number(d.slice(3, 5));
  return (g >= 50 && g <= 65) || (g >= 70 && g <= 88) || (g >= 90 && g <= 92) || (g >= 94 && g <= 99);
}

/** US ABA routing number: weights 3-7-1. */
export function abaRoutingValid(value: string): boolean {
  const d = digitsOf(value).split('').map(Number);
  if (d.length !== 9) return false;
  return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8])) % 10 === 0;
}

/** UK National Insurance number: prefix letter rules, 6 digits, suffix A-D. */
export function ukNinoValid(value: string): boolean {
  const c = alnumOf(value);
  if (!/^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(c)) return false;
  return !['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ'].includes(c.slice(0, 2));
}

/** UK NHS number: 10 digits, mod-11 check digit. */
export function nhsNumberValid(value: string): boolean {
  const d = digitsOf(value).split('').map(Number);
  if (d.length !== 10) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += d[i] * (10 - i);
  let check = 11 - (sum % 11);
  if (check === 11) check = 0;
  return check !== 10 && check === d[9];
}

/**
 * French social security number (NIR): 13 digits + optional 2-digit key = 97 - (n mod 97).
 * Corsica departments 2A / 2B count as 19 / 18. Without a key only the shape is checked.
 */
export function nirValid(value: string): boolean {
  const c = alnumOf(value);
  if (!/^[1-478]\d{4}(?:\d{2}|2[AB])\d{6}(?:\d{2})?$/.test(c)) return false;
  if (c.length === 13) return true;
  const body = c.slice(0, 13).replace('2A', '19').replace('2B', '18');
  return 97 - modDecimal(body, 97) === Number(c.slice(13));
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** Verhoeff check (used by Indian Aadhaar numbers). */
export function verhoeffValid(value: string): boolean {
  const d = digitsOf(value);
  if (!d) return false;
  let c = 0;
  for (let i = 0; i < d.length; i++) c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(d[d.length - 1 - i])]];
  return c === 0;
}

/** Indian Aadhaar: 12 digits, first digit 2-9, Verhoeff check digit. */
export function aadhaarValid(value: string): boolean {
  const d = digitsOf(value);
  return d.length === 12 && /^[2-9]/.test(d) && verhoeffValid(d);
}

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

/** Spanish DNI (8 digits + letter) or NIE (X/Y/Z + 7 digits + letter), mod-23 letter check. */
export function spanishIdValid(value: string): boolean {
  const c = alnumOf(value);
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(c);
  if (!m) return false;
  if (m[1] ? m[2].length !== 7 : m[2].length !== 8) return false;
  const n = Number(`${m[1] ? 'XYZ'.indexOf(m[1]) : ''}${m[2]}`);
  return DNI_LETTERS[n % 23] === m[3];
}

/** Dutch BSN: 9 digits, "11-proof" (weights 9..2, last digit -1). */
export function bsnValid(value: string): boolean {
  const d = digitsOf(value).split('').map(Number);
  if (d.length !== 9) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += d[i] * (9 - i);
  return (sum - d[8]) % 11 === 0 && sum - d[8] !== 0;
}

/** EU VAT number formats by country prefix (VIES). */
const EU_VAT_FORMATS: Readonly<Record<string, RegExp>> = {
  AT: /^U\d{8}$/, BE: /^[01]\d{9}$/, BG: /^\d{9,10}$/, CY: /^\d{8}[A-Z]$/, CZ: /^\d{8,10}$/,
  DE: /^\d{9}$/, DK: /^\d{8}$/, EE: /^\d{9}$/, EL: /^\d{9}$/, ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^\d{8}$/, FR: /^[A-HJ-NP-Z0-9]{2}\d{9}$/, HR: /^\d{11}$/, HU: /^\d{8}$/,
  IE: /^(?:\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/, IT: /^\d{11}$/, LT: /^(?:\d{9}|\d{12})$/,
  LU: /^\d{8}$/, LV: /^\d{11}$/, MT: /^\d{8}$/, NL: /^\d{9}B\d{2}$/, PL: /^\d{10}$/, PT: /^\d{9}$/,
  RO: /^[1-9]\d{1,9}$/, SE: /^\d{10}01$/, SI: /^\d{8}$/, SK: /^\d{10}$/, XI: /^(?:\d{9}|\d{12})$/,
};

/** EU VAT identification number (country prefix + national format). */
export function euVatValid(value: string): boolean {
  const c = value.replace(/[\s.-]/g, '').toUpperCase();
  const re = EU_VAT_FORMATS[c.slice(0, 2)];
  return !!re && re.test(c.slice(2));
}
