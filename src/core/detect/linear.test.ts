import { describe, expect, it } from 'vitest';
import { compilePattern, MAX_MATCH } from './linear';
import { detectPolicy, patternProblems } from './policy';

const find = (p: string, t: string) => {
  const c = compilePattern(p);
  if (!c.ok) throw new Error(c.reason);
  return c.pattern.find(t).map((m) => t.slice(m.start, m.end));
};
const reason = (p: string) => {
  const c = compilePattern(p);
  return c.ok ? null : c.reason;
};

describe('company patterns run on an engine that cannot freeze the tab', () => {
  it('finds what the browser finds, on the patterns companies write', () => {
    const text = 'Host db-01.corp.internal, INV-004211, inv-004212, PRJ_Alpha9, EMP 12345 and emp99999; ID: AB12-cd34.\nKey=xx-YY-zz, v1.2.3, ref #77, a@b.co, 2026-11-29 "q" [x]';
    for (const p of [
      '\\b[a-z0-9-]+\\.corp\\.internal\\b', '\\bINV-\\d{6}\\b', 'PRJ_[A-Za-z0-9]{3,8}', 'EMP\\s?\\d{5}', '[A-Z]{2}\\d{2}-[a-z]{2}\\d+', '(?:foo|bar|xx)-yy-zz', 'v\\d+(?:\\.\\d+)+',
      '#\\d{1,3}\\b', '[^\\s@]+@[^\\s@]+', '\\d{4}-\\d{2}-\\d{2}', '^Host', 'x\\]$', 'colou?r|inv-0\\w+', '(?<year>\\d{4})', '\\x41B', '\\u0041B', '[\\w.-]+', '"[^"]*"', '[-a]+b', 'A|', '\\Binternal', '[\\d-]{10}',
    ]) {
      const native = [...text.matchAll(new RegExp(p, 'gi'))].map((m) => m[0]).filter(Boolean);
      expect([p, find(p, text)]).toEqual([p, native]);
    }
  });

  it('agrees with the browser on thousands of random patterns (where each match starts)', { timeout: 30_000 }, () => {
    let seed = 7;
    const r = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65536 % n;
    const atom = (d: number): string => ['a', 'b', 'c', '[ab]', '[^a]', '\\d', '\\w', '.', '1', d < 2 ? `(?:${alt(d + 1)})` : 'b'][r(10)];
    const rep = (x: string) => x + ['', '', '', '?', '+', '*', '{2}', '{1,3}'][r(8)];
    const cat = (d: number) => Array.from({ length: 1 + r(3) }, () => rep(atom(d))).join('');
    const alt = (d: number): string => (r(4) ? cat(d) : `${cat(d)}|${cat(d)}`);
    let ran = 0;
    for (let i = 0; i < 4000; i++) {
      const p = (r(5) ? '' : '\\b') + alt(0);
      const t = Array.from({ length: 12 }, () => 'abcABC1 -'[r(9)]).join('');
      const c = compilePattern(p);
      if (!c.ok) throw new Error(`${p}: ${c.reason}`);
      // longest here, first alternative there: compared by asking the browser whether a match can start where we say,
      // and whether it can end where we say
      for (const m of c.pattern.find(t)) {
        const exact = new RegExp(`^(?:${p})$`, 'i');
        const inPlace = new RegExp(`(?<=^[^]{${m.start}})(?:${p})(?=[^]{${t.length - m.end}}$)`, 'i');
        expect([p, t, m, exact.test(t.slice(m.start, m.end)) || inPlace.test(t)]).toEqual([p, t, m, true]);
      }
      const first = new RegExp(p, 'gi');
      const native = [...t.matchAll(first)].find((m) => m[0]);
      // a first empty match can hide a longer one further on only in the browser's way of walking: ours is never later
      if (native) {
        const ours = c.pattern.find(t)[0];
        expect([p, t, !!ours && ours.start <= native.index]).toEqual([p, t, true]);
      }
      ran++;
    }
    expect(ran).toBe(4000);
  });

  it('bombs that freeze the browser engine take a moment', { timeout: 60_000 }, () => {
    const bombs: [string, string][] = [
      ['(a+)+$', 'a'.repeat(50_000) + '!'], ['(a|a)*b', 'a'.repeat(50_000)], ['(a|aa)+$', 'a'.repeat(50_000) + '!'], ['([a-z]+)*\\d', 'a'.repeat(50_000)], ['(.*)(.*)(.*)(.*)x', 'a'.repeat(20_000)],
      ['\\w+\\w+\\w+!', 'a'.repeat(50_000)], ['(x+x+)+y', 'x'.repeat(50_000)], ['([a-zA-Z0-9._-]+)+@', 'a.'.repeat(25_000)], ['(?:(?:a{1,9}){1,9}){1,9}z', 'a'.repeat(20_000)], ['[a-z0-9-]+\\.corp', 'a-'.repeat(100_000)],
    ];
    for (const [p, t] of bombs) {
      const at = performance.now();
      compilePattern(p).ok && find(p, t);
      expect([p, performance.now() - at < 4000]).toEqual([p, true]);
    }
  });

  it('what it cannot do is refused with a reason, never skipped in silence', () => {
    expect(reason('(a)\\1')).toContain('back-references');
    expect(reason('(?=a)b')).toContain('look-ahead');
    expect(reason('(?<!a)b')).toContain('look-');
    expect(reason('(a')).toContain('without its )');
    expect(reason('a)')).toContain('without its (');
    expect(reason('[a')).toContain('without its ]');
    expect(reason('*a')).toContain('nothing to repeat');
    expect(reason('a{3,1}')).toContain('wrong order');
    expect(reason('\\p{L}')).toContain('[a-z');
    expect(reason('a'.repeat(301))).toContain('longer than');
    expect(reason('(?:(?:(?:abc){100}){100}){100}')).toContain('too long');
    expect(reason('('.repeat(100) + 'a' + ')'.repeat(100))).toContain('groups');
    expect(patternProblems(['\\bINV-\\d{6}\\b', '(?=x)y'])).toHaveLength(1);
    expect(patternProblems(Array(51).fill('a'))).toHaveLength(1);
  });

  it('a match has a bounded length, and empty matches are nothing', () => {
    expect(find('a+', 'a'.repeat(300)).map((m) => m.length)).toEqual([MAX_MATCH, MAX_MATCH, 300 - 2 * MAX_MATCH]);
    expect(find('x*', 'abc')).toEqual([]);
  });

  it('works inside a policy, whatever the case', () => {
    const pack = { name: 'x', terms: [], patterns: ['\\bINV-\\d{6}\\b', '(a+)+$', '(?=broken)'] };
    expect(detectPolicy('see inv-004211 now', pack).map((s) => [s.start, s.value])).toEqual([[4, 'inv-004211']]);
  });
});
