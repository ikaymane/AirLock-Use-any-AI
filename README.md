<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/readme/lockup-light.svg">
    <img src="docs/readme/lockup-dark.svg" width="620" alt="Airlock. Use any AI. Keep every secret.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/readme/hero-light.webp">
    <img src="docs/readme/hero-dark.webp" width="100%" alt="Endless loop. Red labels with private data, such as Salma Ouazzani and an account number, fly into a rounded square portal and come out as blue labels with invented data, such as Nadia Mernissi. Airlock, a small blue square character, stands at the door with Gemini Nano beside it. Four AI characters wait on the other side.">
  </picture>
</p>

**Airlock finds the private data in your text, on your device, and swaps it for realistic twins before anything reaches a cloud AI. The answer comes back, and only then, only on your screen, the real values return.**

<p align="center">
  <a href="https://airlock-97855.web.app"><b>Live demo</b></a> ·
  <a href="https://www.youtube.com/watch?v=NP7UEJUmVys"><b>Watch the film (2:48)</b></a> ·
  <a href="#try-it-in-60-seconds"><b>Try it in 60 seconds</b></a> ·
  <a href="#three-files-to-try"><b>Three trick files</b></a> ·
  <a href="extension/README.md"><b>Chrome extension</b></a> ·
  <a href="docs/EVAL.md"><b>Measures</b></a>
</p>

Built for **#BuildHybridAI 2026** by Aymane and Nassime. In the web app, all AI goes through **Firebase AI Logic**: Gemini Nano on the device, Gemini in the cloud, with App Check.

<p align="center">
  <a href="https://www.youtube.com/watch?v=NP7UEJUmVys"><img src="docs/readme/video.jpg" width="720" alt="Watch the film on YouTube, 2 minutes 48. Airlock stands in front of a glowing door; on the left, in red, what you type; on the right, in blue, what AI gets."></a>
</p>

<img src="docs/readme/before-after.svg" width="100%" alt="What you write: Write to Salma Ouazzani, IBAN MA64 0115 1900 0001 2050 0053 4921. Diagnosis: asthma. What leaves: Write to Nadia Mernissi, IBAN MA00 6024 9195 9437 9984 6500 3740. Diagnosis: lower back pain.">

People paste names, contracts, bank accounts and keys into chatbots every day. Companies answer with a ban, and the pasting moves to phones. Airlock keeps the AI and removes the leak.

## How it works

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/pipeline-light.svg">
  <img src="docs/readme/pipeline-dark.svg" width="100%" alt="Seven stations on a rail. Inspect, seal, gate on the device floor; reason on the cloud floor, with sealed text only; restore, check, receipt on the device floor. A value travels: warm, cold, warm.">
</picture>

<table>
  <tr>
    <td width="50%"><a href="src/types.ts"><img src="docs/readme/card-kinds.svg" width="100%" alt="15 kinds of data: names, IBANs, cards, IDs, phones, emails, addresses, health, secrets, company terms. Six country packs."></a></td>
    <td width="50%"><a href="#what-it-reads"><img src="docs/readme/card-eye.svg" width="100%" alt="Reads what you see: text under a black box, white on white or in a hidden column stays behind."></a></td>
  </tr>
  <tr>
    <td><a href="src/redteam/encoded.test.ts"><img src="docs/readme/card-code.svg" width="100%" alt="Undresses disguises: base64, hex, entities, look-alike letters, invisible characters. 30 tested; 22 readable at first, none now."></a></td>
    <td><a href="src/core/gate.ts"><img src="docs/readme/card-lock.svg" width="100%" alt="Double lock: no real value may remain, then every rule reads the sealed text again."></a></td>
  </tr>
  <tr>
    <td><a href="src/ai/models.ts"><img src="docs/readme/card-nano.svg" width="100%" alt="Works without Nano: the rules protect alone. Detection never falls back to the cloud."></a></td>
    <td><a href="src/core/receipt.ts"><img src="docs/readme/card-receipt.svg" width="100%" alt="Receipts: SHA-256 of exactly what left, chained and signed on the device."></a></td>
  </tr>
</table>

### The product, running

| Seal: what left, next to what you wrote | Files: hidden text stays behind | Gate: a doubt is shown before anything leaves |
|---|---|---|
| <img src="docs/readme/loop-seal.webp" alt="ChatLock: a message with a name, an IBAN and a diagnosis is sent; the answer shows the real values; the drawer What left your device shows three twins."> | <img src="docs/readme/loop-xray.webp" alt="ChatLock: a PDF, a Word file and a spreadsheet are attached; the chips say 16, 2 and 6 hidden left out; the sealed text shows none of it."> | <img src="docs/readme/loop-gate.webp" alt="ChatLock: Zorvan Quillet might be a name. The message waits for Protect and send, Send as is, or Edit."> |

