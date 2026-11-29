// OpenDocument (.odt, .ods, .odp): LibreOffice and others. One part, content.xml, holds everything shown.
// Not read: tracked deletions, comments, speaker notes, text a style hides, hidden table rows / columns.
import { type Box, covers, DocError, type DocRead, TextOut, Zip } from './zip';
import { eachTag, rgb, sameColour, Skipper, type Tag, WHITE } from './xml';

const SKIP = new Set(['tracked-changes', 'annotation', 'annotation-end', 'notes', 'forms', 'hidden-text', 'hidden-paragraph', 'desc', 'title', 'ruby-text']);
const MAX_REPEAT = 64;
const MAX_COLS = 1024;

interface Style {
  hidden: boolean;
  opaque?: boolean;
}

/** Styles that hide what they format: display:none, 2 points or less, text the colour of its background. */
function parseStyles(xml: string, into: Map<string, Style>): void {
  let cur: { name: string; ink: string; back: string; page: string; hidden: boolean; opaque: boolean; data: string } | null = null;
  let data: { name: string; parts: number } | null = null; // a number format
  eachTag(xml, {
    open(t) {
      if (t.name.startsWith('number:') && t.local.endsWith('-style') && t.attr('name')) data = { name: t.attr('name')!, parts: 0 };
      else if (data && t.name.startsWith('number:') && !(t.local === 'text' && t.selfClosing)) data.parts++;
      if (t.local === 'style' && t.attr('name')) cur = { name: t.attr('name')!, ink: '', back: '', page: '', hidden: false, opaque: false, data: t.attr('data-style-name') ?? '' };
      if (!cur) return;
      if (t.local === 'text-properties') {
        const size = t.attr('font-size') ?? '';
        if (t.attr('display') === 'none' || (/^[\d.]{1,8}pt$/.test(size) && parseFloat(size) <= 2)) cur.hidden = true;
        cur.ink = t.attr('color') ?? '';
        cur.back = t.attr('background-color') ?? '';
      } else if (/^(?:table-row|table-cell|paragraph|graphic)-properties$/.test(t.local)) {
        cur.page = t.attr('background-color') ?? t.attr('fill-color') ?? cur.page;
        if (t.attr('fill') === 'solid' && !(parseFloat(t.attr('opacity') ?? '100') < 90)) cur.opaque = true;
      } else if (t.local === 'drawing-page-properties' && t.attr('visibility') === 'hidden') cur.hidden = true;
    },
    close(t) {
      if (data && t.name.startsWith('number:') && t.local.endsWith('-style')) {
        if (!data.parts) into.set('format:' + data.name, { hidden: true }); // ";;;": shows nothing
        data = null;
      }
      if (t.local !== 'style' || !cur) return;
      const ink = rgb(cur.ink);
      const back = rgb(cur.back) ?? rgb(cur.page);
      // a black marker with no text colour is a drawn "redaction"
      const marker = !!rgb(cur.back) && sameColour(rgb(cur.back)!, [0, 0, 0]) && (!ink || sameColour(ink, [0, 0, 0]));
      into.set(cur.name, { hidden: cur.hidden || marker || (!!ink && sameColour(ink, back ?? WHITE)) || (!!cur.data && !!into.get('format:' + cur.data)), opaque: cur.opaque });
      cur = null;
    },
  });
}

const cm = (v: string | undefined) => {
  const m = /^(-?[\d.]{1,12})(cm|mm|in|pt|px)?$/.exec(v ?? '');
  return m ? parseFloat(m[1]) * { cm: 1, mm: 0.1, in: 2.54, pt: 2.54 / 72, px: 2.54 / 96 }[(m[2] ?? 'cm') as 'cm'] : NaN;
};

interface Shape {
  text: string[];
  hidden: boolean;
  opaque: boolean;
  box: Box;
}

