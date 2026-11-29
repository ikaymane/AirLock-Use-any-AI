// Content script entry (classic script, document_start). Only on the three chat sites.
import { resolveSite, mockAdapter } from '../sites';
import { getSwitches, isOn, onSwitches } from '../settings';
import { startAgent, type PortLike } from './agent';

declare const __AIRLOCK_E2E__: boolean;

const site = resolveSite(location.hostname, __AIRLOCK_E2E__ ? [mockAdapter] : []);

if (site && window.top === window) {
  const panelUrl = chrome.runtime.getURL('panel.html');
  void startAgent(window, site, {
    extId: chrome.runtime.id,
    panelUrl,
    onConnect: (cb) => chrome.runtime.onConnect.addListener((p) => cb(p as unknown as PortLike)),
    onToggle: (cb) =>
      chrome.runtime.onMessage.addListener((m, sender) => {
        // only our own service worker (no tab, our id) may toggle the panel
        if (sender.id === chrome.runtime.id && !sender.tab && (m as { t?: string })?.t === 'toggle') cb();
      }),
    enabled: async () => isOn(await getSwitches(), site.id),
    onEnabledChange: (cb) => onSwitches((s) => cb(isOn(s, site.id))),
  });
}
