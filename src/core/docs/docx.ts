// Word (.docx). Only what the reader of the document sees: no macro, link target, picture, comment or
// document property; no deleted / moved-away tracked change; no hidden text, whether hidden by its run, its
// style, its size or its colour (white on white, or a black highlight used as a "redaction").
import { type Cover, type Para, uncovered } from './cover';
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
interface Spacing {
  before?: number; // points
  after?: number;
  line?: number; // multiple, or points when negative
}
interface Style extends Look, Spacing {
  basedOn?: string;
}

function spacingOf(attr: (n: string) => string | undefined, into: Spacing) {
  const twips = (v: string | undefined) => (v === undefined || !Number.isFinite(Number(v)) ? undefined : Number(v) / 20);
  into.before = twips(attr('before')) ?? into.before;
  into.after = twips(attr('after')) ?? into.after;
  const line = Number(attr('line'));
  if (attr('line') !== undefined && Number.isFinite(line)) into.line = /exact|atLeast/i.test(attr('lineRule') ?? '') ? -line / 20 : line / 240;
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
  defaults: Look & Spacing;
  tight?: boolean;
}

export function parseStyles(xml: string): Styles {
  const byId = new Map<string, Style>();
  let cur: Style | null = null;
  let base: string | undefined;
  let inRPr = 0;
  const defaults: Look & Spacing = {};
  let inDefaults = false;
  eachTag(xml, {
    open(t) {
      if (t.local === 'docDefaults') inDefaults = true;
      else if (inDefaults && t.local === 'sz') defaults.size = Number(t.attr('val')) || undefined;
      if (t.local === 'spacing' && !inRPr) {
        if (inDefaults) spacingOf(t.attr, defaults);
        else if (cur) spacingOf(t.attr, cur);
      }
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
      if (t.local === 'docDefaults') inDefaults = false;
      if (t.local === 'style') cur = null;
      else if (t.local === 'rPr') inRPr--;
    },
  });
  return { byId, base, defaults, tight: /contextualSpacing/.test(xml) };
}

function inherited(styles: Styles, id: string | undefined): Style {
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

/** The page, in points: shapes are placed on it. */
export interface Page {
  height: number;
  width: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}
const A4: Page = { height: 842, width: 595, top: 72, bottom: 72, left: 72, right: 72 };

function pageOf(xml: string): Page {
  const p = { ...A4 };
  let columns = 1;
  const twips = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) / 20 : d);
  eachTag(xml, {
    open(t) {
      if (t.local === 'pgSz') {
        p.height = twips(t.attr('h'), p.height);
        p.width = twips(t.attr('w'), p.width);
      } else if (t.local === 'cols' && Number(t.attr('num')) > 1) {
        columns = Math.max(columns, Math.min(12, Number(t.attr('num'))));
      } else if (t.local === 'pgMar') {
        // several sections: the largest text area counts
        p.top = Math.min(p.top, twips(t.attr('top'), p.top));
        p.bottom = Math.min(p.bottom, twips(t.attr('bottom'), p.bottom));
        p.left = Math.min(p.left, twips(t.attr('left'), p.left));
        p.right = Math.min(p.right, twips(t.attr('right'), p.right));
      }
    },
  });
  // columns are narrower: lines wrap sooner
  if (columns > 1) p.right = p.width - p.left - (p.width - p.left - p.right) / columns;
  return p;
}

/** A shape being read. */
interface Floating {
  front: boolean; // in front of the text, which does not flow around it
  fill: boolean;
  noFill: boolean;
  text: boolean;
  from: string; // what its vertical position is relative to
  offset: number | null; // points
  align: string;
  hFrom: string;
  hOffset: number | null;
  width: number;
  height: number;
}

const EMU = 12_700; // per point
const pt = (v: string | undefined): number | null => {
  const m = /^(-?[\d.]{1,12})(pt|in|cm|mm|px)?$/.exec((v ?? '').trim());
  return m ? parseFloat(m[1]) * { pt: 1, in: 72, cm: 28.35, mm: 2.835, px: 0.75 }[(m[2] ?? 'px') as 'pt'] : null;
};

const NO_STYLES: Styles = { byId: new Map(), base: undefined, defaults: {} };

