// Regular expressions written by the user (company policy), run so that they can never freeze the tab. The browser's
// own engine backtracks: "(a+)+$" takes minutes on 40 letters. This one walks the text once per start, at most
// MAX_MATCH characters, over a lazily built automaton: its cost never depends on how the pattern is written.
// What a fixed automaton cannot do (look-around, back-references) is refused with a reason, never skipped in silence.

export const MAX_PATTERN = 300; // characters of a pattern
export const MAX_MATCH = 128; // characters of a match
const MAX_STATES = 3000; // instructions of one pattern, once its {n,m} are unrolled
const MAX_REPEAT = 128;
const MAX_DFA = 4000; // cached states, then the cache starts again

export interface Match {
  start: number;
  end: number;
}
export interface LinearPattern {
  source: string;
  find(text: string): Match[];
}
export type Compiled = { ok: true; pattern: LinearPattern } | { ok: false; reason: string };

class Refused extends Error {}

type Test = (c: number) => boolean;
type Node =
  | { t: 'char'; test: Test }
  | { t: 'cat'; of: Node[] }
  | { t: 'alt'; of: Node[] }
  | { t: 'rep'; of: Node; min: number; max: number }
  | { t: 'assert'; kind: Assert };
type Assert = 'b' | 'B' | '^' | '$';

type Inst = { op: 'char'; test: Test; next: number } | { op: 'split'; to: number[] } | { op: 'assert'; kind: Assert; next: number } | { op: 'match' };

const isWord = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || (c >= 97 && c <= 122);
const isDigit = (c: number) => c >= 48 && c <= 57;
const isSpace = (c: number) => /\s/.test(String.fromCharCode(c));
const isBreak = (c: number) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const not = (f: Test): Test => (c) => !f(c);

const swapCase = (c: number): number[] => {
  const ch = String.fromCharCode(c);
  return [c, ...[ch.toLowerCase(), ch.toUpperCase()].filter((x) => x.length === 1).map((x) => x.charCodeAt(0))];
};
/** Case-insensitive, like the flag the patterns have always run with. */
const anyCase = (f: Test): Test => (c) => swapCase(c).some(f);

const ESCAPES: Record<string, Test> = { d: isDigit, D: not(isDigit), w: isWord, W: not(isWord), s: isSpace, S: not(isSpace) };
const CONTROL: Record<string, number> = { n: 10, r: 13, t: 9, f: 12, v: 11, 0: 0 };