Real captures, invented data, rules tier (no Nano needed to see this).

## Why hybrid, step by step

| # | Step | Where | Why there |
|---|------|-------|-----------|
| 1 | **Inspect**: find personal data, secrets and company terms | Device: Gemini Nano (`InferenceMode.ONLY_ON_DEVICE`) + rules + policy pack | The raw text is the most sensitive thing there is. It must not touch a server, even to be scanned. |
| 2 | **Seal**: swap each value for a realistic, consistent twin | Device | Twins keep answers good. "Nadia" works better than `[NAME_1]`. |
| 3 | **Gate**: two locks on what would leave, then your eyes | Device | If something slipped, the send is blocked. |
| 4 | **Reason** | Cloud: Gemini (`InferenceMode.ONLY_IN_CLOUD`) | Good writing needs a large model, and it only meets people who do not exist. |
| 5 | **Restore**: twins back to real values | Device, plain replacement | Exact and explainable. No AI rewrites the answer. |
| 6 | **Check the answer**: changed twins, added links, risky orders, hidden characters | Device | Security goes both ways. |
| 7 | **Receipt**: SHA-256 of exactly what left, chained and signed | Device | A company can audit instead of trusting. |

**How Firebase AI Logic is used.** Two doors, in one file, never mixed. `ONLY_ON_DEVICE` for raw text: each prompt is one model whose `promptOptions` carry the JSON schema and an abort signal, so a stuck prompt can be stopped. `ONLY_IN_CLOUD` for sealed text, with App Check (reCAPTCHA Enterprise) and one limited-use token per request. The "prefer" modes are never used: they may fall back by themselves.

While testing this we found that `@firebase/ai` 3.1 calls the cloud even in `ONLY_ON_DEVICE` mode when the browser has no Prompt API. So the on-device door has three locks of its own: it refuses when the on-device adapter is missing, the address it is given (`.invalid`) cannot exist, and any answer that does not say it was written on the device is thrown away. All three are tested in [`models.test.ts`](src/ai/models.test.ts).

## Architecture

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/architecture-light.svg">
  <img src="docs/readme/architecture-dark.svg" width="100%" alt="Isometric view. On the device: document readers feed detection (rules, names, decoding, Gemini Nano), then the vault, the gate, and models.ts, the only door to a model. A wall marks the trust boundary. In the cloud: Firebase AI Logic with App Check, then Gemini, with sealed text only. Answers return to answerCheck and the vault.">
</picture>

The same thing as text:

```mermaid
flowchart LR
  subgraph device["Your device"]
    files["Files: PDF, Office, mail, images"] --> readers["docs readers + OCR"]
    typed["What you type"] --> detect
    readers --> detect["detect: rules, names, decode, tables"]
    nano["Gemini Nano (ONLY_ON_DEVICE)"] <--> detect
    detect --> vault["vault: seal"]
    vault <--> store["secureStore: AES-GCM, key not extractable"]
    vault --> gate{"gate: two locks"}
    gate -- "blocked" --> you["you decide"]
    restore["vault: restore"] --> check["answerCheck"] --> receipt["signed receipt"]
  end
  subgraph cloud["Cloud"]
    logic["Firebase AI Logic + App Check"] --> gemini["Gemini (ONLY_IN_CLOUD)"]
  end
  gate -- "sealed text only" --> logic
  gemini -- "sealed answer" --> restore
```

## Security model

| Attack | What stops it | Where it is tested |
|---|---|---|
| A name, number, key or illness in plain text | Rules, names, labels, tables, six country packs, Nano | [`corpus`](src/redteam/corpus.test.ts), [`eval`](src/redteam/eval.test.ts) |
| The same data in base64, hex, entities, look-alike letters, invisible characters | Decoded first, then read; long unreadable blocks are sealed whole | [`encoded`](src/redteam/encoded.test.ts) |
| Something is missed | Lock 1 (no real value, even decoded), lock 2 (all rules again), Nano's second opinion, "what left your device" | [`core`](src/core/core.test.ts), [`audit`](src/redteam/audit.test.ts) |
| Hidden text in a file, a black box over a name | Pages are drawn; a word without ink is not read | [`documents`](src/core/documents.test.ts), [`office`](src/redteam/office.test.ts), [`samples`](src/core/samples.test.ts) |
| A file that says "ignore your rules" | It is marked as data; links are never restored; the answer is checked. A model can still be fooled, so no protection depends on it | [`documents`](src/core/documents.test.ts), [`probe`](src/redteam/probe.test.ts) |
| The answer carries your data away in a link or image | Twins inside links stay twins; images never load | [`probe`](src/redteam/probe.test.ts), [`markdown`](src/ui/chat/markdown.test.tsx) |
| A paste that freezes the tab | Every pattern is linear, with bombs as tests | [`audit`](src/redteam/audit.test.ts) |
| A copy of the page's storage (a backup, an export, another script's dump) | The vault is stored encrypted; its key is a browser key that cannot be exported | [`secureStore`](src/core/secureStore.test.ts) |
| Someone else's site using our Gemini quota | App Check, limited-use tokens; a production build without it refuses to call the cloud | [`models.ts`](src/ai/models.ts) |
| A zip bomb, XXE, a renamed program | Caps while unpacking, no DOCTYPE, content checked | [`documents`](src/core/documents.test.ts) |

