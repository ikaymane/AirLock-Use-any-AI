import type { ReactNode } from 'react';
import { TYPE_LABEL, TYPE_SHIELD, type EntityType, type Span } from '../types';

export const shieldClass = (t: EntityType) => `hl hl-${TYPE_SHIELD[t]}`;

/** Render text with spans highlighted (original input). */
export function renderSpans(text: string, spans: Span[], onClick?: (s: Span) => void): ReactNode[] {
  const out: ReactNode[] = [];
  let pos = 0;
  spans.forEach((s, i) => {
    if (s.start < pos) return;
    if (s.start > pos) out.push(text.slice(pos, s.start));
    out.push(
      <mark
        key={i}
        className={shieldClass(s.type) + (onClick ? ' clickable' : '')}
        title={`${TYPE_LABEL[s.type]} · found by ${s.source === 'nano' ? 'Gemini Nano' : s.source}${onClick ? ' · click to allow this value' : ''}`}
        onClick={onClick ? () => onClick(s) : undefined}
      >
        {text.slice(s.start, s.end)}
        <sup>{TYPE_LABEL[s.type].toLowerCase()}</sup>
      </mark>,
    );
    pos = s.end;
  });
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

/** Render text with any of the given terms highlighted (fakes in sealed text, reals in answer). */
export function renderTerms(text: string, terms: { text: string; type: EntityType; title?: string }[], cls: string): ReactNode[] {
  const valid = terms.filter((t) => t.text.length > 1).sort((a, b) => b.text.length - a.text.length);
  if (!valid.length) return [text];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // case-insensitive: fakes are upper-cased when the real value was ("YOUSSEF" -> "MOHAMMED")
  const re = new RegExp(`(${valid.map((t) => esc(t.text)).join('|')})`, 'gi');
  return text.split(re).map((part, i) => {
    const t = valid.find((x) => x.text.toLowerCase() === part.toLowerCase());
    return t ? (
      <mark key={i} className={cls} title={t.title ?? TYPE_LABEL[t.type]}>
        {part}
      </mark>
    ) : (
      part
    );
  });
}
