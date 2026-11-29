// Word (.docx). Only what the reader of the document sees: no macro, link target, picture, comment or
// document property; no deleted / moved-away tracked change; no hidden text, whether hidden by its run, its
// style, its size or its colour (white on white, or a black highlight used as a "redaction").
import { cleanLines, DocError, type DocRead, TextOut, Zip } from './zip';
import { eachTag, isOn, rgb, sameColour, Skipper, WHITE } from './xml';

type Colour = [number, number, number];
interface Look {
  vanish?: boolean;
  color?: string;
  size?: number; // half-points
  highlight?: string;
  fill?: string;
}
interface Style extends Look {
  basedOn?: string;
}

const HIGHLIGHT: Record<string, Colour> = {
  black: [0, 0, 0], white: WHITE, darkBlue: [0, 0, 128], darkGray: [128, 128, 128], blue: [0, 0, 255], darkRed: [128, 0, 0], darkGreen: [0, 128, 0],
  darkCyan: [0, 128, 128], darkMagenta: [128, 0, 128], darkYellow: [128, 128, 0], lightGray: [192, 192, 192], yellow: [255, 255, 0], green: [0, 255, 0], cyan: [0, 255, 255], magenta: [255, 0, 255], red: [255, 0, 0],
};

function lookOf(local: string, attr: (n: string) => string | undefined, into: Look) {
  if (local === 'vanish' || local === 'specVanish') into.vanish = isOn(attr('val'));
  else if (local === 'color') into.color = attr('val');
  else if (local === 'sz') into.size = Number(attr('val')) || undefined;
  else if (local === 'highlight') into.highlight = attr('val');
  else if (local === 'shd') into.fill = attr('fill');
}

export interface Styles {
  byId: Map<string, Style>;
  base: string | undefined; // the default paragraph style
}

export function parseStyles(xml: string): Styles {
  const byId = new Map<string, Style>();
  let cur: Style | null = null;
  let base: string | undefined;
  let inRPr = 0;
  eachTag(xml, {
    open(t) {
      if (t.local === 'style') {
        cur = {};
        const id = t.attr('styleId');
        if (id) byId.set(id, cur);
        if (t.attr('type') === 'paragraph' && t.attr('default') && isOn(t.attr('default'))) base = id;
      } else if (t.local === 'rPr') inRPr++;
      else if (cur && t.local === 'basedOn') cur.basedOn = t.attr('val');
      else if (cur && inRPr) lookOf(t.local, t.attr, cur);
    },
    close(t) {
      if (t.local === 'style') cur = null;
      else if (t.local === 'rPr') inRPr--;
    },
  });
  return { byId, base };
}

function inherited(styles: Styles, id: string | undefined): Look {
  const chain: Style[] = [];
  for (let s = id; s && chain.length < 12; ) {
    const st = styles.byId.get(s);
    if (!st || chain.includes(st)) break;
    chain.push(st);
    s = st.basedOn;
  }
  return Object.assign({}, ...chain.reverse());
}

/** Can a person read text that looks like this? `paper` is null when the background is not known. */
function readable(l: Look, paper: Colour | null): boolean {
  if (l.vanish) return false;
  if (l.size !== undefined && l.size <= 4) return false; // 2 points or less
  if (l.highlight === 'black' && (!rgb(l.color) || sameColour(rgb(l.color)!, [0, 0, 0]))) return false; // a drawn "redaction"
  const ink = rgb(l.color);
  if (!ink) return true; // automatic: Word picks a readable colour
  const back = (l.highlight && HIGHLIGHT[l.highlight]) || rgb(l.fill) || paper;
  return !back || !sameColour(ink, back);
}

const SKIP = new Set(['Fallback', 'moveFrom', 'del', 'rPrChange', 'pPrChange', 'tblPrChange', 'tcPrChange', 'trPrChange', 'sectPrChange']);

