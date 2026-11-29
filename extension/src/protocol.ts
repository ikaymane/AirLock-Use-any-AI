// Messages between the panel (extension iframe, holds the vault) and the content script (in the
// host page, never holds a real value). They travel over a chrome.runtime port that only our own
// extension can open: a page script cannot read, forge or answer them (no externally_connectable).
// Every message is still parsed strictly: anything unexpected is dropped.
//
// Direction rule: panel -> content carries SEALED text only. content -> panel carries what the site
// shows (sealed answers) and what the user put in the site's own box by mistake (moved to safety).

import type { SiteId } from './sites/types';

export const PORT_NAME = 'airlock-panel';
export const MAX_TEXT = 500_000;

export type ToContent =
  | { t: 'send'; id: string; sealed: string }
  | { t: 'stop'; id: string }
  | { t: 'panel'; open: boolean }
  | { t: 'nonce'; nonce: string };

export interface SiteState {
  site: SiteId;
  label: string;
  /** null on a new conversation the site has not saved yet. */
  conversationId: string | null;
  /** false = a part of the site was not found: protection paused, nothing is sent. */
  ready: boolean;
  missing: string[];
  enabled: boolean;
}

export type ToPanel =
  | ({ t: 'state' } & SiteState)
  | { t: 'sent'; id: string }
  | { t: 'failed'; id: string; reason: string }
  | { t: 'answer'; id: string; sealed: string; done: boolean }
  | { t: 'moved'; text: string; seen: boolean }
  | { t: 'focus'; key?: string };

const isStr = (v: unknown, max = MAX_TEXT): v is string => typeof v === 'string' && v.length <= max;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v);
const SITES: SiteId[] = ['chatgpt', 'claude', 'gemini', 'mock'];

export function parseToContent(m: unknown): ToContent | null {
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'send':
      return isId(o.id) && isStr(o.sealed) && o.sealed.trim() ? { t: 'send', id: o.id, sealed: o.sealed } : null;
    case 'stop':
      return isId(o.id) ? { t: 'stop', id: o.id } : null;
    case 'panel':
      return typeof o.open === 'boolean' ? { t: 'panel', open: o.open } : null;
    case 'nonce':
      return isStr(o.nonce, 64) && o.nonce.length >= 16 ? { t: 'nonce', nonce: o.nonce } : null;
  }
  return null;
}

export function parseToPanel(m: unknown): ToPanel | null {
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'state':
      if (!SITES.includes(o.site as SiteId) || !isStr(o.label, 40) || !(o.conversationId === null || (typeof o.conversationId === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(o.conversationId)))) return null;
      if (typeof o.ready !== 'boolean' || typeof o.enabled !== 'boolean' || !Array.isArray(o.missing) || !o.missing.every((x) => isStr(x, 40))) return null;
      return { t: 'state', site: o.site as SiteId, label: o.label, conversationId: o.conversationId as string | null, ready: o.ready, missing: o.missing as string[], enabled: o.enabled };
    case 'sent':
      return isId(o.id) ? { t: 'sent', id: o.id } : null;
    case 'failed':
      return isId(o.id) && isStr(o.reason, 300) ? { t: 'failed', id: o.id, reason: o.reason } : null;
    case 'answer':
      return isId(o.id) && isStr(o.sealed) && typeof o.done === 'boolean' ? { t: 'answer', id: o.id, sealed: o.sealed, done: o.done } : null;
    case 'moved':
      return isStr(o.text) && typeof o.seen === 'boolean' ? { t: 'moved', text: o.text, seen: o.seen } : null;
    case 'focus':
      return o.key === undefined || (isStr(o.key, 4) && [...o.key].length === 1) ? { t: 'focus', ...(o.key !== undefined ? { key: o.key as string } : {}) } : null;
  }
  return null;
}

/** "chrome-extension://<id>" (URL.origin is "null" for this scheme outside Chrome). */
export const originOf = (url: string) => url.split('/').slice(0, 3).join('/');

/** The content script accepts a port only from our own panel page. */
export function isPanelSender(sender: { id?: string; url?: string; origin?: string } | undefined, extId: string, panelUrl: string): boolean {
  if (!sender || sender.id !== extId || typeof sender.url !== 'string') return false;
  if (sender.origin !== undefined && sender.origin !== originOf(panelUrl)) return false;
  return sender.url === panelUrl || sender.url.startsWith(panelUrl + '?') || sender.url.startsWith(panelUrl + '#');
}

/** Files dropped on the site, handed to the panel by window.postMessage (File objects cannot travel
 *  on a runtime port). The nonce was given to the content script over the port: a page script
 *  never sees it, so it cannot hand the panel files of its own. The panel still asks the user. */
export interface FileDrop {
  airlock: 'files';
  nonce: string;
  files: File[];
}

export function parseFileDrop(m: unknown, nonce: string | null): File[] | null {
  if (!nonce || !m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  if (o.airlock !== 'files' || o.nonce !== nonce || !Array.isArray(o.files) || o.files.length > 10) return null;
  return o.files.every((f) => typeof File !== 'undefined' && f instanceof File) ? (o.files as File[]) : null;
}
