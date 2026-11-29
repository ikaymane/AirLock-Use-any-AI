// Text documents (Word, RTF, OpenDocument text) with shapes drawn in front of the text. These files say where a
// shape hangs ("12 points under this paragraph"), not what it hides: only a full page layout would tell. So the
// position of every paragraph is bounded instead, from below and from above, and each paragraph the shape COULD
// cover is left out. More may be left out than is hidden; never less.
import { DocError } from './zip';

export interface Para {
  text: string;
  /** Smallest and largest font size in it, in points, when known. */
  sizes?: [number, number];
  /** Line spacing as a multiple, or as points when negative. */
  line?: number;
  /** Space before and after, in points. */
  space?: number;
  /** The part of it that is certain. */
  sure?: number;
  /** Height of pictures in the line, or unknown extra height (a table row). */
  extra?: number;
  /** Characters that take room but are not read (white text…). */
  ghost?: number;
  /** Width of its lines in points (a table cell is narrower than the page). */
  width?: number;
}

/** A shape in front of the text. `top` / `height` in points. */
export interface Cover {
  /** Paragraph it hangs from. */
  at: number;
  /** From the top of that paragraph, or null: a fixed place on the page, which paragraph is there is unknown. */
  top: number | null;
  height: number;
}

const SLACK = 6; // points
const EMPTY = 3; // a shape thinner than this hides no line (a rule, an underline)

/** Lowest and highest height a paragraph can have (points). */
function bounds(p: Para, page: number): [number, number] {
  const width = Math.max(20, p.width ?? page);
  const [small, large] = p.sizes ?? [8, 14];
  let fewest = 0;
  let most = 0;
  for (const part of p.text.replace(/\n$/, '').split('\n')) {
    fewest += Math.max(1, Math.ceil((part.length * small * 0.38) / width));
    // indents and tabs take room too
    const len = part.length + 7 * (part.split('\t').length - 1) + (p.ghost ?? 0);
    most += Math.max(1, Math.ceil((len * large * 0.72) / (width * 0.75)));
  }
  const extra = p.extra ?? 0;
  if (!p.sizes) return [fewest * small * 1.1, most * large * 2.4 + 36 + extra]; // nothing known of its spacing
  const of = (size: number) => (p.line === undefined ? size * 1.22 : p.line < 0 ? -p.line : size * 1.22 * p.line);
  return [0.85 * fewest * of(small) + 0.9 * (p.sure ?? 0), 1.15 * most * of(large) + (p.space ?? 0) + extra + 2];
}

export const FIXED_SHAPE = 'This file has shapes drawn over its text at a fixed place on the page, so what they hide cannot be known. Attach a PDF of it: there, covered text is left out.';

/** Paragraphs that a shape could cover. Throws when a shape's place cannot be bounded. */
export function coveredParas(paras: Para[], covers: Cover[], width = 450): Set<number> {
  const out = new Set<number>();
  for (const c of covers.slice(0, 2000)) {
    if (!(c.height >= EMPTY)) continue;
    if (c.top === null) throw new DocError(FIXED_SHAPE);
    const from = c.top - SLACK;
    const to = c.top + c.height + SLACK;
    // downwards from the paragraph it hangs from
    let lo = 0;
    let hi = 0;
    for (let i = c.at; i < paras.length && lo <= to; i++) {
      const [min, max] = bounds(paras[i], width);
      if (hi + max >= from) out.add(i);
      lo += min;
      hi += max;
    }
    // upwards: a shape can be placed above its paragraph
    lo = 0;
    hi = 0;
    for (let i = c.at - 1; i >= 0 && -lo >= from; i--) {
      const [min, max] = bounds(paras[i], width);
      if (-lo >= from && -(hi + max) <= to) out.add(i);
      lo += min;
      hi += max;
    }
  }
  return out;
}

/** The text without what could be covered; the place is marked, so the document still reads. */
export function uncovered(paras: Para[], covers: Cover[], width?: number): { text: string[]; hidden: number } {
  const gone = covers.length ? coveredParas(paras, covers, width) : new Set<number>();
  const text: string[] = [];
  let hidden = 0;
  let marked = false;
  paras.forEach((p, i) => {
    if (!gone.has(i)) {
      text.push(p.text);
      marked = false;
    } else if (p.text.trim()) {
      hidden++;
      if (!marked) text.push('[passage under a drawn shape, left out]\n');
      marked = true;
    }
  });
  return { text, hidden };
}