/** Text of one part. Tables come out as TSV rows, so columns keep their headers. `edge`: a header or a footer. */
export function docxPart(xml: string, styles: Styles = NO_STYLES, max = 4 * 1024 * 1024, page: Page = A4, edge = false): { text: string; hidden: number } {
  const out = new TextOut(max);
  const paras: Para[] = []; // paragraphs and table rows, in order
  let here: string[] = []; // the one being read
  let sizes: [number, number] | null = null;
  let spacing: Spacing = {};
  let extra = 0;
  let ghost = 0;
  const tight = /contextualSpacing/.test(xml) || styles.tight; // some paragraphs drop their spacing
  const boxes: string[] = []; // text of text boxes
  const covers: Cover[] = [];
  let bare = 0; // covering shapes without text of their own
  let pending: Cover[] = []; // shapes of the paragraph being read
  let depth = 0; // paragraphs nest inside text boxes
  let grabbing: ((s: string) => void) | null = null; // text of <wp:posOffset> / <wp:align>
  const cells: string[][] = []; // cells being read (tables nest)
  const rows: string[][] = [];
  const tables: { styled: boolean; fill?: string }[] = [];
  const cellFill: (string | undefined)[] = [];
  const skip = new Skipper();
  let hidden = 0;
  let textBoxes = 0;
  let background = false;
  let inLine = false; // a shape's outline has a fill of its own
  const floats: Floating[] = []; // shapes being read (groups nest)
  let inV = false;
  let inText = false;
  let inRPr = 0;
  let inPPr = 0;
  let inTcPr = 0;
  let inTblPr = 0;
  let para: { style?: string; fill?: string } = {};
  let run: { look: Look; style?: string; text: string[] } | null = null;

  let chars = 0;
  const emit = (s: string) => {
    chars += s.length;
    if (chars > max) out.add(s.repeat(Math.max(1, Math.ceil(max / Math.max(1, s.length)) + 1))); // over the limit: throws
    if (cells.length) cells[cells.length - 1].push(s);
    else if (textBoxes) boxes.push(s);
    else here.push(s);
  };
  const endPara = (row = 0) => {
    const st = { ...styles.defaults, ...inherited(styles, para.style ?? styles.base), ...spacing };
    const size = (st.size ?? 20) / 2;
    const text = here.join('');
    paras.push({
      text,
      sizes: sizes ? [Math.min(sizes[0], size), Math.max(sizes[1], size)] : [size, size],
      line: st.line,
      space: (st.before ?? 0) + (st.after ?? 0),
      sure: tight || row ? 0 : Math.max(st.before ?? 0, st.after ?? 0),
      extra: extra + (row ? 60 : 0),
      ghost,
      ...(row ? { width: (page.width - page.left - page.right) / row } : {}),
    });
    for (const c of pending) covers.push({ ...c, at: paras.length - 1 });
    pending = [];
    here = [];
    sizes = null;
    spacing = {};
    extra = 0;
    ghost = 0;
  };
  /** Does this shape hide text, and where? */
  const endShape = (f: Floating) => {
    if (!f.front || !f.fill || f.height < 3 || f.width < 3) return;
    // a place on the page: outside the text area it hides nothing
    let y: number | null = null;
    if (f.from === 'page' && f.offset !== null) y = f.offset;
    else if (f.from === 'topMargin' && f.offset !== null) y = f.offset;
    else if (f.from === 'margin' && f.offset !== null) y = page.top + f.offset;
    else if (f.from === 'bottomMargin' && f.offset !== null) y = page.height - page.bottom + f.offset;
    const x = f.hFrom === 'page' ? f.hOffset : f.hFrom === 'margin' || f.hFrom === 'column' ? (f.hOffset === null ? null : page.left + f.hOffset) : null;
    if (x !== null && (x + f.width <= page.left + 2 || x >= page.width - page.right - 2)) return;
    if (y !== null && (y + f.height <= page.top + 2 || y >= page.height - page.bottom - 2)) return;
    const local = f.from === 'paragraph' || f.from === 'line' || f.from === 'text' || f.from === 'char';
    if (!f.text) bare++;
    // in a header or footer it lies over the pages: only near the edge is it known to hide no body text
    if (edge && !(local && f.offset !== null && f.offset + f.height <= Math.max(page.top, page.bottom))) pending.push({ at: 0, top: null, height: f.height });
    else pending.push({ at: 0, top: local ? f.offset : null, height: f.height });
  };
  const newShape = (front: boolean): Floating => ({ front, fill: false, noFill: false, text: false, from: 'paragraph', offset: null, align: '', hFrom: '', hOffset: null, width: 0, height: 0 });
  const top = () => floats[floats.length - 1] as Floating | undefined;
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
    if (!textBoxes && look.size) sizes = sizes ? [Math.min(sizes[0], look.size / 2), Math.max(sizes[1], look.size / 2)] : [look.size / 2, look.size / 2];
    if (readable(look, paper)) for (const s of r.text) emit(s);
    else if (r.text.join('').trim()) {
      hidden++;
      if (!look.vanish) ghost += r.text.join('').length;
    }
  };

  eachTag(xml, {
    text: (s) => {
      if (skip.on) return;
      if (grabbing) grabbing(s);
      else if (inText) put(s);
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
          if (!t.selfClosing || !depth) para = {};
          depth++;
          break;
        case 'spacing':
          if (inPPr && !inRPr && !textBoxes && !cells.length) spacingOf(t.attr, spacing);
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
          if (top()) top()!.text = true;
          break;
        case 'anchor':
          floats.push(newShape(!isOn(t.attr('behindDoc') ?? '0')));
          break;
        case 'wrapSquare':
        case 'wrapTight':
        case 'wrapThrough':
        case 'wrapTopAndBottom':
          if (top()) top()!.front = false;
          break;
        case 'wrap': // VML
          if (top() && t.attr('type') && t.attr('type') !== 'none') top()!.front = false;
          break;
        case 'positionV':
          if (top()) (top()!.from = t.attr('relativeFrom') ?? ''), (inV = true);
          break;
        case 'positionH':
          if (top()) (top()!.hFrom = t.attr('relativeFrom') ?? ''), (inV = false);
          break;
        case 'posOffset': {
          const f = top();
          const v = inV;
          if (f)
            grabbing = (x) => {
              const n = Number(x) / EMU;
              if (Number.isFinite(n)) v ? (f.offset = n) : (f.hOffset = n);
            };
          break;
        }
        case 'align':
          if (top()) grabbing = () => {};
          break;
        case 'extent':
          if (top()) (top()!.width = Number(t.attr('cx')) / EMU || 0), (top()!.height = Number(t.attr('cy')) / EMU || 0);
          else if (!textBoxes && !cells.length) extra = Math.max(extra, Number(t.attr('cy')) / EMU || 0); // a picture in the line
          break;
        case 'solidFill':
        case 'gradFill':
        case 'pattFill':
        case 'blipFill':
          if (top() && !inLine && !textBoxes) top()!.fill = true;
          break;
        case 'noFill':
          if (top() && !inLine && !textBoxes) top()!.noFill = true;
          break;
        case 'alpha':
          if (top() && !inLine && !textBoxes && Number(t.attr('val')) < 75_000) top()!.fill = false;
          break;
        case 'fillRef':
          if (top() && !textBoxes && Number(t.attr('idx')) > 0 && !top()!.noFill) top()!.fill = true;
          break;
        case 'ln':
          inLine = !t.selfClosing;
          break;
        case 'shape':
        case 'rect':
        case 'oval':
        case 'roundrect':
        case 'polyline':
        case 'group': {
          if (!t.name.startsWith('v:')) break;
          const css = new Map((t.attr('style') ?? '').split(';').slice(0, 60).map((x) => [x.slice(0, x.indexOf(':')).trim(), x.slice(x.indexOf(':') + 1).trim()] as const));
          const f = newShape(css.get('position') === 'absolute' && !(Number(css.get('z-index')) < 0) && css.get('visibility') !== 'hidden');
          f.fill = !/^(?:f|false)$/.test(t.attr('filled') ?? '') || t.local === 'group';
          f.from = css.get('mso-position-vertical-relative') ?? 'text';
          if ((css.get('mso-position-vertical') ?? 'absolute') === 'absolute') f.offset = pt(css.get('margin-top') ?? css.get('top') ?? '0');
          f.hFrom = css.get('mso-position-horizontal-relative') === 'page' ? 'page' : css.get('mso-position-horizontal-relative') === 'margin' ? 'margin' : '';
          if ((css.get('mso-position-horizontal') ?? 'absolute') === 'absolute') f.hOffset = pt(css.get('margin-left') ?? css.get('left') ?? '0');
          f.width = pt(css.get('width')) ?? 1000;
          f.height = pt(css.get('height')) ?? 1000;
          if (floats.length && t.local !== 'group') f.front = false; // inside a group, which counts as a whole
          floats.push(f);
          break;
        }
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
          depth = Math.max(0, depth - 1);
          if (!depth && !cells.length && !textBoxes) endPara();
          break;
        case 'posOffset':
        case 'align':
          grabbing = null;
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
        case 'anchor': {
          const f = floats.pop();
          if (f) endShape(f);
          break;
        }
        case 'shape':
        case 'rect':
        case 'oval':
        case 'roundrect':
        case 'polyline':
        case 'group':
          if (t.name.startsWith('v:') && floats.length) endShape(floats.pop()!);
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
          if (!cells.length && !textBoxes) endPara(row?.length || 1);
          break;
        }
      }
    },
  });
  flush();
  for (const c of cells.splice(0)) here.push(c.join('') + '\n'); // a truncated table
  endPara();
  const shown = uncovered(paras, covers, page.width - page.left - page.right);
  hidden += shown.hidden;
  for (const x of shown.text) out.add(x);
  // a shape without text may lie over a text box as well: what is in it cannot be told apart
  if (bare && boxes.join('').trim()) hidden++;
  else for (const x of boxes) out.add(x);
  return { text: out.text(), hidden };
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
  const body = (await zip.xml(main)) ?? '';
  const page = pageOf(body);
  for (const p of parts) {
    const r = docxPart(p === main ? body : ((await zip.xml(p)) ?? ''), styles, maxChars, page, /\/(?:header|footer)\d/.test(p));
    hidden += r.hidden;
    if (r.text && !seen.has(r.text)) {
      seen.add(r.text); // first / even / odd headers repeat
      out.push(r.text);
    }
  }
  return { text: cleanLines(out.join('\n\n')), hidden };
}
