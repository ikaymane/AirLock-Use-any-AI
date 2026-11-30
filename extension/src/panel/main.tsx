// Panel entry (extension page, shown in an iframe on the chat site). Opens a port to the content
// script of its own tab: only our extension can open or read that port.
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { nanoStatus } from '../../../src/ai/availability';
import { loadPolicy } from '../../../src/ui/policyStore';
import { parseFileDrop, PORT_NAME } from '../protocol';
import { SiteLink } from './link';
import { Sessions, sweepExpired } from './sessions';
import { App } from './App';
import './panel.css';

const FORGET = 'airlock-ext-forget';

async function boot() {
  const root = createRoot(document.getElementById('root')!);
  const who = (await chrome.runtime.sendMessage({ t: 'whoami' }).catch(() => null)) as { tabId?: number } | null;
  if (typeof who?.tabId !== 'number') {
    root.render(<p className="ap-line warn">Open Airlock on ChatGPT, Claude or Gemini.</p>);
    return;
  }
  const port = chrome.tabs.connect(who.tabId, { name: PORT_NAME, frameId: 0 });
  const link = new SiteLink(port as never);
  // conversations idle past the TTL are shredded, even the ones never opened again
  sweepExpired(localStorage);
  const sessions = new Sessions(link.cloud());

  // files dropped on the page arrive by postMessage, with a nonce only the content script knows
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let onFiles: (f: File[]) => void = () => {};
  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const files = parseFileDrop(e.data, nonce);
    if (files?.length) onFiles(files);
  });
  link.send({ t: 'nonce', nonce });

  const bc = new BroadcastChannel(FORGET);
  let onForget: () => void = () => {};
  bc.onmessage = async () => {
    await sessions.forgetAll();
    onForget();
  };

  // light (the web app's Glacier theme) unless the system asks for dark, like ChatLock's default
  const theme = matchMedia('(prefers-color-scheme: dark)');
  const applyTheme = () => (document.documentElement.dataset.theme = theme.matches ? 'dark' : 'light');
  applyTheme();
  theme.addEventListener('change', applyTheme);

  root.render(
    <App
      env={{
        link,
        sessions,
        policy: loadPolicy(),
        nano: nanoStatus,
        openOptions: () => void chrome.runtime.sendMessage({ t: 'options' }),
        hide: () => link.send({ t: 'panel', open: false }),
        onFiles: (cb) => (onFiles = cb),
        onForget: (cb) => (onForget = cb),
      }}
    />,
  );
}

void boot();
