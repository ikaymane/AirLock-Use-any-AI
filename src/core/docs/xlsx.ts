// Excel (.xlsx). Each visible sheet as TSV, so the table detector types its columns from their headers.
// Not read: hidden sheets, rows and columns, cells formatted to show nothing, formulas, comments, links.
import { DocError, type DocRead, TextOut, Zip } from './zip';
import { eachTag, isOn, rgb, sameColour, Skipper, WHITE } from './xml';

const MAX_COLS = 400;

interface CellFormat {
  date: boolean;
  time: boolean;
  blank: boolean; // ";;;" or white on white
  pattern: string;
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
const BUILTIN_TIME = new Set([18, 19, 20, 21, 22, 45, 46, 47]);

function parseFormats(xml: string): CellFormat[] {
  const codes = new Map<number, string>();
  const whiteFont: boolean[] = [];
  const filled: boolean[] = [];
  const out: CellFormat[] = [];
  let where = '';
  eachTag(xml, {
    open(t) {
      if (['fonts', 'fills', 'cellXfs', 'cellStyleXfs', 'dxfs'].includes(t.local)) where = t.local;
      else if (t.local === 'numFmt' && where !== 'dxfs') codes.set(Number(t.attr('numFmtId')), t.attr('formatCode') ?? '');
      else if (where === 'fonts' && t.local === 'font') whiteFont.push(false);
      else if (where === 'fonts' && t.local === 'color') {
        const c = rgb(t.attr('rgb'));
        if ((c && sameColour(c, WHITE)) || (t.attr('theme') === '0' && !t.attr('tint'))) whiteFont[whiteFont.length - 1] = true;
      } else if (where === 'fills' && t.local === 'fill') filled.push(false);
      else if (where === 'fills' && t.local === 'patternFill') filled[filled.length - 1] = !['none', undefined].includes(t.attr('patternType'));
      else if (where === 'fills' && t.local === 'gradientFill') filled[filled.length - 1] = true;
      else if (where === 'cellXfs' && t.local === 'xf') {
        const id = Number(t.attr('numFmtId') ?? 0);
        const code = codes.get(id) ?? '';
        // quoted text, escaped characters and [colours] are not date letters
        const bare = code.slice(0, 300).replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '');
        const date = BUILTIN_DATE.has(id) || /[dy]/i.test(bare);
        const time = BUILTIN_TIME.has(id) || /[hs]/i.test(bare);
        out.push({ date, time, pattern: bare, blank: /^;;;?$/.test(code.trim()) || (!!whiteFont[Number(t.attr('fontId') ?? 0)] && !filled[Number(t.attr('fillId') ?? 0)]) });
      }
    },
  });
  return out;
}

const two = (n: number) => String(n).padStart(2, '0');

function showDate(serial: number, f: CellFormat, base1904: boolean): string {
  const days = serial + (base1904 ? 1462 : 0);
  const ms = Math.round((days - 25569) * 86_400_000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime()) || days < 0) return String(serial);
  const date = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  return f.date && f.time && serial % 1 ? `${date} ${time}` : f.date ? date : time;
}

