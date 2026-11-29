// HTML as its reader sees it (email bodies, .html files): tags dropped, entities decoded, hidden elements left out.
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

const CLASS_HIDING =
  /display\s{0,5}:\s{0,5}none|visibility\s{0,5}:\s{0,5}hidden|font-size\s{0,5}:\s{0,5}[01](?:px|pt|em|%)?\s{0,5}(?:;|!|$)|opacity\s{0,5}:\s{0,5}0(?:\.0{1,4})?\s{0,5}(?:;|!|$)/i;
const CLASS_SHOWING = /(?:^|[;\s])(?:display|visibility|font-size|opacity)\s{0,5}:/i;
const MAX_CSS = 200_000;

/**
 * Classes and ids a style sheet of the page hides (".note { display: none }"). Only plain selectors at the top level:
 * what hides for print or under the mouse is seen by the reader. Colours are not judged here: white text may stand on black.
 */
function hiddenNames(html: string): Set<string> {
  const out = new Set<string>();
  const low = html.toLowerCase();
  let css = '';
  for (let i = low.indexOf('<style'); i !== -1 && css.length < MAX_CSS; ) {
    const a = low.indexOf('>', i);
    const b = a < 0 ? -1 : low.indexOf('</style', a);
    if (b < 0) break;
    const media = /\smedia\s{0,5}=\s{0,5}["']?([^"'>]{0,60})/i.exec(html.slice(i, Math.min(a, i + 300)))?.[1] ?? '';
    if (!media || /\b(?:all|screen)\b/i.test(media)) css += html.slice(a + 1, Math.min(b, a + 1 + MAX_CSS)) + '\n';
    i = low.indexOf('<style', b);
  }
  // comments out, in one pass
  const kept: string[] = [];
  for (let i = 0; i < css.length; ) {
    const a = css.indexOf('/*', i);
    kept.push(css.slice(i, a < 0 ? css.length : a));
    const b = a < 0 ? -1 : css.indexOf('*/', a + 2);
    if (b < 0) break;
    i = b + 2;
  }
  css = kept.join(' ');
  let pos = 0;
  while (pos < css.length) {
    const open = css.indexOf('{', pos);
    if (open === -1) break;
    const head = css.slice(pos, open);
    const selector = head.slice(head.lastIndexOf(';') + 1).trim();
    let end = open + 1;
    for (let depth = 1; end < css.length && depth; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
    const body = css.slice(open + 1, end - 1);
    pos = end;
    if (selector.startsWith('@') || body.includes('{')) continue;
    for (const s of selector.slice(0, 2000).split(',')) {
      const m = /^([A-Za-z][A-Za-z0-9]{0,20})?([.#][A-Za-z_][\w-]{0,80})$/.exec(s.trim());
      if (!m) continue;
      const name = (m[1] ?? '').toLowerCase() + m[2];
      if (CLASS_HIDING.test(body)) out.add(name);
      else if (CLASS_SHOWING.test(body)) out.delete(name);
    }
  }
  return out;
}

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s{0,5}=\\s{0,5}(?:"([^"]{0,2000})"|'([^']{0,2000})'|([^\\s"'>]{1,200}))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
};

export function htmlText(html: string): { text: string; hidden: number } {
  const named = hiddenNames(html);
  const hiddenByName = (name: string, tag: string) => {
    if (!named.size) return false;
    const keys = [...attr(tag, 'class').split(/\s+/).filter(Boolean).map((c) => '.' + c), ...(attr(tag, 'id') ? ['#' + attr(tag, 'id')] : [])];
    return keys.some((k) => named.has(k) || named.has(name + k));
  };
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
      if (/\shidden(?:\s|=|$)/i.test(tag) || (style && HIDING.test(style[1] ?? style[2])) || (hiddenByName(name, tag) && !/display\s{0,5}:\s{0,5}(?!none)[a-z]/i.test(style?.[1] ?? style?.[2] ?? ''))) {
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
