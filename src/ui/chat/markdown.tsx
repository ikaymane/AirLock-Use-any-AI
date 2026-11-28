// Safe markdown for ChatLock answers. Safe by construction, not by sanitizing:
// - parses the SEALED answer and restores real values only inside text nodes; a link's address
//   is never restored, so `[x](https://evil/?d=<fake>)` can only ever carry the fake;
// - builds React elements (escaped by React); there is no HTML sink anywhere in this file;
// - images are never loaded (`![alt](url)` renders as "[image: alt]"), only http(s) links exist,
//   and links stay inert text until the answer is complete and checked;
// - every search is bounded, so a hostile answer ('*' x 100k) renders in linear time.
import { Fragment, type ReactNode, useState } from 'react';

export interface MarkdownProps {
  /** The sealed answer (or the safe prefix of it while streaming). */
  source: string;
  /** Sealed -> real, for text the user reads. */
  restore: (text: string) => string;
  /** False while streaming: links render as plain text until the answer is complete. */
  linksLive: boolean;
  /** The sealed prompt that was sent: links not in it were added by the AI and get flagged. */
  sentText?: string;
  onCopyCode?: (code: string) => void;
}

const WINDOW = 2000; // max distance searched for a closing delimiter
const MAX_DEPTH = 4;

export function Markdown(p: MarkdownProps) {
  const ctx = { ...p, key: 0 };
  return <div className="md">{blocks(p.source.replace(/\r\n?/g, '\n'), ctx, 0)}</div>;
}

type Ctx = MarkdownProps & { key: number };
const k = (c: Ctx) => c.key++;

// ---------------------------------------------------------------- blocks
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const lead = (l: string) => l.length - l.trimStart().length;
const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const splitRow = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

