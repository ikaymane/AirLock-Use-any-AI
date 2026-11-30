// What the content script draws on the host page: a closed Shadow DOM holding our extension
// iframe (the composer and answer panel, chrome-extension:// origin: the page cannot read its
// DOM, keystrokes or focus), a launcher button and short notices. Nothing drawn here ever
// contains a real value: notices only say what happened, never what was typed.

// The web app's colours: Glacier light (navy ink, cobalt, hairlines, 6-8px corners), ChatLock dark at night.
const CSS = `
:host { all: initial;
  --panel: #ffffff; --line: #c0d4ec; --text: #0a1a33; --text2: #243a5c; --ink: #0a1a33; --on-ink: #ffffff;
  --accent: #0a66ff; --lamp: #12b76a; --warn: #f79009; --shadow: 0 24px 60px -28px rgba(10,60,140,.38); }
@media (prefers-color-scheme: dark) { :host { --panel: #0a0a0a; --line: #2b2b2b; --text: #ededed; --text2: #c9c9c9; --ink: #ededed; --on-ink: #000000;
  --accent: #4d8dff; --lamp: #22c55e; --shadow: 0 24px 60px -28px rgba(0,0,0,.9); } }
.wrap { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
  font: 13px/1.45 "Geist Variable", system-ui, -apple-system, "Segoe UI", sans-serif; }
iframe { width: min(420px, calc(100vw - 32px)); height: min(680px, calc(100vh - 88px)); border: 1px solid var(--line); border-radius: 10px;
  background: var(--panel); box-shadow: var(--shadow); color-scheme: normal; }
iframe[hidden] { display: none; }
.launch { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 9px; height: 36px; padding: 0 14px 0 12px; border-radius: 6px;
  background: var(--ink); color: var(--on-ink); box-shadow: 0 8px 24px -12px rgba(10,26,51,.55); font-weight: 600; letter-spacing: .02em; }
.launch svg { display: block; }
.launch:focus-visible, .notice button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--lamp); box-shadow: 0 0 0 3px color-mix(in srgb, var(--lamp) 30%, transparent); }
.dot.paused { background: var(--warn); box-shadow: none; }
.notice { max-width: min(380px, calc(100vw - 32px)); background: var(--panel); color: var(--text); border: 1px solid var(--line); border-left: 3px solid var(--accent);
  border-radius: 8px; padding: 10px 12px; box-shadow: var(--shadow); }
.notice.warn { border-left-color: var(--warn); }
.notice p { margin: 0; }
.notice .row { display: flex; gap: 8px; margin-top: 8px; }
.notice button { all: unset; cursor: pointer; padding: 5px 11px; border-radius: 6px; background: var(--ink); color: var(--on-ink); font-weight: 500; }
.notice button.ghost { background: transparent; color: var(--text2); border: 1px solid var(--line); }
@media (prefers-reduced-motion: no-preference) { .notice { animation: in 160ms ease-out; } @keyframes in { from { opacity: 0; transform: translateY(4px); } } }
`;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** The Airlock mark (src/ui/Logo.tsx), drawn with DOM calls: no innerHTML on the host page. */
function mark(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ width: '16', height: '16', viewBox: '0 0 32 32', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const add = (tag: string, attrs: Record<string, string>) => {
    const el = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  };
  add('rect', { x: '2.1', y: '2.1', width: '27.8', height: '27.8', rx: '6.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '3.2' });
  add('path', { d: 'M10.5 24V15.5a5.5 5.5 0 0 1 11 0V24', fill: 'none', stroke: 'currentColor', 'stroke-width': '3.2', 'stroke-linejoin': 'round' });
  add('circle', { cx: '16', cy: '18.5', r: '2.1', fill: 'currentColor' });
  return svg;
}

export interface PageUi {
  iframe: HTMLIFrameElement;
  setOpen(open: boolean): void;
  isOpen(): boolean;
  setPaused(paused: boolean): void;
  connected(): boolean;
  notice(text: string, opts?: { warn?: boolean; actions?: { label: string; run: () => void; ghost?: boolean }[]; ms?: number }): void;
  destroy(): void;
}

export function mountUi(doc: Document, panelUrl: string, label: string): PageUi {
  const host = doc.createElement('airlock-root');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = CSS;
  const wrap = doc.createElement('div');
  wrap.className = 'wrap';
  const notices = doc.createElement('div');
  notices.setAttribute('role', 'status');
  notices.setAttribute('aria-live', 'polite');
  const iframe = doc.createElement('iframe');
  iframe.src = panelUrl;
  iframe.title = `Airlock: protected composer for ${label}`;
  iframe.setAttribute('allow', 'clipboard-write');
  iframe.referrerPolicy = 'no-referrer';
  const launch = doc.createElement('button');
  launch.className = 'launch';
  launch.type = 'button';
  const dot = doc.createElement('span');
  dot.className = 'dot';
  const txt = doc.createElement('span');
  launch.append(mark(doc), txt, dot);
  wrap.append(notices, iframe, launch);
  shadow.append(style, wrap);
  // outside <body>: a site re-rendering its body (hydration) does not remove us
  doc.documentElement.append(host);

  let open = true;
  const setOpen = (v: boolean) => {
    open = v;
    iframe.hidden = !v;
    txt.textContent = v ? 'Hide Airlock' : 'Airlock';
    launch.setAttribute('aria-expanded', String(v));
    if (v) iframe.focus();
  };
  launch.addEventListener('click', () => setOpen(!open));
  setOpen(true);

  return {
    iframe,
    setOpen,
    isOpen: () => open,
    setPaused: (p) => dot.classList.toggle('paused', p),
    connected: () => host.isConnected,
    notice(text, o = {}) {
      // the open panel says the same thing itself: a second notice on the page would only cover it
      if (open) return;
      const n = doc.createElement('div');
      n.className = 'notice' + (o.warn ? ' warn' : '');
      const p = doc.createElement('p');
      p.textContent = text;
      n.append(p);
      if (o.actions?.length) {
        const row = doc.createElement('div');
        row.className = 'row';
        for (const a of o.actions) {
          const b = doc.createElement('button');
          b.type = 'button';
          b.textContent = a.label;
          if (a.ghost) b.className = 'ghost';
          b.addEventListener('click', () => (n.remove(), a.run()));
          row.append(b);
        }
        n.append(row);
      }
      notices.replaceChildren(n);
      setTimeout(() => n.remove(), o.ms ?? 9000);
    },
    destroy: () => host.remove(),
  };
}