/** "1.23E+15" -> "1230000000000000"; a phone kept by its format ("0#########") gets its zeros back. */
function showNumber(v: string, f: CellFormat | undefined): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  let s = Number.isInteger(n) && Math.abs(n) < 1e21 ? BigInt(Math.abs(n) > 2 ** 53 ? Math.trunc(n) : n).toString() : v;
  const digits = (f?.pattern.split(';')[0].match(/[0#?]/g) ?? []).join('');
  if (/^0/.test(digits) && /^\d+$/.test(s) && !f!.pattern.includes('.') && !f!.pattern.includes('%')) {
    const zeros = (f!.pattern.split(';')[0].match(/0/g) ?? []).length;
    s = s.padStart(Math.min(zeros, 30), '0');
  }
  return s;
}

function column(ref: string | undefined): number {
  let n = 0;
  for (const c of ref ?? '') {
    const k = c.charCodeAt(0) - 64;
    if (k < 1 || k > 26) break;
    n = n * 26 + k;
  }
  return n - 1;
}

/** Shared strings, without the phonetic guides. */
function parseStrings(xml: string): string[] {
  const out: string[] = [];
  const skip = new Skipper();
  let cur: string[] | null = null;
  let inT = false;
  eachTag(xml, {
    open(t) {
      if (skip.on) return skip.open(t.name);
      if (t.local === 'rPh') skip.start(t.name);
      else if (t.local === 'si') cur = [];
      else if (t.local === 't') inT = true;
    },
    close(t) {
      if (skip.on) return skip.close(t.name);
      if (t.local === 'si') {
        out.push((cur ?? []).join(''));
        cur = null;
      } else if (t.local === 't') inT = false;
    },
    text: (s) => {
      if (inT && !skip.on) cur?.push(s);
    },
  });
  return out;
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function sheetText(xml: string, strings: string[], formats: CellFormat[], base1904: boolean, out: TextOut): number {
  const hiddenCols: [number, number][] = [];
  let hidden = 0;
  let row: string[] = [];
  let rowHidden = false;
  let cell: { col: number; type: string; format: CellFormat | undefined; v: string[] } | null = null;
  let inV = false;
  const skip = new Skipper();
  eachTag(xml, {
    open(t) {
      if (skip.on) return skip.open(t.name);
      switch (t.local) {
        case 'rPh':
          return skip.start(t.name);
        case 'col':
          if (t.attr('hidden') && isOn(t.attr('hidden'))) hiddenCols.push([Number(t.attr('min')) - 1, Number(t.attr('max')) - 1]);
          break;
        case 'row':
          row = [];
          rowHidden = !!t.attr('hidden') && isOn(t.attr('hidden'));
          break;
        case 'c': {
          const at = column(t.attr('r'));
          cell = { col: at >= 0 ? at : row.length, type: t.attr('t') ?? 'n', format: formats[Number(t.attr('s') ?? -1)], v: [] };
          break;
        }
        case 'v':
        case 't':
          inV = true;
          break;
      }
    },
    text: (s) => {
      if (inV && !skip.on) cell?.v.push(s);
    },
    close(t) {
      if (skip.on) return skip.close(t.name);
      if (t.local === 'v' || t.local === 't') inV = false;
      else if (t.local === 'c' && cell) {
        const c = cell;
        cell = null;
        const raw = c.v.join('');
        if (!raw) return;
        if (c.format?.blank || rowHidden || hiddenCols.some(([a, b]) => c.col >= a && c.col <= b)) {
          hidden++;
          return;
        }
        if (c.col >= MAX_COLS) throw new DocError(`This sheet is too wide: up to ${MAX_COLS} columns are read on this device.`);
        const value =
          c.type === 's' ? (strings[Number(raw)] ?? '')
          : c.type === 'b' ? (raw === '1' ? 'TRUE' : 'FALSE')
          : c.type === 'n' ? ((c.format?.date || c.format?.time) && raw.trim() !== '' && Number.isFinite(Number(raw)) ? showDate(Number(raw), c.format, base1904) : showNumber(raw, c.format))
          : raw;
        while (row.length < c.col) row.push('');
        row[c.col] = oneLine(value);
      } else if (t.local === 'row' && row.some(Boolean)) {
        out.add(row.join('\t') + '\n');
        row = [];
      }
    },
  });
  return hidden;
}

export async function readXlsx(bytes: Uint8Array, maxChars: number): Promise<DocRead> {
  const zip = new Zip(bytes);
  const main = [...(await zip.rels('')).values()].find((r) => r.type === 'officeDocument')?.target ?? 'xl/workbook.xml';
  const book = await zip.xml(main);
  if (!book || !main.startsWith('xl/')) throw new DocError('This is not an Excel file.');
  const sheets: { name: string; id: string; hidden: boolean }[] = [];
  let base1904 = false;
  eachTag(book, {
    open(t) {
      if (t.local === 'sheet') sheets.push({ name: t.attr('name') ?? '', id: t.attr('id') ?? '', hidden: /hidden/i.test(t.attr('state') ?? '') });
      else if (t.local === 'workbookPr' && t.attr('date1904')) base1904 = isOn(t.attr('date1904'));
    },
  });
  const rels = await zip.rels(main);
  const strings = parseStrings((await zip.xml('xl/sharedStrings.xml')) ?? '');
  const formats = parseFormats((await zip.xml('xl/styles.xml')) ?? '');
  const out = new TextOut(maxChars);
  let hidden = 0;
  let read = 0;
  for (const s of sheets) {
    const target = rels.get(s.id);
    if (!target || target.type !== 'worksheet') continue;
    if (s.hidden) {
      hidden++;
      continue;
    }
    const xml = await zip.xml(target.target);
    if (!xml) continue;
    if (sheets.length > 1) out.add(`${read ? '\n' : ''}[Sheet: ${oneLine(s.name)}]\n\n`);
    read++;
    hidden += sheetText(xml, strings, formats, base1904, out);
  }
  return { text: out.text(), hidden, note: `${read} sheet${read === 1 ? '' : 's'}` };
}
