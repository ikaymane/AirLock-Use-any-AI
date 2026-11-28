// The company policy pack, shared by the dashboard and ChatLock (same browser, same policy).
import { DEMO_POLICY, type PolicyPack } from '../core/detect/policy';

export const POLICY_KEY = 'airlock.policy.v1';

export const loadPolicy = (): PolicyPack | null => {
  try {
    const raw = localStorage.getItem(POLICY_KEY);
    if (raw === null) return DEMO_POLICY;
    const p = JSON.parse(raw) as PolicyPack | null;
    if (p === null) return null;
    return Array.isArray(p.terms) && Array.isArray(p.patterns) ? p : DEMO_POLICY;
  } catch {
    return DEMO_POLICY; // corrupted storage must never blank the app
  }
};
