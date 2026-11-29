// PowerPoint (.pptx). The text each slide shows, in slide order; tables as TSV.
// Not read: hidden slides, hidden or off-slide shapes, text too small to see, speaker notes, comments.
import { covers, DocError, type DocRead, TextOut, Zip } from './zip';
import { eachTag, isOn, Skipper } from './xml';

const SHAPES = new Set(['sp', 'pic', 'graphicFrame', 'cxnSp', 'grpSp']);

interface Shape {
  name: string;
  text: string[];
  hidden: boolean;
  opaque: boolean;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/** Text of one slide; `size` is the slide's width and height (EMU). */
export function slideText(xml: string, size: { w: number; h: number }): { text: string; hidden: number } {
  const done: Shape[] = [];
  let inShapeProps = false;
  let inLine = false;
  const stack: Shape[] = [];
  const skip = new Skipper();
  let hidden = 0;
  let inT = false;
  let tiny = false;
  let noFill = false;
  let cell: string[] | null = null;
  let row: string[] = [];
  const put = (s: string) => {
    if (cell) cell.push(s);
    else if (stack.length) stack[stack.length - 1].text.push(s);
  };
  eachTag(xml, {
    open(t) {
      if (skip.on) return skip.open(t.name);
      if (t.local === 'Fallback') return skip.start(t.name);
      if (SHAPES.has(t.local)) {
        noFill = false;
        stack.push({ name: t.name, text: [], hidden: false, opaque: false });
        return;
      }
      const s = stack[stack.length - 1];
      switch (t.local) {
        case 'cNvPr':
          if (s && t.attr('hidden') && isOn(t.attr('hidden'))) s.hidden = true;
          break;
        case 'off':
          // a shape inside a group has its own coordinates: only top-level ones are placed on the slide
          if (s && stack.length === 1 && s.x === undefined) (s.x = Number(t.attr('x'))), (s.y = Number(t.attr('y')));
          break;
        case 'ext':
          if (s && stack.length === 1 && s.w === undefined && t.attr('cx')) (s.w = Number(t.attr('cx'))), (s.h = Number(t.attr('cy')));
          break;
        case 'spPr':
          inShapeProps = !t.selfClosing;
          break;
        case 'ln':
          inLine = !t.selfClosing;
          break;
        case 'solidFill':
        case 'gradFill':
        case 'blipFill':
        case 'pattFill':
          if (s && inShapeProps && !inLine && !cell) s.opaque = true;
          break;
        case 'noFill':
          if (s && inShapeProps && !inLine) noFill = true;
          break;
        case 'alpha':
          if (s && inShapeProps && !inLine && Number(t.attr('val')) < 90_000) s.opaque = false;
          break;
        case 'fillRef':
          if (s && Number(t.attr('idx')) > 0 && !noFill) s.opaque = true;
          break;
        case 'r':
          tiny = false;
          break;
        case 'rPr':
          if (t.attr('sz') && Number(t.attr('sz')) <= 200) tiny = true;
          break;
        case 't':
          inT = true;
          break;
        case 'br':
          put('\n');
          break;
        case 'tr':
          row = [];
          break;
        case 'tc':
          cell = [];
          break;
      }
    },
    text(s) {
      if (!inT || skip.on) return;
      if (tiny && s.trim()) hidden++;
      else put(s);
    },
    close(t) {
      if (skip.on) return skip.close(t.name);
      switch (t.local) {
        case 't':
          inT = false;
          break;
        case 'spPr':
          inShapeProps = false;
          break;
        case 'ln':
          inLine = false;
          break;
        case 'p':
          put(cell ? ' ' : '\n');
          break;
        case 'tc':
          row.push((cell ?? []).join('').replace(/\s+/g, ' ').trim());
          cell = null;
          break;
        case 'tr':
          if (row.some(Boolean)) put(row.join('\t') + '\n');
          row = [];
          break;
        default: {
          const s = stack[stack.length - 1];
          if (!s || s.name !== t.name || !SHAPES.has(t.local)) break;
          stack.pop();
          const off =
            size.w > 0 && s.x !== undefined && s.w !== undefined && (s.x >= size.w || s.y! >= size.h || s.x + s.w <= 0 || s.y! + s.h! <= 0);
          const text = s.text.join('').trim();
          if (s.hidden || off) {
            if (text) hidden++;
          } else if (stack.length) {
            if (text) stack[stack.length - 1].text.push(text + '\n');
          } else done.push({ ...s, text: [text] });
        }
      }
    },
  });
  // later shapes are drawn over earlier ones
  const box = (s: Shape) => (s.x !== undefined && s.w ? { x: s.x, y: s.y!, w: s.w, h: s.h! } : null);
  const shown = done.filter((s, i) => {
    if (!s.text[0]) return false;
    const b = box(s);
    const under = !!b && done.slice(i + 1, i + 400).some((o) => o.opaque && box(o) && covers(box(o)!, b));
    if (under) hidden++;
    return !under;
  });
  return { text: shown.map((s) => s.text[0] + '\n').join(''), hidden };
}

export async function readPptx(bytes: Uint8Array, maxChars: number): Promise<DocRead> {
  const zip = new Zip(bytes);
  const main = [...(await zip.rels('')).values()].find((r) => r.type === 'officeDocument')?.target ?? 'ppt/presentation.xml';
  const deck = await zip.xml(main);
  if (!deck || !main.startsWith('ppt/')) throw new DocError('This is not a PowerPoint file.');
  const ids: string[] = [];
  const size = { w: 0, h: 0 };
  eachTag(deck, {
    open(t) {
      if (t.local === 'sldId') ids.push(t.attr('id') ?? '');
      else if (t.local === 'sldSz') (size.w = Number(t.attr('cx')) || 0), (size.h = Number(t.attr('cy')) || 0);
    },
  });
  // <p:sldId id="256" r:id="rId2">: both attributes are called "id"; the relationship one starts with "rId"
  const order = [...deck.matchAll(/<(?:\w{1,10}:)?sldId\s[^>]{0,300}?:id="([^"]{1,60})"/g)].map((m) => m[1]);
  const rels = await zip.rels(main);
  const out = new TextOut(maxChars);
  let hidden = 0;
  let n = 0;
  for (const id of order.length ? order : ids) {
    const rel = rels.get(id);
    if (!rel || rel.type !== 'slide') continue;
    const xml = await zip.xml(rel.target);
    if (!xml) continue;
    let shown = true;
    eachTag(xml.slice(0, 4000), {
      open(t) {
        if (t.local === 'sld' && t.attr('show') !== undefined) shown = isOn(t.attr('show'));
      },
    });
    if (!shown) {
      hidden++;
      continue;
    }
    n++;
    const s = slideText(xml, size);
    hidden += s.hidden;
    if (s.text.trim()) out.add(`${n > 1 ? '\n' : ''}[Slide ${n}]\n${s.text}`);
  }
  return { text: out.text(), hidden, note: `${n} slide${n === 1 ? '' : 's'}` };
}
