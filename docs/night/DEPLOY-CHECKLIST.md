# Deploy checklist (nothing here was run)

## Before

- [ ] `fix/nano-firebase` merged into `main`, then `night/submission`. `git log` shows no merge conflict left.
- [ ] `npm ci && npx tsc --noEmit -p . && npx vitest run && npm run build`, all green. Restore the date in `BENCHMARK.md`.
- [ ] `.env.local` on the machine that builds has `VITE_FIREBASE_*`, `VITE_RECAPTCHA_ENTERPRISE_KEY`, and **no** `VITE_APPCHECK_DEBUG_TOKEN`.
- [ ] `dist/index.html` contains the CSP meta tag with `connect-src 'self' data:` (the `data:` part is new: without it Gemini Nano cannot read images).

## Deploy

```powershell
npm run build
```

```powershell
npx -y firebase-tools@latest deploy --only hosting --project airlock-97855
```

## After, on the live site (https://airlock-97855.web.app)

- [ ] `#/` opens, no red line in the console.
- [ ] `#/chat`: send *Write to Salma Ouazzani, IBAN MA64 0115 1900 0001 2050 0053 4921. Diagnosis: asthma.* An answer comes; "3 protected" shows three twins.
- [ ] Network tab: `firebasevertexai.googleapis.com`, the payload has no "Salma"; an `X-Firebase-AppCheck` header is there.
- [ ] Attach `samples/contract-black-box.pdf`: "hidden left out"; no "Odile" in what left.
- [ ] Attach a screenshot: it is read; no CSP error about `data:` or `wasm`.
- [ ] Chrome with Nano: sidebar says "Gemini Nano + rules"; type a message, wait 10 s: **no** request before you send.
- [ ] Firefox or a phone: "Rules + policy, on this device"; a message still works.
- [ ] `samples/` files download (they are public on purpose, invented data).
- [ ] Response headers: `X-Frame-Options: DENY`, `Permissions-Policy`, `Strict-Transport-Security`.

## Roll back

Firebase console, Hosting, release history, "Roll back" on the previous release. Or build the previous commit and deploy it again.