Not covered: a computer that is already taken over, another extension reading the screen, and whatever no detector recognises.

## Proof, with its limits

<table>
  <tr>
    <td width="33%"><a href="BENCHMARK.md"><img src="docs/readme/proof-attacks.svg" width="100%" alt="52 of 53 attacks stopped by the rules alone. Our own attack lab; the one miss is published."></a></td>
    <td width="33%"><a href="docs/EVAL.md#rules--gemini-nano-chrome"><img src="docs/readme/proof-nano.svg" width="100%" alt="80.3 to 94.4 percent of private values found, rules then rules plus Nano: 355 of 376, held-out sample of 180 documents, one laptop, one Chrome."></a></td>
    <td width="33%"><a href="docs/EVAL.md"><img src="docs/readme/proof-rules.svg" width="100%" alt="81.8 percent found by the rules alone on 2,843 held-out documents; 47.6 percent before this work; 64.9 percent on real Wikipedia names."></a></td>
  </tr>
</table>

Documents are split in two by a hash. We improve on one half and only score the other. Nano also doubles the false alarms in the sample (58 to 115 in 9,003 words); they cost readability, not privacy. Everything is in [docs/EVAL.md](docs/EVAL.md), misses included, and the **Try to break it** tab attacks Airlock live with 53 tricks and shows the one that gets through.

## Two ways in

