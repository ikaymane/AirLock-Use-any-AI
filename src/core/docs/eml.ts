// Email (.eml). The message as its reader sees it: From / To / Cc / Subject / Date and the text, decoded.
// Raw MIME is not sent: its base64 and quoted-printable bodies hide personal data from anyone reading the
// source, and its routing headers (IP addresses, ids, signatures) say nothing the user asked about.
import { cleanLines, DocError, type DocRead, TextOut } from './zip';
import { htmlText } from './html';

const SHOWN = ['from', 'to', 'cc', 'reply-to', 'subject', 'date'];
const MAX_PARTS = 200;
const MAX_DEPTH = 10;

const latin1 = (b: Uint8Array) => {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 0x8000) out.push(String.fromCharCode(...b.subarray(i, i + 0x8000)));
  return out.join('');
};
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

function decodeBytes(b: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset || 'utf-8').decode(b);
  } catch {
    return new TextDecoder('utf-8').decode(b);
  }
}

function transfer(body: string, how: string): Uint8Array {
  if (how === 'base64') {
    const t = body.replace(/[^A-Za-z0-9+/]/g, '');
    try {
      return bytesOf(atob(t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0)).padEnd(Math.ceil(t.length / 4) * 4, '=')));
    } catch {
      return new Uint8Array();
    }
  }
  if (how === 'quoted-printable')
    return bytesOf(body.replace(/[ \t]{0,20}\r?$/gm, '').replace(/=\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  return bytesOf(body);
}

/** "=?utf-8?B?…?=" in headers. */
const words = (s: string) =>
  s
    .replace(/\?=[ \t\n]{1,10}=\?/g, '?==?')
    .replace(/=\?([\w-]{1,40})\?([BbQq])\?([^?\s]{0,400})\?=/g, (_, cs, how, data) =>
      decodeBytes(/b/i.test(how) ? transfer(data, 'base64') : transfer(data.replace(/_/g, ' '), 'quoted-printable'), cs.toLowerCase()),
    );

function split(part: string): { headers: Map<string, string>; body: string } {
  const m = part.indexOf('\n\n');
  const head = m < 0 ? part : part.slice(0, m);
  const headers = new Map<string, string>();
  let last = '';
  for (const line of head.split('\n').slice(0, 500)) {
    if (/^[ \t]/.test(line) && last) headers.set(last, (headers.get(last) ?? '') + ' ' + line.trim());
    else {
      const c = line.indexOf(':');
      if (c <= 0) continue;
      last = line.slice(0, c).trim().toLowerCase();
      if (headers.has(last)) last = ''; // a second "From:" is a spoofing trick
      else headers.set(last, line.slice(c + 1).trim());
    }
  }
  return { headers, body: m < 0 ? '' : part.slice(m + 2) };
}

const param = (value: string, name: string) => new RegExp(`;\\s{0,20}${name}\\s{0,5}=\\s{0,5}(?:"([^"]{0,200})"|([^;\\s]{1,200}))`, 'i').exec(value)?.slice(1).find(Boolean) ?? '';

export function readEml(bytes: Uint8Array, maxChars: number): DocRead {
  const src = latin1(bytes).replace(/\r\n?/g, '\n');
  const top = split(src);
  if (![...SHOWN, 'mime-version', 'received', 'content-type'].some((h) => top.headers.has(h))) throw new DocError('This is not an email file.');
  const out = new TextOut(maxChars);
  let hidden = 0;
  let files = 0;
  for (const h of SHOWN) {
    const v = top.headers.get(h);
    // headers may hold raw UTF-8
    if (v) out.add(`${h[0].toUpperCase()}${h.slice(1)}: ${words(decodeBytes(bytesOf(v), 'utf-8')).replace(/\s+/g, ' ').slice(0, 4000)}\n`);
  }
  out.add('\n');
  let count = 0;
  const walk = (headers: Map<string, string>, body: string, depth: number) => {
    if (++count > MAX_PARTS || depth > MAX_DEPTH) return;
    const type = (headers.get('content-type') ?? 'text/plain').toLowerCase();
    const raw = headers.get('content-type') ?? '';
    if (/attachment/i.test(headers.get('content-disposition') ?? '') || !/^(?:text|multipart)\//.test(type)) {
      if (!/^multipart\//.test(type)) {
        files++;
        return;
      }
    }
    if (/^multipart\//.test(type)) {
      const boundary = param(raw, 'boundary');
      if (!boundary) return;
      const parts = ('\n' + body).split('\n--' + boundary).slice(1).filter((x) => !x.startsWith('--')).map((x) => split(x.replace(/^[ \t]*\n/, '')));
      if (/alternative/.test(type)) {
        const typeOf = (p: { headers: Map<string, string> }) => (p.headers.get('content-type') ?? 'text/plain').toLowerCase();
        const best = parts.find((x) => /^text\/plain/.test(typeOf(x))) ?? parts.find((x) => /^text\/html|^multipart/.test(typeOf(x)));
        if (best) walk(best.headers, best.body, depth + 1);
      } else for (const x of parts) walk(x.headers, x.body, depth + 1);
      return;
    }
    const text = decodeBytes(transfer(body, (headers.get('content-transfer-encoding') ?? '').trim().toLowerCase()), param(raw, 'charset').toLowerCase() || 'utf-8');
    if (/^text\/html/.test(type)) {
      const h = htmlText(text);
      hidden += h.hidden;
      out.add(h.text + '\n');
    } else out.add(text + '\n');
  };
  walk(top.headers, top.body, 0);
  if (files) out.add(`\n[${files} attachment${files === 1 ? '' : 's'} not read]\n`);
  return { text: cleanLines(out.text()), hidden, note: 'email' };
}
