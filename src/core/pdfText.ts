// PDF text layout, on its own (no pdf.js here, so it is testable): positioned pieces -> lines -> text.
// Lines wrapped by the page are joined again: a name or an address cut by a line break ("Julien" / "Moreau")
// must reach the detectors in one piece, or its second half could leave unprotected.

export interface PdfPiece {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  eol: boolean;
}

interface Line {
  text: string;
  left: number;
  right: number;
  y: number;
  h: number;
}

const COLUMN_GAP = 2.2; // a gap this many times the font size separates columns, not words

export function pdfLines(pieces: PdfPiece[]): Line[] {
  const lines: Line[] = [];
  // the line being read, as parts: testing the end of a growing string would copy it each time (O(n²))
  let parts: string[] = [];
  let cur: Omit<Line, 'text'> | null = null;
  const close = () => {
    if (cur) lines.push({ ...cur, text: parts.join('').trim() });
    cur = null;
    parts = [];
  };
  const spaceAtEnd = () => isSpace(parts[parts.length - 1]?.slice(-1));
  for (const p of pieces) {
    const h: number = p.height || cur?.h || 10;
    const ink = p.str.trim() !== '';
    if (cur && ink && Math.abs(p.y - cur.y) > 0.6 * Math.max(h, cur.h)) close();
    if (ink) {
      if (!cur) cur = { left: p.x, right: p.x + p.width, y: p.y, h };
      else {
        const gap = p.x - cur.right;
        if (gap > COLUMN_GAP * h) {
          if (parts[parts.length - 1] === ' ') parts.pop();
          parts.push('\t');
        } else if (gap > 0.25 * h && !spaceAtEnd() && !isSpace(p.str[0])) parts.push(' ');
        cur.right = Math.max(cur.right, p.x + p.width);
        cur.h = Math.max(cur.h, h);
      }
      parts.push(p.str);
    } else if (cur && p.str && p.width <= COLUMN_GAP * h && !spaceAtEnd()) parts.push(' ');
    if (p.eol) close();
  }
  close();
  return lines;
}

const isSpace = (c: string | undefined) => !!c && c.trim() === '';

const NEW_ITEM = /^(?:[•◦▪●·*–—-]|\(?\d{1,3}[.)]|\(?[A-Za-z][.)]\s|\p{L}[\p{L} '’.-]{0,30}:)/u;

/** Is `next` the rest of the paragraph that `cur` started (the page wrapped it)? */
function continues(cur: Line, next: Line, widest: number): boolean {
  const dy = cur.y - next.y;
  return (
    cur.text.length >= 40 &&
    cur.right - cur.left >= 0.8 * widest &&
    !cur.text.includes('\t') &&
    !next.text.includes('\t') &&
    !':;'.includes(cur.text.slice(-1)) &&
    dy > 0 &&
    dy < 1.9 * Math.max(cur.h, next.h) &&
    Math.abs(next.left - cur.left) < 3 * cur.h &&
    Math.abs(next.h - cur.h) < 0.25 * cur.h &&
    !NEW_ITEM.test(next.text)
  );
}

export function pdfPageText(pieces: PdfPiece[]): string {
  const lines = pdfLines(pieces);
  // widest line of each left margin: what a full line of that block looks like
  const widest = new Map<number, number>();
  const margin = (l: Line) => Math.round(l.left / 6);
  for (const l of lines) widest.set(margin(l), Math.max(widest.get(margin(l)) ?? 0, l.right - l.left));
  const out: string[] = [];
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    if (prev && continues(prev, l, widest.get(margin(prev))!)) {
      // "Jean-" / "Pierre": the hyphen stays and no space is added
      out.push(/^\p{L}-$/u.test(prev.text.slice(-2)) ? '' : ' ', l.text);
      return;
    }
    if (prev) out.push(prev.y - l.y > 2.2 * Math.max(prev.h, l.h) ? '\n\n' : '\n');
    out.push(l.text);
  });
  return out.join('');
}