/** Text of one part. Tables come out as TSV rows, so columns keep their headers. */
export function docxPart(xml: string, styles: Styles = { byId: new Map(), base: undefined }, max = 4 * 1024 * 1024): { text: string; hidden: number; shapes: number } {
  const out = new TextOut(max);
  const cells: string[][] = []; // cells being read (tables nest)
  const rows: string[][] = [];
  const tables: { styled: boolean; fill?: string }[] = [];
  const cellFill: (string | undefined)[] = [];
  const skip = new Skipper();
  let hidden = 0;
  let textBoxes = 0;
  let background = false;
  let inLine = false; // a shape's outline has a fill of its own
  let shapes = 0; // filled floating shapes without text: they may be drawn over words
  let floating: { filled: boolean; text: boolean } | null = null;
  let inText = false;
  let inRPr = 0;
  let inPPr = 0;
  let inTcPr = 0;
  let inTblPr = 0;
  let para: { style?: string; fill?: string } = {};
  let run: { look: Look; style?: string; text: string[] } | null = null;

  const emit = (s: string) => (cells.length ? cells[cells.length - 1].push(s) : out.add(s));
  const put = (s: string) => (run ? void run.text.push(s) : emit(s));
  const flush = () => {
    const r = run;
    run = null;
    if (!r || !r.text.length) return;
    const look = { ...inherited(styles, para.style ?? styles.base), ...inherited(styles, r.style), ...r.look };
    // text boxes, styled tables and coloured pages can hold any background: colour then proves nothing
    const known = !textBoxes && !background && !tables.some((t) => t.styled);
    const under = [...cellFill].reverse().find((f) => rgb(f)) ?? tables[tables.length - 1]?.fill;
    const paper = rgb(para.fill) ?? rgb(under) ?? (known ? WHITE : null);
    if (readable(look, paper)) for (const s of r.text) emit(s);
    else if (r.text.join('').trim()) hidden++;
  };

  eachTag(xml, {
    text: (s) => {
      if (inText && !skip.on) put(s);
    },
    open(t) {
      if (skip.on) return skip.open(t.name);
      if (SKIP.has(t.local)) return skip.start(t.name);
      switch (t.local) {
        case 't':
          inText = true;
          break;
        case 'r':
          flush();
          run = { look: {}, text: [] };
          break;
        case 'p':
          flush();
          para = {};
          break;
        case 'rPr':
          inRPr++;
          break;
        case 'pPr':
          inPPr++;
          break;
        case 'tcPr':
          inTcPr++;
          break;
        case 'tblPr':
          inTblPr++;
          break;
        case 'pStyle':
          if (inPPr) para.style = t.attr('val');
          break;
        case 'rStyle':
          if (inRPr && !inPPr && run) run.style = t.attr('val');
          break;
        case 'tblStyle':
          if (inTblPr && tables.length) tables[tables.length - 1].styled = true;
          break;
        case 'background':
          background = true;
          break;
        case 'txbxContent':
          textBoxes++;
          if (floating) floating.text = true;
          break;
        case 'anchor':
          floating = { filled: false, text: false };
          break;
        case 'solidFill':
          if (floating && !inLine) floating.filled = true;
          break;
        case 'ln':
          inLine = !t.selfClosing;
          break;
        case 'rect':
        case 'oval':
        case 'roundrect':
          if (t.name.startsWith('v:') && t.attr('filled') !== 'f' && /position:absolute/.test(t.attr('style') ?? '')) shapes++;
          break;
        case 'tab':
        case 'ptab':
          if (run && !inPPr) put('\t');
          break;
        case 'br':
        case 'cr':
          if (run) put('\n');
          break;
        case 'noBreakHyphen':
          if (run) put('-');
          break;
        case 'tbl':
          flush();
          tables.push({ styled: false });
          break;
        case 'tr':
          flush();
          rows.push([]);
          break;
        case 'tc':
          flush();
          cells.push([]);
          cellFill.push(undefined);
          break;
        case 'shd':
          if (inRPr && !inPPr && run) run.look.fill = t.attr('fill');
          else if (inPPr && !inRPr) para.fill = t.attr('fill');
          else if (inTcPr && cellFill.length) cellFill[cellFill.length - 1] = t.attr('fill');
          else if (inTblPr && tables.length) tables[tables.length - 1].fill = t.attr('fill');
          break;
        default:
          if (inRPr && !inPPr && run) lookOf(t.local, t.attr, run.look);
      }
    },
    close(t) {
      if (skip.on) return skip.close(t.name);
      switch (t.local) {
        case 't':
          inText = false;
          break;
        case 'r':
          flush();
          break;
        case 'p':
          flush();
          emit('\n');
          break;
        case 'rPr':
          inRPr = Math.max(0, inRPr - 1);
          break;
        case 'pPr':
          inPPr = Math.max(0, inPPr - 1);
          break;
        case 'tcPr':
          inTcPr = Math.max(0, inTcPr - 1);
          break;
        case 'tblPr':
          inTblPr = Math.max(0, inTblPr - 1);
          break;
        case 'txbxContent':
          textBoxes = Math.max(0, textBoxes - 1);
          break;
        case 'ln':
          inLine = false;
          break;
        case 'anchor':
          if (floating?.filled && !floating.text) shapes++;
          floating = null;
          break;
        case 'tbl':
          tables.pop();
          break;
        case 'tc':
          flush();
          cellFill.pop();
          if (cells.length) {
            const c = cells.pop()!.join('').replace(/\s+/g, ' ').trim();
            if (rows.length) rows[rows.length - 1].push(c);
            else emit(c);
          }
          break;
        case 'tr': {
          flush();
          const row = rows.pop();
          if (row?.some(Boolean)) emit(row.join('\t') + '\n');
          break;
        }
      }
    },
  });
  flush();
  for (const c of cells) out.add(c.join('') + '\n'); // a truncated table
  return { text: out.text(), hidden, shapes };
}

/** Headers, body, notes and footers of a .docx. */
export async function readDocx(bytes: Uint8Array, maxChars: number): Promise<DocRead> {
  const zip = new Zip(bytes);
  const root = (await zip.rels('')).values();
  let main = [...root].find((r) => r.type === 'officeDocument')?.target;
  if (!main || !zip.has(main)) main = zip.names(/^word\/document\d{0,3}\.xml$/)[0];
  if (!main || !main.startsWith('word/')) throw new DocError('This is not a Word file.');
  const styles = parseStyles((await zip.xml('word/styles.xml')) ?? '');
  const parts = [...zip.names(/^word\/header\d{0,3}\.xml$/).slice(0, 20), main, ...zip.names(/^word\/(?:footnotes|endnotes)\.xml$/), ...zip.names(/^word\/footer\d{0,3}\.xml$/).slice(0, 20)];
  const seen = new Set<string>();
  const out: string[] = [];
  let hidden = 0;
  let shapes = 0;
  for (const p of parts) {
    const r = docxPart((await zip.xml(p)) ?? '', styles, maxChars);
    hidden += r.hidden;
    shapes += r.shapes;
    if (r.text && !seen.has(r.text)) {
      seen.add(r.text); // first / even / odd headers repeat
      out.push(r.text);
    }
  }
  return { text: cleanLines(out.join('\n\n')), hidden, ...(shapes ? { warn: 'This file has drawn shapes. Text under them is still read: if they hide something, attach a PDF of it instead.' } : {}) };
}
