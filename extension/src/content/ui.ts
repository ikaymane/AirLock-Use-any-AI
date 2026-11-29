// What the content script draws on the host page: a closed Shadow DOM holding our extension
// iframe (the composer and answer panel, chrome-extension:// origin: the page cannot read its
// DOM, keystrokes or focus), a launcher button and short notices. Nothing drawn here ever
// contains a real value: notices only say what happened, never what was typed.

const CSS = `
:host { all: initial; }
.wrap { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
  font: 13px/1.45 "Geist Variable", system-ui, -apple-system, "Segoe UI", sans-serif; }
iframe { width: min(420px, calc(100vw - 32px)); height: min(680px, calc(100vh - 88px)); border: 1px solid #262626; border-radius: 14px;
  background: #0a0a0a; box-shadow: 0 24px 60px -20px rgba(0,0,0,.55); color-scheme: normal; }
iframe[hidden] { display: none; }
.launch { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border-radius: 999px;
  background: #0a0a0a; color: #ededed; border: 1px solid #2b2b2b; box-shadow: 0 8px 24px -12px rgba(0,0,0,.6); font-weight: 550; }
.launch:focus-visible, .notice button:focus-visible { outline: 2px solid #4d8dff; outline-offset: 2px; }
.dot { width: 8px; height: 8px; border-radius: 2px; background: #4d8dff; }
.dot.paused { background: #f5a524; }
.notice { max-width: min(380px, calc(100vw - 32px)); background: #0a0a0a; color: #ededed; border: 1px solid #2b2b2b; border-left: 3px solid #4d8dff;
  border-radius: 10px; padding: 10px 12px; box-shadow: 0 12px 30px -16px rgba(0,0,0,.6); }
.notice.warn { border-left-color: #f5a524; }
.notice p { margin: 0; }
.notice .row { display: flex; gap: 8px; margin-top: 8px; }
.notice button { all: unset; cursor: pointer; padding: 4px 10px; border-radius: 6px; background: #ededed; color: #000; font-weight: 550; }
.notice button.ghost { background: transparent; color: #c9c9c9; border: 1px solid #2b2b2b; }
@media (prefers-reduced-motion: no-preference) { .notice { animation: in 160ms ease-out; } @keyframes in { from { opacity: 0; transform: translateY(4px); } } }
`;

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
  launch.append(dot, txt);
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
