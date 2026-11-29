// Extension settings in chrome.storage.local: which sites are protected. Never a real value:
// the vault lives in the panel's own storage (extension origin, encrypted), not here.
import type { SiteId } from './sites/types';

export const SITES_KEY = 'airlock.sites.v1';
export type SiteSwitches = Partial<Record<SiteId, boolean>>;

/** Protection is on unless the user turned a site off. */
export const isOn = (s: SiteSwitches | undefined, site: SiteId) => s?.[site] !== false;

export async function getSwitches(): Promise<SiteSwitches> {
  const r = await chrome.storage.local.get(SITES_KEY);
  const v = r[SITES_KEY];
  return v && typeof v === 'object' ? (v as SiteSwitches) : {};
}

export async function setSwitch(site: SiteId, on: boolean): Promise<void> {
  await chrome.storage.local.set({ [SITES_KEY]: { ...(await getSwitches()), [site]: on } });
}

export function onSwitches(cb: (s: SiteSwitches) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SITES_KEY]) cb((changes[SITES_KEY].newValue as SiteSwitches) ?? {});
  });
}
