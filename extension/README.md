# Airlock for Chrome (preview)

Use ChatGPT, Claude and Gemini without giving them personal data. You write in **Airlock's own
composer**, on the site. Names, emails, phone numbers, IDs, bank details and secrets are swapped for
realistic fakes **on your device**. The site gets only the sealed text, and its answer is restored in
**Airlock's panel**, never in the site's page.

> **A preview next to the Airlock web app, not the entry's main AI path.** The hackathon entry is the
> web app (ChatLock), where Gemini in the cloud is reached through Firebase AI Logic. With this
> extension, the cloud AI is the one of the site you are on (OpenAI, Anthropic or Google), which is
> not Firebase. On the device, Gemini Nano is used only through Firebase AI Logic
> (`src/ai/models.ts`, `ONLY_ON_DEVICE`), exactly as in the web app.

## Load it

```bash
npm ci
npm run build:ext        # builds extension/dist, then runs the build check
```

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick `extension/dist`.
2. Open chatgpt.com, claude.ai or gemini.google.com (reload tabs that were already open).
3. The Airlock panel opens at the bottom right. The toolbar button shows or hides it. **Settings**
   (gear icon) turns sites on or off, edits company terms, and has **Forget everything**.

Chrome 116 or later. Gemini Nano needs Chrome 138+ with the on-device model ready
(`chrome://on-device-internals`). Without it, the rules tier works alone and the panel says so.

## How it works

```
  you type in OUR composer (extension iframe, closed shadow root: the page cannot read it)
        │ detect (rules + Gemini Nano) → seal (realistic fakes) → gate (double lock)   ← on device
        ▼
  content script writes the SEALED text into the site's box and presses the site's send
        ▼
  the site's AI answers with fakes → content script reads that sealed answer as it streams
        ▼
  OUR panel restores the real values (on device) and shows them; the site's page keeps only fakes
```

| Part | Holds a real value? | Where |
| --- | --- | --- |
| Panel (composer, answer, vault) | yes | `src/panel/`, an extension page (`chrome-extension://`) in an iframe |
| Content script (adapters, guards) | **never** | `src/content/`, runs in the site's page |
| Service worker | never | `src/background.ts` (toolbar button, tab id for the panel) |
| Vault per conversation | yes, encrypted | extension storage, AES-GCM, non-extractable key (`src/core/secureStore.ts`) |

- **The site's own box stays empty.** Keys typed in it are stopped before the page sees them and go
  to our composer. A paste is moved to our composer: the site never receives it. If text reaches the
  site's box anyway (input method, autofill), it is moved out, the box is cleared, and the panel says
  honestly that the site may already have seen it. Only events from the real user are forwarded:
  a page script cannot type into our composer.
- **Files** are read on your device (PDF with on-device OCR for scans, Word, Excel, PowerPoint,
  OpenDocument, RTF, email, text). Only their sealed text goes in the message, and file names stay on
  the device. A file dropped on the site's page is stopped and offered to the panel. It is never
  uploaded to the site.
- **Fail closed.** If detection, sealing or the gate throws, nothing is sent. If the gate blocks,
  nothing is sent and the panel says why in one line, with **Protect & send** or **Edit**. If a part
  of the site is missing (site redesign), protection pauses and nothing is sent.
- **One vault per conversation.** The same person keeps the same fake for the whole conversation, and
  two conversations never share a vault. A new chat starts with an empty vault and keeps it once the
  site gives the chat its id.
- **Links are never restored**, and answers are rendered as text with the existing safe Markdown
  (`src/ui/chat/markdown.tsx`): no HTML sink, no remote image.

## Security properties (and how they are checked)

