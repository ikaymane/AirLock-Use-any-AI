// The content script's logic, with Chrome behind a small interface so it runs in tests too.
// It holds no real value: it relays sealed text in, sealed answers out, and moves anything the
// user put in the site's own box into our panel.
import { isPanelSender, originOf, parseToContent, PORT_NAME, type SiteState, type ToPanel } from '../protocol';
import type { SiteAdapter } from '../sites/types';
import { SiteDriver, type DriverTiming } from './driver';
import { installGuards } from './guard';
import { mountUi, type PageUi } from './ui';

export interface PortLike {
  name: string;
  sender?: { id?: string; url?: string; origin?: string };
  postMessage(m: unknown): void;
  onMessage: { addListener(cb: (m: unknown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

export interface ContentRuntime {
  extId: string;
  panelUrl: string;
  onConnect(cb: (port: PortLike) => void): void;
  /** Toolbar button: show / hide the panel. */
  onToggle(cb: () => void): void;
  enabled(): Promise<boolean>;
  onEnabledChange(cb: (enabled: boolean) => void): void;
  /** Tests only: which events count as the real user's (Chrome: event.isTrusted). */
  trusted?(e: Event): boolean;
}

export interface Agent {
  ui: PageUi | null;
  driver: SiteDriver;
  state(): SiteState;
  stop(): void;
}

export async function startAgent(win: Window, site: SiteAdapter, rt: ContentRuntime, timing?: DriverTiming): Promise<Agent> {
  const doc = win.document;
  const driver = new SiteDriver(doc, site, timing);
  // Protected until the settings say otherwise: the guards below must be in place before any page
  // script runs (document_start), so nothing here may wait before installGuards.
  let enabled = true;
  let port: PortLike | null = null;
  let ui: PageUi | null = null;
  let nonce: string | null = null;
  let pendingFiles: File[] = [];
  let lastState = '';

  const emit = (m: ToPanel) => port?.postMessage(m);
  const state = () => driver.state(enabled, win.location.pathname);
  const pushState = (force = false) => {
    // the page removed our panel: put it back (the guards never left)
    if (ui && !ui.connected() && enabled) {
      ui = null;
      port = null;
      nonce = null;
      mount();
    }
    const s = state();
    const key = JSON.stringify(s);
    ui?.setPaused(!s.ready || !s.enabled);
    if (force || key !== lastState) {
      lastState = key;
      emit({ t: 'state', ...s });
    }
  };

  const mount = () => {
    if (ui || !enabled) return;
    ui = mountUi(doc, rt.panelUrl, site.label);
  };
  const unmount = () => {
    ui?.destroy();
    ui = null;
    port = null;
    nonce = null;
  };

  const sendFiles = () => {
    const frame = ui?.iframe.contentWindow;
    if (!frame || !nonce || !pendingFiles.length) return;
    frame.postMessage({ airlock: 'files', nonce, files: pendingFiles }, originOf(rt.panelUrl));
    pendingFiles = [];
  };

  rt.onConnect((p) => {
    if (p.name !== PORT_NAME || !isPanelSender(p.sender, rt.extId, rt.panelUrl)) return;
    port = p;
    p.onDisconnect.addListener(() => {
      if (port === p) port = null;
    });
    p.onMessage.addListener((raw) => {
      if (port !== p) return;
      const m = parseToContent(raw);
      if (!m) return;
      if (m.t === 'send') {
        if (!enabled) return emit({ t: 'failed', id: m.id, reason: `Airlock is off on ${site.label}. Nothing was sent.` });
        void driver.send(m.id, m.sealed, emit);
      } else if (m.t === 'stop') driver.stop(m.id);
      else if (m.t === 'panel') ui?.setOpen(m.open);
      else if (m.t === 'nonce') {
        nonce = m.nonce;
        sendFiles();
      }
    });
    pushState(true);
  });

  rt.onToggle(() => {
    if (!enabled) return;
    mount();
    ui?.setOpen(!ui.isOpen());
  });

  rt.onEnabledChange((v) => {
    enabled = v;
    if (v) mount();
    else unmount();
    pushState(true);
  });

  const removeGuards = installGuards(win, site, {
    active: () => enabled,
    ownWrite: () => driver.writing,
    trusted: rt.trusted,
    onKey: (key) => {
      mount();
      ui?.setOpen(true);
      ui?.iframe.focus();
      emit({ t: 'focus', ...(key ? { key } : {}) });
    },
    onMove: (text, seen) => {
      mount();
      ui?.setOpen(true);
      emit({ t: 'moved', text, seen });
      ui?.notice(
        seen
          ? `This went into ${site.label}'s own box. It is now in Airlock and the box was cleared, but ${site.label} may already have seen it (sites save drafts as you type).`
          : `Pasted into Airlock instead: ${site.label} did not receive it.`,
        { warn: seen },
      );
    },
    onFiles: (files) => {
      mount();
      ui?.setOpen(true);
      pendingFiles = files.slice(0, 10);
      ui?.notice(`File kept on this device: Airlock reads it here and only its protected text is sent. ${site.label} does not get the file.`);
      sendFiles();
    },
  });

  const timer = win.setInterval(() => pushState(), 700);
  // the settings answer later; the guards were already watching
  if (!(await rt.enabled().catch(() => true))) {
    enabled = false;
    unmount();
  } else mount();
  pushState(true);

  return {
    get ui() {
      return ui;
    },
    driver,
    state,
    stop: () => {
      win.clearInterval(timer);
      removeGuards();
      unmount();
    },
  };
}