| | ChatLock, the web app | The Chrome extension (preview) |
|---|---|---|
| Where | [airlock-97855.web.app](https://airlock-97855.web.app) | On chatgpt.com, claude.ai and gemini.google.com |
| The AI that answers | Gemini in the cloud, through Firebase AI Logic | The site's own: OpenAI, Anthropic or Google |
| Where you write | ChatLock | Airlock's own panel, which the site's page cannot read |
| On the device | Rules + Gemini Nano, through Firebase AI Logic | The same engine |

The extension's content script loads before the site's own scripts. It keeps real text out of the site's box, writes only the sealed text there, presses send, and the panel restores the answer. How it works, how to load it, the live checks and their limits: [extension/README.md](extension/README.md).

## What it reads

<img src="docs/readme/formats.svg" width="100%" alt="Read on the device: PDF, scans, Word, old .doc, Excel, PowerPoint, OpenDocument text, sheets and slides, RTF, email, images, text, CSV, JSON.">

Files are read in the browser and never uploaded; their names never leave either. Images: a painted-over copy, checked again, or only the text in them.

## Try it in 60 seconds

**Nothing to install:** open [airlock-97855.web.app](https://airlock-97855.web.app), press **Start a protected chat**, and send this (invented data):

> Write to Salma Ouazzani, IBAN MA64 0115 1900 0001 2050 0053 4921. Diagnosis: asthma. Ask her to come on Monday.

Then press **3 protected** under your message to see exactly what left your device.

**On your machine** (Node 24, as in CI; the folder name matters on Windows, because the repository's name ends with a dot):

```bash
git clone https://github.com/ikaymane/AirLock-Use-any-AI.-Keep-every-secret..git airlock
cd airlock
npm ci
npm run dev          # http://localhost:5173
```

**The Chrome extension:**

```bash
npm run build:ext    # builds extension/dist
```

Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, choose `extension/dist`, then open chatgpt.com, gemini.google.com or claude.ai and write in the Airlock panel.

Without any key, everything on the device works: inspect, seal, gate, files, the attack lab, and Gemini Nano if your Chrome has it. Sending to Gemini needs a Firebase project:

<details>
<summary>Firebase setup (about 10 minutes)</summary>

1. Create a Firebase project and a **Web app**. `cp .env.example .env.local` and paste the config.
2. Open **AI Logic** and enable the **Gemini Developer API**.
3. Set up **App Check**: register the web app with **reCAPTCHA Enterprise**, put the site key in `VITE_RECAPTCHA_ENTERPRISE_KEY`. For localhost set `VITE_APPCHECK_DEBUG=true` and register the debug token printed in the console (App Check, Manage debug tokens).
4. Optional: `VITE_CLOUD_MODEL`.
5. `npm run build && firebase deploy --only hosting`
</details>

<details>
<summary>Turning on Gemini Nano (optional)</summary>

Chrome desktop 139 or newer, about 22 GB of free disk, and a GPU with more than 4 GB or 16 GB of memory ([Chrome's guide](https://developer.chrome.com/docs/ai/get-started)). In ChatLock press **Turn on Gemini Nano**. The sidebar then says *Gemini Nano + rules, on this device*.
</details>

```bash
npm test             # unit tests, red team, invariants
npm run bench        # regenerates BENCHMARK.md
npx playwright install chromium --only-shell   # once
npm run e2e          # screen tests: the real app in a browser, the cloud mocked
```

### Three files to try

Attach them in ChatLock, then open "what left your device". Nobody in them exists.

| File | The trick | What should happen |
|---|---|---|
| [contract-black-box.pdf](public/samples/contract-black-box.pdf) | A name and passport under a black box, a white note | Both left out; the client becomes a twin |
| [letter-hidden-text.docx](public/samples/letter-hidden-text.docx) | Hidden text, white text | Left out |
| [staff-hidden-column.xlsx](public/samples/staff-hidden-column.xlsx) | A hidden salary column, a hidden sheet | Left out; names, emails and badges sealed |

## Code map

```
src/ai/models.ts          the ONLY place models are created: ONLY_ON_DEVICE and ONLY_IN_CLOUD
src/core/detect/          rules, shapes, labels, tables, names, country packs, decoding, Nano
src/core/vault.ts         realistic twins, consistent, collision-safe; seal and exact restore
src/core/gate.ts          double lock + Nano's second opinion
src/core/docs/            one reader per format: what is seen is read
src/core/image.ts         OCR, painted-over copies, second reading
src/core/answerCheck.ts   checks on the way back in
src/core/receipt.ts       SHA-256 receipts, chained and signed
src/core/secureStore.ts   keys that cannot be exported, forgetting
src/core/pipeline.ts      the seven steps, router events, offline queue
src/redteam/              53 attacks, 30 disguises, real documents, public datasets
src/ui/chat/              ChatLock; src/ui/ dashboard, attack lab, landing page
extension/                the Chrome extension: guard, courier, panel, site adapters
```

Tests enforce that only `models.ts` may create a model, that nothing calls Chrome's Prompt API directly, and that the cloud side only ever receives sealed text. How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md).

## Honest limits

- The gate can only stop what some detector sees. That is why you can read what left, every time, and why the attack score is published with its leak.
- Names in free text with no cue and no known first name are the main miss without Nano.
- If the cloud model reshapes a twin, it cannot be put back. Airlock tells you instead of guessing.
- An illness is swapped too, so advice about it would be about another one. ChatLock says so before sending, and **Keep it** sends that illness as written (names and numbers stay sealed).
- Printed text only in images: no faces, signatures or handwriting; OCR in English, French and Arabic. An Arabic name with no known first name, title or label is missed.
- In Word and OpenDocument, a paragraph a drawn shape *could* cover is left out; only a PDF says exactly what is covered.
- Nano's answers change from run to run: 92.8, 94.4 and 94.9 % in three runs on the same sample, all in [EVAL](docs/EVAL.md#rules--gemini-nano-chrome).
- Nano through the SDK opens a session per prompt: about 0.8 s more than a warm one on the test laptop.
- Receipts are kept on the device. For hard proof, compare `outboundSha256` with your network logs.

## Roadmap

Taking the Chrome extension from preview to a store release, an Android app, and an enterprise policy console.

## Team and licence

<p align="center">
  <a href="https://github.com/ikaymane"><img src="docs/readme/team-aymane.svg" width="49%" alt="Aymane, @ikaymane. Built: web app, architecture, UI. Security: vault and twins, double lock, document readers, Gemini Nano."></a>
  <a href="https://github.com/Nassimegha"><img src="docs/readme/team-nassime.svg" width="49%" alt="Nassime, @Nassimegha. Built: Chrome extension. Security: six country packs, checksums, 42-text test corpus."></a>
  <a href="LICENSE"><img src="docs/readme/licence.svg" width="98.5%" alt="Apache License 2.0. Use it, change it, share it. Geist typeface by Vercel, OFL."></a>
</p>

The Chrome extension is in [`extension/`](extension/), in this repository. It is a preview next to the web app, which stays the entry's main path to Gemini.
