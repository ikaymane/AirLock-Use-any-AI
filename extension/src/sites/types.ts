// Site adapter contract. One file per site holds every selector, so a site redesign is one
// file to fix. Lists are ordered: the first selector that matches wins, generic ones last.
// A required part that matches nothing pauses protection ("site changed"): nothing is sent.

export type SiteId = 'chatgpt' | 'claude' | 'gemini' | 'mock';

export interface SiteAdapter {
  id: SiteId;
  /** Short name shown in the UI. Never a URL. */
  label: string;
  /** Host names this adapter handles (subdomains match too). */
  hosts: string[];
  /** The site's own prompt box. */
  textbox: string[];
  /** The site's own send button. */
  send: string[];
  /** Each assistant answer (one element per answer, in page order). */
  replies: string[];
  /** Inside one answer, the parts that hold its text (skips buttons, status rows). Every match of
   *  the first selector that matches is read, in page order: an answer may be split in several
   *  blocks, and a draft card's text may sit in an input or textarea. Optional. */
  replyBody?: string[];
  /** Present while the site is still writing an answer (its Stop button). */
  streaming: string[];
  /** Conversation id from the page path; null on a new, not yet saved, conversation. */
  conversationId(pathname: string): string | null;
}

/** Minimal query surface, so matching is unit-testable. */
export interface SelectorRoot {
  querySelector(selector: string): unknown;
  querySelectorAll?(selector: string): ArrayLike<unknown>;
}

/** First selector that matches. A selector the engine rejects is skipped, never thrown. */
export function findFirst<T>(root: SelectorRoot, selectors: readonly string[]): T | null {
  for (const s of selectors) {
    try {
      const node = root.querySelector(s);
      if (node) return node as T;
    } catch {
      /* invalid selector for this engine */
    }
  }
  return null;
}

/** All matches of the first selector that matches anything. */
export function findAll<T>(root: SelectorRoot, selectors: readonly string[]): T[] {
  for (const s of selectors) {
    try {
      const nodes = root.querySelectorAll?.(s);
      if (nodes && nodes.length) return Array.from(nodes as ArrayLike<T>);
    } catch {
      /* invalid selector */
    }
  }
  return [];
}

/** Which required parts are missing right now (textbox, send). The send button may be hidden while
 *  the box is empty on some sites, so only the textbox is required before typing. */
export function missingParts(root: SelectorRoot, a: SiteAdapter): string[] {
  return findFirst(root, a.textbox) ? [] : ['text box'];
}

const ID = /^[A-Za-z0-9_-]{6,80}$/;
/** `/c/<id>`-style path segment after `prefix`, validated (never a whole URL). */
export function idAfter(pathname: string, prefix: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  const i = parts.indexOf(prefix);
  const id = i >= 0 ? parts[i + 1] : undefined;
  return id && ID.test(id) ? id : null;
}
