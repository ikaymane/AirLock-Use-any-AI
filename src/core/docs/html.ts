// HTML as its reader sees it (email bodies): tags dropped, entities decoded, hidden elements left out.
// A one-pass scanner, never a DOM: nothing in the page can load or run.
import { decodeEscapes } from '../detect/decode';
import { cleanLines } from './zip';

const BLOCK = new Set('p div br tr li ul ol table h1 h2 h3 h4 h5 h6 section article header footer blockquote pre hr dt dd'.split(' '));
const DROP = new Set('script style head title template noscript svg math iframe object select option textarea'.split(' '));
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const HIDING =
  /display\s{0,5}:\s{0,5}none|visibility\s{0,5}:\s{0,5}hidden|mso-hide\s{0,5}:\s{0,5}all|font-size\s{0,5}:\s{0,5}[01](?:px|pt|em|%)?\s{0,5}(?:;|$)|opacity\s{0,5}:\s{0,5}0(?:\.0{1,4})?\s{0,5}(?:;|$)|(?:^|;)\s{0,5}color\s{0,5}:\s{0,5}(?:#fff(?:fff)?|white)\b(?![^]*background)/i;

const entities = (s: string) => {
  if (!s.includes('&')) return s;
  // only HTML entities: a "%41" or "A" in a mail is text
  return s.replace(/&#?[A-Za-z0-9]{1,10};/g, (m) => decodeEscapes(m)?.text ?? m);
};

export function htmlText(html: string): { text: string; hidden: number } {
  const out: string[] = [];
  let hidden = 0;
  let drop = ''; // element whose content is not text
  let hide = ''; // hidden element, and how deep inside elements of the same name we are
  let depth = 0;
  for (let i = 0; i < html.length; ) {
    const lt = html.indexOf('<', i);
    const raw = html.slice(i, lt < 0 ? html.length : lt);
    if (raw && !drop) {
      if (hide) {
        if (raw.trim()) hidden++;
      } else out.push(entities(raw.replace(/\s+/g, ' ')));
    }
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      if (e < 0) break;
      i = e + 3;
      continue;
    }
    let gt = lt + 1;
    let quote = '';
    for (; gt < html.length; gt++) {
      const c = html[gt];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
    }
    const tag = html.slice(lt + 1, Math.min(gt, lt + 4000));
    i = gt + 1;
    const m = /^(\/?)([A-Za-z][A-Za-z0-9]{0,20})/.exec(tag);
    if (!m) continue;
    const name = m[2].toLowerCase();
    const closing = m[1] === '/';
    if (drop) {
      if (closing && name === drop) drop = '';
      continue;
    }
    if (hide) {
      if (name === hide) depth += closing ? -1 : tag.endsWith('/') ? 0 : 1;
      if (depth <= 0) hide = '';
      continue;
    }
    if (DROP.has(name)) {
      if (!closing && !tag.endsWith('/')) drop = name;
      continue;
    }
    if (!closing && !VOID.has(name) && !tag.endsWith('/')) {
      const style = /\sstyle\s{0,5}=\s{0,5}(?:"([^"]{0,2000})"|'([^']{0,2000})')/i.exec(tag);
      if (/\shidden(?:\s|=|$)/i.test(tag) || (style && HIDING.test(style[1] ?? style[2]))) {
        hide = name;
        depth = 1;
        continue;
      }
    }
    if (name === 'td' || name === 'th') {
      if (closing) out.push('\t');
    } else if (BLOCK.has(name)) out.push('\n');
  }
  const text = out
    .join('')
    .split('\n')
    .map((l) => l.replace(/ +/g, ' ').replace(/^ /, ''))
    .join('\n');
  return { text: cleanLines(text), hidden };
}