function blocks(text: string, c: Ctx, depth: number): ReactNode[] {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    // fenced code (an unterminated fence runs to the end: that's how it streams in)
    const fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(<CodeBlock key={k(c)} lang={fence[2]} code={c.restore(body.join('\n'))} onCopy={c.onCopyCode} />);
      continue;
    }
    const h = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const Tag = `h${Math.min(6, h[1].length + 1)}` as 'h2';
      out.push(<Tag key={k(c)}>{inline(h[2], c, 0)}</Tag>);
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={k(c)} />);
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line) && depth < MAX_DEPTH) {
      const q: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) q.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      out.push(<blockquote key={k(c)}>{blocks(q.join('\n'), c, depth + 1)}</blockquote>);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
      out.push(
        <div className="md-table" key={k(c)}>
          <table>
            <thead>
              <tr>{head.map((cell, j) => <th key={j}>{inline(cell, c, 0)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{head.map((_, j) => <td key={j}>{inline(r[j] ?? '', c, 0)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const li = line.match(LIST_RE);
    if (li && depth < MAX_DEPTH) {
      const indent = li[1].length;
      const ordered = /\d/.test(li[2]);
      const items: string[][] = [];
      while (i < lines.length) {
        const m = lines[i].match(LIST_RE);
        if (m && m[1].length === indent && /\d/.test(m[2]) === ordered) {
          items.push([m[3]]);
          i++;
        } else if (items.length && lines[i].trim() && lead(lines[i]) > indent) {
          // continuation or nested list: dedent by the item's indent
          items[items.length - 1].push(lines[i].slice(Math.min(indent + 2, lead(lines[i]))));
          i++;
        } else break;
      }
      const start = ordered ? parseInt(li[2], 10) : undefined;
      const children = items.map((it, j) => (
        <li key={j}>{it.length === 1 ? inline(it[0], c, 0) : [<Fragment key="h">{inline(it[0], c, 0)}</Fragment>, ...blocks(it.slice(1).join('\n'), c, depth + 1)]}</li>
      ));
      out.push(ordered ? <ol key={k(c)} start={start}>{children}</ol> : <ul key={k(c)}>{children}</ul>);
      continue;
    }
    // paragraph: until a blank line or the start of another block
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
      !/^\s{0,3}(#{1,6})\s/.test(lines[i]) &&
      !/^\s{0,3}>/.test(lines[i]) &&
      !(para.length && LIST_RE.test(lines[i]))
    )
      para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]); // safety: always progress
    out.push(<p key={k(c)}>{inline(para.join('\n'), c, 0)}</p>);
  }
  return out;
}

// ---------------------------------------------------------------- inline
const AUTOLINK = /https?:\/\/[^\s<>()"'`]+/y;

function inline(text: string, c: Ctx, depth: number): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = '';
  const flush = () => {
    if (buf) out.push(...withBreaks(c.restore(buf), c));
    buf = '';
  };
  // Next occurrence of a delimiter, remembered per delimiter: searches only ever move forward, so
  // '['.repeat(1e5) or '*'.repeat(1e5) stays linear instead of rescanning the text each time.
  const seen = new Map<string, { from: number; at: number }>();
  const closer = (delim: string, from: number) => {
    const s = seen.get(delim);
    let at: number;
    if (s && s.from <= from && (s.at === -1 || from <= s.at)) at = s.at;
    else seen.set(delim, { from, at: (at = text.indexOf(delim, from)) });
    return at !== -1 && at - from <= WINDOW ? at : -1;
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    // inline code
    if (ch === '`') {
      const run = text.slice(i).match(/^`+/)![0];
      const j = closer(run, i + run.length);
      if (j !== -1) {
        flush();
        out.push(<code key={k(c)}>{c.restore(text.slice(i + run.length, j).trim())}</code>);
        i = j + run.length;
        continue;
      }
      buf += run;
      i += run.length;
      continue;
    }
    // images: never loaded, never linked
    if (ch === '!' && text[i + 1] === '[') {
      const end = closer(']', i + 2);
      if (end !== -1 && text[end + 1] === '(') {
        const close = closer(')', end + 2);
        if (close !== -1) {
          flush();
          out.push(<span key={k(c)} className="md-img">[image: {c.restore(text.slice(i + 2, end)) || 'no description'}]</span>);
          i = close + 1;
          continue;
        }
      }
    }
    // links [text](url)
    if (ch === '[') {
      const end = closer(']', i + 1);
      if (end !== -1 && text[end + 1] === '(') {
        const close = closer(')', end + 2);
        if (close !== -1) {
          flush();
          const label = text.slice(i + 1, end);
          const url = text.slice(end + 2, close).trim().replace(/^<|>$/g, '').split(/\s+/)[0];
          out.push(link(url, depth < MAX_DEPTH ? inline(label, c, depth + 1) : c.restore(label), c));
          i = close + 1;
          continue;
        }
      }
    }
    // bare links
    if ((ch === 'h' || ch === 'H') && (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]))) {
      AUTOLINK.lastIndex = i;
      const m = AUTOLINK.exec(text);
      if (m) {
        const url = m[0].replace(/[.,;:!?]+$/, '');
        flush();
        out.push(link(url, url, c));
        i += url.length;
        continue;
      }
    }
    // **bold** / __bold__ / *italic* / _italic_ / ~~strike~~
    if ((ch === '*' || ch === '_' || ch === '~') && depth < MAX_DEPTH) {
      const two = text.slice(i, i + 2);
      const isDouble = two === ch + ch;
      const delim = isDouble ? two : ch;
      const prevWord = i > 0 && /[\p{L}\p{N}]/u.test(text[i - 1]);
      // a single * or _ right after a letter/digit is maths or snake_case (2*3*4, my_var), not emphasis
      const opens = !/\s/.test(text[i + delim.length] ?? ' ') && !(prevWord && !isDouble) && !(ch === '_' && prevWord) && (ch !== '~' || isDouble);
      if (opens) {
        const j = closer(delim, i + delim.length + 1);
        if (j !== -1 && !/\s/.test(text[j - 1]) && !(ch === '_' && /[\p{L}\p{N}]/u.test(text[j + delim.length] ?? ''))) {
          flush();
          const inner = inline(text.slice(i + delim.length, j), c, depth + 1);
          out.push(ch === '~' ? <s key={k(c)}>{inner}</s> : isDouble ? <strong key={k(c)}>{inner}</strong> : <em key={k(c)}>{inner}</em>);
          i = j + delim.length;
          continue;
        }
      }
      buf += delim;
      i += delim.length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function withBreaks(s: string, c: Ctx): ReactNode[] {
  const parts = s.split('\n');
  return parts.flatMap((part, j) => (j ? [<br key={k(c)} />, part] : [part]));
}

function link(url: string, label: ReactNode, c: Ctx): ReactNode {
  const safe = /^https?:\/\/[^\s]+$/i.test(url);
  if (!safe || !c.linksLive) return <span key={k(c)} className="md-link-text">{label}</span>;
  const added = c.sentText !== undefined && !c.sentText.includes(url);
  return (
    <a
      key={k(c)}
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      referrerPolicy="no-referrer"
      className={added ? 'ext flagged' : 'ext'}
      title={added ? `Link added by the AI: ${url}` : url}
    >
      {label}
    </a>
  );
}

function CodeBlock({ lang, code, onCopy }: { lang: string; code: string; onCopy?: (code: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span>{lang || 'text'}</span>
        <button
          type="button"
          onClick={() => {
            onCopy?.(code);
            void navigator.clipboard?.writeText(code).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}
