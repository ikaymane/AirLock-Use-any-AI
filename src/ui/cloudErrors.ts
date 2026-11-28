/** Turn SDK errors into something a person can act on. Nothing was sent when these happen. */
export function friendlyCloudError(msg: string): string {
  if (/appCheck\/|App ?Check/i.test(msg) && /40[03]|fetch-status-error|throttle/i.test(msg))
    return import.meta.env.DEV
      ? 'Blocked by Firebase App Check: this browser is not trusted yet. Register its debug token (printed in the browser console as "App Check debug token") in Firebase console > App Check > Apps > ⋮ > Manage debug tokens, or set VITE_APPCHECK_DEBUG_TOKEN in .env.local. Nothing was sent.'
      : 'Blocked by Firebase App Check: this site is not verified yet (reCAPTCHA Enterprise). Nothing was sent.';
  if (/PERMISSION_DENIED|not been used|is disabled/i.test(msg))
    return 'Firebase AI Logic is not enabled for this project yet (run: npx -y firebase-tools@latest init ailogic). Nothing was sent.';
  if (/quota|429|RESOURCE_EXHAUSTED/i.test(msg)) return 'Gemini quota reached. Try again in a minute. Nothing was sent.';
  return msg;
}