function parse(src: string): Node {
  let i = 0;
  let depth = 0;

  const hex = (n: number) => {
    const h = src.slice(i, i + n);
    if (!new RegExp(`^[0-9a-fA-F]{${n}}$`).test(h)) throw new Refused('a broken \\x or \\u code');
    i += n;
    return parseInt(h, 16);
  };
  /** After a backslash: one character, or a set like \d. */
  const escape = (inClass: boolean): { code: number } | { set: Test } => {
    const c = src[i++];
    if (c === undefined) throw new Refused('a backslash at the end');
    if (ESCAPES[c]) return { set: ESCAPES[c] };
    if (c === 'b' && inClass) return { code: 8 };
    if (c in CONTROL && !(c === '0' && /\d/.test(src[i] ?? ''))) return { code: CONTROL[c] };
    if (c === 'x') return { code: hex(2) };
    if (c === 'u') return { code: hex(4) };
    if (/[1-9]/.test(c) || c === 'k') throw new Refused('back-references (\\1) are not supported');
    if (c === 'p' || c === 'P') throw new Refused('\\p{…} is not supported: write the letters, like [a-zà-ÿ]');
    if (c === '0') throw new Refused('octal codes are not supported');
    return { code: c.charCodeAt(0) };
  };

  const klass = (): Node => {
    const negated = src[i] === '^' && !!++i;
    const tests: Test[] = [];
    for (;;) {
      if (i >= src.length) throw new Refused('a [ without its ]');
      if (src[i] === ']') {
        i++;
        break;
      }
      const item = (): { code: number } | { set: Test } => (src[i] === '\\' ? (i++, escape(true)) : { code: src.charCodeAt(i++) });
      const a = item();
      if (src[i] === '-' && src[i + 1] !== ']' && i + 1 < src.length && 'code' in a) {
        i++;
        const b = item();
        if (!('code' in b)) {
          tests.push((c) => c === a.code || c === 45, b.set);
          continue;
        }
        if (b.code < a.code) throw new Refused('a range in the wrong order, like [z-a]');
        tests.push((c) => c >= a.code && c <= b.code);
      } else tests.push('set' in a ? a.set : (c) => c === a.code);
    }
    const any = anyCase((c) => tests.some((t) => t(c)));
    return { t: 'char', test: negated ? not(any) : any };
  };

  const atom = (): Node => {
    const c = src[i++];
    if (c === '(') {
      if (++depth > 20) throw new Refused('too many groups inside each other');
      if (src[i] === '?') {
        if (src[i + 1] === ':') i += 2;
        else if (src[i + 1] === '<' && /[A-Za-z_]/.test(src[i + 2] ?? '')) {
          const e = src.indexOf('>', i);
          if (e < 0) throw new Refused('a group name without its >');
          i = e + 1;
        } else throw new Refused('look-ahead and look-behind (?=…) (?!…) (?<=…) are not supported');
      }
      const inner = alternatives();
      if (src[i++] !== ')') throw new Refused('a ( without its )');
      depth--;
      return inner;
    }
    if (c === '[') return klass();
    if (c === '.') return { t: 'char', test: not(isBreak) };
    if (c === '^' || c === '$') return { t: 'assert', kind: c };
    if (c === '\\') {
      if (src[i] === 'b' || src[i] === 'B') return { t: 'assert', kind: src[i++] as Assert };
      const e = escape(false);
      return { t: 'char', test: 'set' in e ? e.set : anyCase((x) => x === e.code) };
    }
    if (c === '*' || c === '+' || c === '?') throw new Refused(`nothing to repeat before ${c}`);
    const code = c.charCodeAt(0);
    return { t: 'char', test: anyCase((x) => x === code) };
  };

  const sequence = (): Node => {
    const of: Node[] = [];
    while (i < src.length && src[i] !== '|' && src[i] !== ')') {
      let n = atom();
      for (;;) {
        let min: number;
        let max: number;
        const brace = src[i] === '{' ? /^\{(\d{1,4})(?:(,)(\d{0,4}))?\}/.exec(src.slice(i, i + 14)) : null;
        if (src[i] === '*') ((min = 0), (max = Infinity), i++);
        else if (src[i] === '+') ((min = 1), (max = Infinity), i++);
        else if (src[i] === '?') ((min = 0), (max = 1), i++);
        else if (brace) {
          min = Number(brace[1]);
          max = brace[2] ? (brace[3] ? Number(brace[3]) : Infinity) : min;
          i += brace[0].length;
        } else break;
        if (max < min) throw new Refused('a repeat in the wrong order, like {3,1}');
        if (min > MAX_REPEAT) throw new Refused(`a repeat above ${MAX_REPEAT}`);
        if (src[i] === '?') i++; // lazy or greedy: the longest match is always taken
        else if (src[i] === '+') throw new Refused('possessive repeats (++) are not supported');
        if (n.t === 'assert') throw new Refused('a repeat on \\b, ^ or $');
        n = { t: 'rep', of: n, min, max: max === Infinity || max > MAX_REPEAT ? Infinity : max };
        if (/[*+?]/.test(src[i] ?? '') || /^\{\d/.test(src.slice(i, i + 2))) throw new Refused('two repeats in a row');
      }
      of.push(n);
    }
    return { t: 'cat', of };
  };

  function alternatives(): Node {
    const of = [sequence()];
    while (src[i] === '|') {
      i++;
      of.push(sequence());
    }
    return of.length === 1 ? of[0] : { t: 'alt', of };
  }

  const root = alternatives();
  if (i < src.length) throw new Refused('a ) without its (');
  return root;
}

function program(root: Node): Inst[] {
  const code: Inst[] = [{ op: 'match' }];
  const push = (n: Inst) => {
    if (code.length >= MAX_STATES) throw new Refused('too long once its repeats are counted');
    return code.push(n) - 1;
  };
  /** Instructions for `n`, continuing at `next`; returns where they start. */
  const emit = (n: Node, next: number): number => {
    switch (n.t) {
      case 'char':
        return push({ op: 'char', test: n.test, next });
      case 'assert':
        return push({ op: 'assert', kind: n.kind, next });
      case 'cat':
        return n.of.reduceRight((to, x) => emit(x, to), next);
      case 'alt':
        return push({ op: 'split', to: n.of.map((x) => emit(x, next)) });
      case 'rep': {
        let to = next;
        if (n.max === Infinity) {
          const loop = push({ op: 'split', to: [next] });
          (code[loop] as { to: number[] }).to.unshift(emit(n.of, loop));
          to = loop;
        } else for (let k = n.max; k > n.min; k--) to = push({ op: 'split', to: [emit(n.of, to), next] });
        for (let k = 0; k < n.min; k++) to = emit(n.of, to);
        return to;
      }
    }
  };
  const start = emit(root, 0);
  code.push({ op: 'split', to: [start] }); // the last instruction is the first one to run
  return code;
}

const NONE = -1; // before the first or after the last character

function holds(kind: Assert, prev: number, next: number): boolean {
  if (kind === '^') return prev === NONE;
  if (kind === '$') return next === NONE;
  return (prev !== NONE && isWord(prev)) !== (next !== NONE && isWord(next)) === (kind === 'b');
}

interface State {
  pcs: number[];
  /** next state by "what the neighbours are" and character kind; null = no match can go on */
  to: Map<number, State | null>;
  /** does a match end here? by what the neighbours are */
  end: Map<number, boolean>;
}

function matcher(source: string, code: Inst[]): LinearPattern {
  const tests = [...new Set(code.flatMap((c) => (c.op === 'char' ? [c.test] : [])))];
  // characters that no part of the pattern tells apart are one kind: the automaton stays small
  const kinds = new Map<number, number>();
  const bySig = new Map<string, number>();
  const kindOf = (c: number): number => {
    let k = kinds.get(c);
    if (k === undefined) {
      const sig = tests.map((t) => (t(c) ? '1' : '0')).join('') + (isWord(c) ? 'w' : '');
      if (!bySig.has(sig)) bySig.set(sig, bySig.size);
      kinds.set(c, (k = bySig.get(sig)!));
    }
    return k;
  };
  const edge = (c: number) => (c === NONE ? 0 : isWord(c) ? 1 : 2);

  let states = new Map<string, State>();
  const stateOf = (pcs: number[]): State => {
    const key = pcs.join(',');
    let s = states.get(key);
    if (!s) {
      if (states.size >= MAX_DFA) states = new Map();
      states.set(key, (s = { pcs, to: new Map(), end: new Map() }));
    }
    return s;
  };
  /** Everything reachable without reading a character, given the characters on both sides. */
  const closure = (pcs: number[], prev: number, next: number): Set<number> => {
    const seen = new Set<number>();
    const stack = [...pcs];
    while (stack.length) {
      const pc = stack.pop()!;
      if (seen.has(pc)) continue;
      seen.add(pc);
      const n = code[pc];
      if (n.op === 'split') stack.push(...n.to);
      else if (n.op === 'assert' && holds(n.kind, prev, next)) stack.push(n.next);
    }
    return seen;
  };
  const endsHere = (s: State, prev: number, next: number): boolean => {
    const key = edge(prev) * 3 + edge(next);
    let e = s.end.get(key);
    if (e === undefined) s.end.set(key, (e = closure(s.pcs, prev, next).has(0)));
    return e;
  };
  const step = (s: State, prev: number, c: number): State | null => {
    const key = kindOf(c) * 3 + edge(prev);
    let n = s.to.get(key);
    if (n === undefined) {
      const pcs: number[] = [];
      for (const pc of closure(s.pcs, prev, c)) {
        const x = code[pc];
        if (x.op === 'char' && x.test(c)) pcs.push(x.next);
      }
      n = pcs.length ? stateOf([...new Set(pcs)].sort((a, b) => a - b)) : null;
      s.to.set(key, n);
    }
    return n;
  };

  const first = stateOf([code.length - 1]);
  return {
    source,
    find(text) {
      const out: Match[] = [];
      for (let i = 0; i < text.length; ) {
        let s: State | null = first;
        let prev = i ? text.charCodeAt(i - 1) : NONE;
        let end = -1;
        const limit = Math.min(text.length, i + MAX_MATCH);
        for (let j = i; j < limit; j++) {
          const c = text.charCodeAt(j);
          s = step(s, prev, c);
          if (!s) break;
          prev = c;
          if (endsHere(s, c, j + 1 < text.length ? text.charCodeAt(j + 1) : NONE)) end = j + 1;
        }
        if (end > i) {
          out.push({ start: i, end });
          i = end;
        } else i++;
      }
      return out;
    },
  };
}

const compiled = new Map<string, Compiled>();

/** A user's pattern, ready to run, or why it cannot be. */
export function compilePattern(source: string): Compiled {
  const known = compiled.get(source);
  if (known) return known;
  let r: Compiled;
  if (source.length > MAX_PATTERN) r = { ok: false, reason: `longer than ${MAX_PATTERN} characters` };
  else
    try {
      const code = program(parse(source));
      r = { ok: true, pattern: matcher(source, code) };
    } catch (e) {
      r = { ok: false, reason: e instanceof Refused ? e.message : 'not a valid pattern' };
    }
  if (compiled.size > 200) compiled.clear();
  compiled.set(source, r);
  return r;
}
