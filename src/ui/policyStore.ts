// The company policy pack, shared by the dashboard and ChatLock (same browser, same policy).
import { DEMO_POLICY, type PolicyPack } from '../core/detect/policy';

export const POLICY_KEY = 'airlock.policy.v1';

/** The saved policy; `none` when nothing was ever saved, or when it cannot be read (storage must never blank the app). */
const saved = (none: PolicyPack | null): PolicyPack | null => {
  try {
    const raw = localStorage.getItem(POLICY_KEY);
    if (raw === null) return none;
    const p = JSON.parse(raw) as PolicyPack | null;
    if (p === null) return null; // turned off
    return Array.isArray(p.terms) && Array.isArray(p.patterns) ? p : none;
  } catch {
    return none;
  }
};

/** ChatLock: only what this user saved. The demo terms are nobody's secrets: "Atlas Bank" would become a company term. */
export const loadPolicy = (): PolicyPack | null => saved(null);
/** Dashboard: shows the demo pack until a policy is saved, so there is something to see. */
export const loadPolicyOrDemo = (): PolicyPack | null => saved(DEMO_POLICY);

export const savePolicy = (p: PolicyPack | null): void => localStorage.setItem(POLICY_KEY, JSON.stringify(p));
/** "Forget everything": the policy holds client and project names. */
export const forgetPolicy = (): void => {
  try {
    localStorage.removeItem(POLICY_KEY);
  } catch {
    /* storage blocked: nothing was saved */
  }
};
/** Another tab saved or forgot the policy. */
export const onPolicyChange = (run: () => void): (() => void) => {
  const on = (e: StorageEvent) => (e.key === POLICY_KEY || e.key === null) && run();
  addEventListener('storage', on);
  return () => removeEventListener('storage', on);
};