export function odfText(xml: string, styles: Map<string, Style>, kind: 'text' | 'spreadsheet' | 'presentation', max: number, page = { w: Infinity, h: Infinity }): { text: string; hidden: number; units: number } {
  const out = new TextOut(max);
  const skip = new Skipper();
  const spans: boolean[] = []; // hidden?
  const rows: string[][] = [];
  const cells: { text: string[]; repeat: number; hidden: boolean }[] = [];
  let hidden = 0;
  let units = 0;
  let inPara = 0;
  let boxed = 0; // drawn shapes may have any background: colour then proves nothing
  const isHidden = (name: string | undefined) => !!name && !boxed && kind !== 'presentation' && !!styles.get(name)?.hidden;
  // slides: the text of each shape waits until the whole slide is known (what is drawn over it)
  let shapes: Shape[] = [];
  let shape: Shape | null = null;
  let cols: boolean[] = []; // hidden columns of the table being read
  const put = (s: string) => {
    if (cells.length) cells[cells.length - 1].text.push(s);
    else if (shape) shape.text.push(s);
    else out.add(s);
  };
  const startShape = (t: Tag) => {
    if (kind !== 'presentation' || boxed) return;
    const box = { x: cm(t.attr('x')), y: cm(t.attr('y')), w: cm(t.attr('width')), h: cm(t.attr('height')) };
    const off = box.x >= page.w || box.y >= page.h || box.x + box.w <= 0 || box.y + box.h <= 0;
    shape = { text: [], hidden: off || /^invisible$/i.test(t.attr('layer') ?? ''), opaque: t.local !== 'g' && !!styles.get(t.attr('style-name') ?? '')?.opaque, box };
  };
  const endSlide = () => {
    shapes.forEach((s, i) => {
      const text = s.text.join('').trim();
      if (!text) return;
      if (s.hidden || shapes.slice(i + 1, i + 400).some((o) => o.opaque && covers(o.box, s.box))) hidden++;
      else out.add(text + '\n');
    });
    shapes = [];
  };
  eachTag(xml, {
    open(t) {
      if (skip.on) return skip.open(t.name);
      if (SKIP.has(t.local)) return skip.start(t.name);
      switch (t.local) {
        case 'p':
        case 'h':
          inPara++;
          spans.push(isHidden(t.attr('style-name')));
          break;
        case 'span':
          spans.push(isHidden(t.attr('style-name')));
          break;
        case 's':
          put(' '.repeat(Math.min(MAX_REPEAT, Number(t.attr('c')) || 1)));
          break;
        case 'tab':
          put('\t');
          break;
        case 'line-break':
          put('\n');
          break;
        case 'frame':
        case 'custom-shape':
        case 'g':
          startShape(t);
          boxed++;
          break;
        case 'page':
          if (kind !== 'presentation') break;
          if (styles.get(t.attr('style-name') ?? '')?.hidden) {
            hidden++;
            return skip.start(t.name);
          }
          out.add(`${units++ ? '\n' : ''}[Slide ${units}]\n`);
          break;
        case 'table-column':
          for (let i = 0, n = Math.min(MAX_COLS, Number(t.attr('number-columns-repeated')) || 1); i < n && cols.length < MAX_COLS; i++) cols.push(/collapse|filter/.test(t.attr('visibility') ?? ''));
          break;
        case 'table':
          cols = [];
          if (kind === 'spreadsheet') {
            if (isTableHidden(styles, t.attr('style-name'))) {
              hidden++;
              return skip.start(t.name);
            }
            out.add(`${units++ ? '\n' : ''}[Sheet: ${(t.attr('name') ?? '').replace(/\s+/g, ' ')}]\n\n`);
          }
          break;
        case 'table-row':
          if (/collapse|filter/.test(t.attr('visibility') ?? '')) {
            hidden++;
            return skip.start(t.name);
          }
          rows.push([]);
          break;
        case 'table-cell':
        case 'covered-table-cell':
          cells.push({ text: [], repeat: Math.min(MAX_REPEAT, Number(t.attr('number-columns-repeated')) || 1), hidden: kind === 'spreadsheet' && isHidden(t.attr('style-name')) });
          break;
      }
    },
    text(s) {
      if (skip.on || !inPara) return;
      if (spans.some(Boolean)) {
        if (s.trim()) hidden++;
      } else put(s.replace(/\s+/g, ' '));
    },
    close(t) {
      if (skip.on) return skip.close(t.name);
      switch (t.local) {
        case 'p':
        case 'h':
          inPara = Math.max(0, inPara - 1);
          spans.pop();
          put('\n');
          break;
        case 'span':
          spans.pop();
          break;
        case 'frame':
        case 'custom-shape':
        case 'g':
          boxed = Math.max(0, boxed - 1);
          if (!boxed && shape) {
            shapes.push(shape);
            shape = null;
          }
          break;
        case 'page':
          endSlide();
          break;
        case 'table-cell':
        case 'covered-table-cell': {
          const c = cells.pop();
          if (!c || !rows.length) break;
          let text = c.text.join('').replace(/\s+/g, ' ').trim();
          if (c.hidden && text) {
            hidden++;
            text = '';
          }
          for (let i = 0; i < c.repeat; i++) {
            const r = rows[rows.length - 1];
            const gone = !!text && kind === 'spreadsheet' && cols[r.length];
            if (gone) hidden++;
            r.push(gone ? '' : text);
          }
          break;
        }
        case 'table-row': {
          const r = rows.pop();
          if (!r?.some(Boolean)) break;
          while (r.length && !r[r.length - 1]) r.pop();
          put(r.join('\t') + '\n');
          break;
        }
      }
    },
  });
  endSlide();
  return { text: out.text(), hidden, units };
}

