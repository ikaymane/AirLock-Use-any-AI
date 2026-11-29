// Rich Text (.rtf). One forward pass over control words, groups on an explicit stack; embedded objects,
// pictures and every destination that is not body text are skipped, nothing is executed or decoded.
// Not read: hidden text (\v), deleted changes, text of 2 points or less, white text without a background.
import { type Cover, type Para, uncovered } from './cover';
import { cleanLines, DocError, type DocRead, TextOut } from './zip';
import { sameColour, WHITE } from './xml';

const DROP = new Set(
  ('fonttbl colortbl stylesheet info pict object objdata nonshppict themedata colorschememapping datastore latentstyles listtable listoverridetable rsidtbl generator xmlnstbl ' +
    'fldinst filetbl revtbl annotation atnid atnauthor atnref atndate atrfstart atrfend bkmkstart bkmkend private template operator author title subject keywords comment doccomm company manager ' +
    'mmathPr wgrffmtfilter pgdsctbl userprops passwordhash blipuid picprop falt panose listtext pntext xe tc rxe').split(' '),
);
const CP: Record<number, string> = { 437: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8' };

interface State {
  drop: boolean;
  hidden: boolean;
  tiny: boolean;
  colour: number;
  back: number; // colour of the highlight or shading, 0 for none
  marker: boolean; // that colour is a highlight, drawn over the text's own background
  shaded: boolean; // somewhere a background this reader does not follow
  uc: number;
}

export function rtfText(src: string, max: number): { text: string; hidden: number } {
  if (!/^\s{0,10}\{\\rtf/.test(src.slice(0, 40))) throw new DocError('This is not an RTF file.');
  const out = new TextOut(max);
  const paras: Para[] = [];
  const covers: Cover[] = [];
  let here: string[] = [];
  let chars = 0;
  const endPara = () => {
    paras.push({ text: here.join('') + '\n' });
    here = [];
  };
  // a shape being read: {\shp{\*\shpinst\shptop…\shpwr3\shpfblwtxt0…{\sp{\sn fFilled}{\sv 0}}…}}
  let shp: { depth: number; top: number; bottom: number; left: number; right: number; wrap: number; below: boolean; by: string; props: Map<string, string>; sn: string; at: number } | null = null;
  let grab: 'sn' | 'sv' | '' = '';
  const endShape = () => {
    const s = shp!;
    shp = null;
    const prop = (k: string) => s.props.get(k)?.trim();
    const height = (s.bottom - s.top) / 20;
    const front = (s.wrap === 3 || s.wrap === 5) && !s.below && prop('fBehindDocument') !== '1' && prop('fHidden') !== '1';
    const opaque = prop('fFilled') !== '0' && !(Number(prop('fillOpacity') ?? 65536) < 49_152);
    const by = { '0': 'margin', '1': 'page', '2': 'para', '3': 'para' }[prop('posrelv') ?? ''] ?? s.by;
    // a straight line (type 20) or a connector (32) hides nothing
    if (front && opaque && !/^(?:20|32)$/.test(prop('shapeType') ?? '')) covers.push({ at: s.at, top: by === 'para' && (prop('posv') ?? '0') === '0' ? s.top / 20 : null, height });
  };
  const stack: State[] = [];
  let st: State = { drop: false, hidden: false, tiny: false, colour: 0, back: 0, marker: false, shaded: false, uc: 1 };
  let decoder = new TextDecoder('windows-1252');
  const colours: ([number, number, number] | null)[] = [];
  let table: [number, number, number] | null = null; // colour being read in \colortbl
  let inColours = -1;
  let bytes: number[] = [];
  let skipChars = 0; // fallback characters after \u
  let hidden = 0;
  let wasHidden = false;

  const isHidden = () => {
    if (st.hidden || st.tiny) return true;
    const ink = colours[st.colour] ?? null;
    const back = colours[st.back] ?? null;
    if (back && st.back) return ink ? sameColour(ink, back) : st.marker && sameColour(back, [0, 0, 0]);
    return !st.shaded && !!ink && sameColour(ink, WHITE);
  };
  const raw = (s: string) => {
    if (st.drop || !s) return;
    if (isHidden()) {
      if (!wasHidden && s.trim()) hidden++;
      wasHidden = wasHidden || !!s.trim();
      return;
    }
    wasHidden = false;
    chars += s.length;
    if (chars > max) out.add(s.repeat(Math.ceil(max / s.length) + 1)); // over the limit: throws
    here.push(s);
  };
  const flushBytes = () => {
    if (!bytes.length) return;
    const b = bytes;
    bytes = [];
    raw(decoder.decode(Uint8Array.from(b)));
  };

  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '\\') {
      const n = src[i + 1];
      if (n === "'") {
        const h = parseInt(src.slice(i + 2, i + 4), 16);
        i += 4;
        if (skipChars > 0) skipChars--;
        else if (Number.isFinite(h)) bytes.push(h);
        continue;
      }
      flushBytes();
      if (n === undefined) break;
      if (!/[A-Za-z]/.test(n)) {
        i += 2;
        if (n === '\\' || n === '{' || n === '}') skipChars > 0 ? skipChars-- : raw(n);
        else if (n === '~') raw(' ');
        else if (n === '_') raw('-');
        else if (n === '\n' || n === '\r') raw('\n');
        else if (n === '*') st.drop = true; // an optional destination: not body text
        continue;
      }
      let j = i + 1;
      while (j < src.length && j - i < 34 && /[A-Za-z]/.test(src[j])) j++;
      const word = src.slice(i + 1, j);
      let k = j;
      if (src[k] === '-') k++;
      while (k < src.length && k - j < 12 && src[k] >= '0' && src[k] <= '9') k++;
      const num = k > j && src[k - 1] !== '-' ? parseInt(src.slice(j, k), 10) : null;
      if (num === null) k = j;
      i = src[k] === ' ' ? k + 1 : k;
      const on = num !== 0;
      switch (word) {
        case 'par':
        case 'sect':
        case 'page':
        case 'row':
          if (!st.drop) endPara();
          break;
        case 'line':
          raw('\n');
          break;
        case 'shpinst':
          shp = { depth: stack.length, top: 0, bottom: 0, left: 0, right: 0, wrap: 0, below: false, by: 'para', props: new Map(), sn: '', at: paras.length };
          st.drop = true;
          break;
        case 'shptop':
          if (shp) shp.top = num ?? 0;
          break;
        case 'shpbottom':
          if (shp) shp.bottom = num ?? 0;
          break;
        case 'shpwr':
          if (shp) shp.wrap = num ?? 0;
          break;
        case 'shpfblwtxt':
          if (shp) shp.below = num === 1;
          break;
        case 'shpbypage':
        case 'shpbymargin':
          if (shp) shp.by = word.slice(5);
          break;
        case 'sn':
        case 'sv':
          st.drop = true;
          if (shp) (grab = word), word === 'sn' ? (shp.sn = '') : shp.props.size < 400 && shp.props.set(shp.sn.trim(), '');
          break;
        case 'tab':
        case 'cell':
          raw('\t');
          break;
        case 'emdash':
        case 'endash':
          raw('-');
          break;
        case 'lquote':
        case 'rquote':
          raw("'");
          break;
        case 'ldblquote':
        case 'rdblquote':
          raw('"');
          break;
        case 'u':
          if (num !== null) {
            const u = num < 0 ? num + 65536 : num;
            raw(String.fromCharCode(u & 0xffff));
            skipChars = st.uc;
          }
          break;
        case 'uc':
          st.uc = Math.min(8, Math.max(0, num ?? 1));
          break;
        case 'v':
        case 'deleted':
          st.hidden = on;
          break;
        case 'plain':
          st = { ...st, hidden: false, tiny: false, colour: 0, back: 0, marker: false };
          break;
        case 'fs':
          st.tiny = (num ?? 24) <= 4;
          break;
        case 'cf':
          st.colour = num ?? 0;
          break;
        case 'highlight':
        case 'cb':
        case 'chcbpat':
          st.back = num ?? 0;
          st.marker = word !== 'chcbpat' && !!num;
          break;
        case 'cbpat':
          st.shaded = !!num;
          break;
        case 'trowd':
        case 'clcbpat':
          st.shaded = true; // table cells may be shaded
          break;
        case 'ansicpg':
          if (num !== null)
            try {
              decoder = new TextDecoder(CP[num] ?? `windows-${num}`);
            } catch {
              // unknown code page: Windows-1252 stays
            }
          break;
        case 'bin':
          i += Math.max(0, num ?? 0); // raw bytes of a picture or an object
          break;
        case 'colortbl':
          st.drop = true;
          inColours = stack.length;
          break;
        case 'red':
        case 'green':
        case 'blue':
          if (inColours >= 0) {
            table ??= [0, 0, 0];
            table[word === 'red' ? 0 : word === 'green' ? 1 : 2] = Math.min(255, num ?? 0);
          }
          break;
        default:
          if (DROP.has(word)) st.drop = true;
      }
      continue;
    }
    flushBytes();
    if (c === '{') {
      if (stack.length > 10_000) throw new DocError('This file is damaged and could not be read.');
      stack.push({ ...st });
      skipChars = 0;
      i++;
    } else if (c === '}') {
      if (stack.length === inColours) inColours = -1;
      grab = '';
      if (shp && stack.length === shp.depth) endShape();
      st = stack.pop() ?? st;
      skipChars = 0;
      i++;
    } else if (c === '\r' || c === '\n') i++;
    else {
      // plain text up to the next special character
      let j = i;
      while (j < src.length && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}' && src[j] !== '\r' && src[j] !== '\n') j++;
      let s = src.slice(i, j);
      i = j;
      if (inColours >= 0) {
        for (const ch of s)
          if (ch === ';' && colours.length < 1000) {
            colours.push(table);
            table = null;
          }
        continue;
      }
      if (skipChars) {
        const n = Math.min(skipChars, s.length);
        s = s.slice(n);
        skipChars -= n;
      }
      if (shp && grab && s.length < 400) {
        if (grab === 'sn') shp.sn += s;
        else if (shp.props.has(shp.sn.trim())) shp.props.set(shp.sn.trim(), shp.props.get(shp.sn.trim()) + s);
      }
      raw(s);
    }
  }
  flushBytes();
  endPara();
  const shown = uncovered(paras, covers);
  hidden += shown.hidden;
  for (const x of shown.text) out.add(x);
  return { text: cleanLines(out.text()), hidden };
}

export function readRtf(bytes: Uint8Array, maxChars: number): DocRead {
  // RTF is ASCII with escapes; stray 8-bit bytes are Windows-1252
  return rtfText(new TextDecoder('windows-1252').decode(bytes), maxChars);
}
