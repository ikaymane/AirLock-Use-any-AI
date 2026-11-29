// Keeps real text out of the site's own box while protection is on. Registered at document_start,
// in the capture phase, before any page script, so the site's handlers never see what we stop:
//  - a key typed in the site's box is stopped and sent on to our composer (focus moves there);
//  - a paste into the site's box is stopped and moved to our composer: the site never received it;
//  - files dropped (or pasted) on the page are stopped and offered to the panel, read on the device;
//  - anything that still reached the box (IME, autofill, a page script) is moved out and the box
//    cleared, and the user is told honestly that the site may already have seen it.
import { findFirst, type SiteAdapter } from '../sites/types';
import { clearTextbox, readTextbox } from './textbox';

export interface GuardHooks {
  active(): boolean;
  /** True while our driver writes the sealed text itself. */
  ownWrite(): boolean;
  onKey(key: string | undefined): void;
  onMove(text: string, seen: boolean): void;
  onFiles(files: File[]): void;
  /** Only the real user's input is forwarded (a page script's synthetic events are stopped, never
   *  moved into our composer). Injectable for tests. */
  trusted?(e: Event): boolean;
}

const hasFiles = (dt: DataTransfer | null) => Boolean(dt && (dt.files?.length || Array.from(dt.types ?? []).includes('Files')));

export function installGuards(win: Window, site: SiteAdapter, h: GuardHooks): () => void {
  const doc = win.document;
  const box = () => findFirst<HTMLElement>(doc, site.textbox);
  const inBox = (t: EventTarget | null) => {
    const b = box();
    return Boolean(b && t instanceof Node && (b === t || b.contains(t)));
  };
  const real = (e: Event) => (h.trusted ? h.trusted(e) : e.isTrusted);
  const halt = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const onKeydown = (e: KeyboardEvent) => {
    if (!h.active() || h.ownWrite() || !inBox(e.target) || e.isComposing) return;
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    // Enter in an empty site box: nothing to protect, but keep the user in our composer too
    if (printable || e.key === 'Enter' || e.key === 'Tab') {
      halt(e);
      if (real(e)) h.onKey(printable ? e.key : undefined);
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    if (!h.active() || h.ownWrite()) return;
    const files = Array.from(e.clipboardData?.files ?? []);
    if (!inBox(e.target) && !files.length) return;
    halt(e);
    if (!real(e)) return;
    if (files.length) h.onFiles(files);
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (text) h.onMove(text, false);
  };

  const onDrag = (e: DragEvent) => {
    if (!h.active() || !hasFiles(e.dataTransfer)) return;
    halt(e);
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent) => {
    if (!h.active()) return;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) {
      halt(e);
      // files are offered, never attached without the user's click in the panel
      h.onFiles(files);
      return;
    }
    const text = e.dataTransfer?.getData('text/plain');
    if (text && inBox(e.target)) {
      halt(e);
      if (real(e)) h.onMove(text, false);
    }
  };

  // last line: text that reached the box anyway (IME, autocomplete, dictation, a script)
  const onInput = (e: Event) => {
    // a page script writing into its own box is not the user: nothing of theirs to protect
    if (!h.active() || h.ownWrite() || !inBox(e.target) || !real(e)) return;
    const b = box();
    if (!b) return;
    const text = readTextbox(b);
    if (!text.trim()) return;
    clearTextbox(b);
    h.onMove(text, true);
  };

  const opts = { capture: true };
  win.addEventListener('keydown', onKeydown, opts);
  win.addEventListener('paste', onPaste, opts);
  for (const t of ['dragenter', 'dragover'] as const) win.addEventListener(t, onDrag, opts);
  win.addEventListener('drop', onDrop, opts);
  win.addEventListener('input', onInput, opts);
  return () => {
    win.removeEventListener('keydown', onKeydown, opts);
    win.removeEventListener('paste', onPaste, opts);
    for (const t of ['dragenter', 'dragover'] as const) win.removeEventListener(t, onDrag, opts);
    win.removeEventListener('drop', onDrop, opts);
    win.removeEventListener('input', onInput, opts);
  };
}