const isTableHidden = (styles: Map<string, Style>, name: string | undefined) => !!name && !!styles.get('table:' + name)?.hidden;

export async function readOdf(bytes: Uint8Array, maxChars: number): Promise<DocRead> {
  const zip = new Zip(bytes);
  if (/encryption-data/.test((await zip.xml('META-INF/manifest.xml')) ?? '')) throw new DocError('This file is password-protected.');
  const xml = await zip.xml('content.xml');
  const kind = /<office:(text|spreadsheet|presentation)[\s>]/.exec((xml ?? '').slice(0))?.[1] as 'text' | 'spreadsheet' | 'presentation' | undefined;
  if (!xml || !kind) throw new DocError('This is not an OpenDocument file.');
  const styles = new Map<string, Style>();
  const common = (await zip.xml('styles.xml')) ?? '';
  parseStyles(common, styles);
  parseStyles(xml, styles);
  // sheets are hidden by a table style: <style:table-properties table:display="false">
  let cur = '';
  eachTag(xml, {
    open(t) {
      if (t.local === 'style') cur = t.attr('name') ?? '';
      else if (t.local === 'table-properties' && t.attr('display') === 'false') styles.set('table:' + cur, { hidden: true });
    },
  });
  const page = { w: Infinity, h: Infinity };
  // headers and footers live in the master pages of styles.xml
  const edge: string[] = [];
  let inEdge = 0;
  eachTag(common, {
    open(t) {
      if (t.local === 'page-layout-properties' && page.w === Infinity) {
        page.w = cm(t.attr('page-width')) || Infinity;
        page.h = cm(t.attr('page-height')) || Infinity;
      }
      if (/^(?:header|footer)(?:-first|-left)?$/.test(t.local) && t.name.startsWith('style:') && !t.selfClosing && t.attr('display') !== 'false') inEdge++;
      else if (inEdge && t.local === 'p') edge.push('\n');
      else if (inEdge && (t.local === 's' || t.local === 'tab')) edge.push(' ');
    },
    text: (x) => {
      if (inEdge) edge.push(x);
    },
    close(t) {
      if (/^(?:header|footer)(?:-first|-left)?$/.test(t.local) && t.name.startsWith('style:') && inEdge) inEdge--;
    },
  });
  const r = odfText(xml, styles, kind, maxChars, page);
  if (kind === 'text' && edge.join('').trim()) r.text = `${[...new Set(edge.join('').split('\n').map((l) => l.trim()).filter(Boolean))].join('\n')}\n\n${r.text}`.slice(0, maxChars);
  const unit = kind === 'spreadsheet' ? 'sheet' : 'slide';
  return { text: r.text, hidden: r.hidden, ...(kind === 'text' ? {} : { note: `${r.units} ${unit}${r.units === 1 ? '' : 's'}` }) };
}