| Property | Check |
| --- | --- |
| Least privilege: `storage` + the three sites only; no `<all_urls>`, `tabs`, `webRequest`, `scripting`, `externally_connectable` | `test/dist.test.ts`, `scripts/check-dist.mjs` (fails the build) |
| Strict CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; connect-src 'self' data: blob:; img-src 'self' data: blob:` | same, plus Chrome enforces it: an extension page cannot reach the network |
| No secret in the bundle: no App Check, no debug token (only `VITE_FIREBASE_*` public config is exposed) | `scripts/check-dist.mjs` scans `dist` for any token found in `.env*` and for App Check settings |
| No network code in the page: `content.js` has no `fetch`, XHR, WebSocket or beacon, and no HTML sink | `scripts/check-dist.mjs` |
| Only our panel can talk to the content script (runtime port, sender id and URL checked); every message is parsed strictly; a page cannot send as the user or ask for a restore | `test/protocol.test.ts`, `test/e2e.test.ts` (hostile page) |
| The page never holds a real value: typing, pasting, sending, streaming, restoring, attachments | `test/e2e.test.ts` (recording mock page), and **in real Chromium**: `npm run e2e:ext` |
| Fail closed (detector, sealer, gate, site not ready) | `test/failclosed.test.ts`, `test/driver.test.ts` |
| Conversation isolation, Forget everything | `test/sessions.test.ts` |
| Every new regex linear | `src/redteam/audit.test.ts` section H |

`npm run e2e:ext` builds a test variant (it also runs on `http://127.0.0.1`), loads it unpacked in
Chromium, and drives a local mock chat page whose own script records everything a page can read
(DOM, keys, input, clipboard, drag and drop, window messages, what its backend received). It asserts
that no planted real value ever appears there, that the page saw no key event, and that the extension
made no network request. `-- --record` also saves a demo video in `extension/e2e/video/`.

## Check it on the real sites

```bash
npm run build:ext
npm run live:ext -- chatgpt      # or claude, gemini
```

Chromium opens with the extension. **You log in yourself.** Type the synthetic test sentence it prints
in the Airlock panel and press Enter. The script reads every request body the page sends to the site
and reports whether any planted value left. Never use real personal data for this. You can also open
DevTools → Network on the site and read the request body: it holds only the fakes.

## Honest limits

- **A site can change its page.** The selectors are in one file per site (`src/sites/`). When a
  required part is missing, protection pauses and nothing is sent. Until then, the extension depends
  on those selectors. **Checked live on all three sites, 29 Nov 2026.** ChatGPT and Gemini were
  checked signed out, with `npm run live:ext -- <site> --auto`. Claude was checked signed in, with
  `node extension/e2e/live-cdp.mjs claude`, a normal browser window the script only attaches to, because
  claude.ai refuses automated browsers. On each site the request bodies held no planted value, the
  answer was restored in our panel, and the site page showed no real value. Each first run found a
  selector or timing gap (ChatGPT's newer answer DOM; Gemini's and Claude's send buttons in a French UI;
  Claude restoring an old draft after our write). Each gap failed closed or sent nothing real, and each
  is now fixed and covered by a test.
- **What was typed in the site's own box before Airlock was installed or turned on** may have been
  seen and saved by the site.
- **The site's own buttons** (its attach button, its voice input, its "edit message") are not
  intercepted. Use Airlock's composer and Attach button.
- **The page can hide or cover our panel** (it cannot read it). The guards still keep the site's box
  empty, and a removed panel is put back.
- **Gemini Nano is optional.** Without it, detection is the rules + policy tier (on device, instant),
  and the panel says so.
- Conversation history restored after a reload is the panel's own (encrypted, 8 h idle expiry), not the
  site's.

## Code map

| Path | Role |
| --- | --- |
| `manifest.json` | MV3 manifest (the e2e build adds `http://127.0.0.1/*`, in `dist-e2e` only) |
| `src/sites/` | one adapter per site: text box, send button, answers, streaming state, conversation id |
| `src/content/agent.ts` | content script logic: port to the panel, state, guards, driver |
| `src/content/driver.ts` | writes the sealed text, presses send, reads the sealed answer as it streams |
| `src/content/guard.ts` | keeps real text out of the site's box (keys, paste, drop, input) |
| `src/content/ui.ts` | closed shadow root with the panel iframe and the launcher |
| `src/panel/` | the panel: composer, answer, flow (`flow.ts`), per-conversation vaults (`sessions.ts`) |
| `src/protocol.ts` | messages between panel and content script, strict parsers, sender check |
| `src/options/` | settings: sites on/off, company terms, Forget everything |
| `scripts/check-dist.mjs` | build check (secrets, permissions, CSP, network code) |
| `e2e/` | real-Chrome e2e, mock page, screenshots, live check |
