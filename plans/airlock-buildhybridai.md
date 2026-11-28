# Blueprint: Airlock for #BuildHybridAI 2026 (rev 3)

## STATUS: 2026-11-28 (branch `feat/airlock-web-mvp`, local, not pushed)

**Built and tested (15 unit tests + benchmark):**
- S1 code (minus Firebase project setup)
- S2, S3, S4, S5, S6, S7
- Offline queue
- "How it works" tab
- README and BENCHMARK.md

The rules tier alone stops **25/26** attacks.

**Remaining: needs a human with the Firebase account**
1. Push the branch to the repo. Nassim must add the teammate as a collaborator first.
2. Firebase setup:
   - create the project
   - enable AI Logic with the Gemini Developer API
   - App Check with reCAPTCHA Enterprise, plus a debug token for local runs
   - fill in `.env.local`
3. Verify a real cloud round-trip, then verify the Nano tier on a Chrome machine where Nano is enabled.
4. Deploy with `firebase deploy --only hosting`, then smoke-test in a clean Chrome profile.
5. Record the video (S8a), then fill in the Devpost form (S8b).

### Weak points turned into strengths (now implemented)

| Risk | What we built |
|---|---|
| Judges lack Nano | Tiered detection. Rules + policy work everywhere (25/26 attacks stopped). The Nano chip shows the tier. Detection never falls back to the cloud: the local model is ONLY_ON_DEVICE, and any non-`on_device` result is refused. |
| Gate blind spot | Double lock: (1) real-value scan, separator- and accent-insensitive; (2) full rules re-scan of the sealed text. Plus a Nano second opinion, the human "What Google sees" review, one-click "Seal selection", and gate suggestions. |
| Unseal fragility | Single-pass, word-bounded restore that tolerates separators (a reformatted phone number still restores). Altered placeholders are flagged in the Answer check. Name parts are mapped too. Fakes never collide with the input. |
| "Universal" claim | Five shields, each demoable: personal data, secrets, company policy, answer check, audit receipts. |
| Extension rules risk | The core is platform-agnostic TypeScript. The extension and Android stay on the roadmap, and the judged flow is the web app. |
| Hash chain not tamper-proof | Called an "integrity record". The SHA-256 can be matched against proxy logs, and "Verify chain" is a button. |

---

**Objective:** ship a working Airlock web app that judges can test, and submit it to the #BuildHybridAI Devpost hackathon before the deadline.

**Key facts**
- **Hard deadline:** Mon Nov 30 2026, 2:00 PM PST (= 22:00 UTC = 23:00 Morocco time).
- **Code freeze:** Nov 30, 11:00 PST. **Submit by:** 13:00 PST.
- **Plan date:** Sat Nov 28 2026. That leaves about 2.5 working days for a team of 2:
  - **A** = Nassim, the repo owner
  - **B** = the teammate
- **Repo:** https://github.com/Nassimegha/airlock. At plan time it contains only `LICENSE` (Apache-2.0) and `README.md`. If A has local code, Step 0 pushes it, and the later steps adapt to that code instead of re-scaffolding.

## Hackathon constraints

These come from public summaries. **Confirm them on the official Devpost rules page in S0.**

1. **All AI inference goes through Firebase AI Logic.** Calls must be real, with no mocks.
2. **On-device platform:** Web/Chrome with Gemini Nano. Android with Nano 4 and iOS with Foundation Models are also allowed.
3. **Firebase App Check is required.** A debug token is allowed.
4. **Deliverables:**
   - English UI
   - setup and run instructions
   - public repo with an OSS license
   - public YouTube demo of **≤ 3 minutes**
5. **Judging:** four criteria with equal weight: Implementation, Design, Impact, Originality.
6. **Prizes:** 1st $10k, 2nd $7k, 3rd $4k, plus **Best Web $3k**, Best Android, and Best iOS.
7. **Prior work and team:** a project started before the contest must disclose its prior work. Every team member must be registered on the Devpost team.

## Verified Firebase AI Logic facts

Checked against firebase.google.com/docs/ai-logic/hybrid-on-device-inference on 2026-11-28.

- **Modes:** `InferenceMode.PREFER_ON_DEVICE | ONLY_ON_DEVICE | PREFER_IN_CLOUD | ONLY_IN_CLOUD`.
  - `ONLY_ON_DEVICE` **throws when Nano is unavailable.**
  - It also **waits on an unfinished model download**, which can hang the app.
- **On-device capabilities:** supports structured output (JSON and enum). It is single-turn only, has no tools, and accepts at most about 9,216 tokens.
- **Requirements:** Firebase JS SDK ≥ 12.5.0, Chrome ≥ 139, and a `chrome://flags` setting.
  - `initializeDeviceModel()` needs a **user gesture**.
- **Still unverified:**
  - the exact config keys (`onDeviceParams` and the schema field)
  - how App Check interacts with on-device calls
  Check both in S1.
- **Cloud model:** use the docs' current default (`gemini-3.5-flash-lite` at review time; do not use the retired 2.5 models).

## Scope (locked)

| In | Out / stretch |
|---|---|
| Web app (Chrome desktop) | Android app |
| Text input | Image redaction (X2) |
| Rules + Nano detection, **rules-only as the always-on path** | Chrome extension (X1, "roadmap preview") |
| Leak gate, router panel, privacy receipt | Encrypted vault storage, receipt hash chain |
| "Try to break it" + ~40-sample benchmark | Multi-user / admin backend |
| EN, FR and Moroccan (MA) PII formats | French NIR, IPv6 |

**Most judges will not have Nano enabled.** The app must be safe and useful in rules-only mode. Nano is an upgrade path, shown with a status badge, and the demo video is recorded on a machine with Nano.

## Invariants (check after every step)

- **I1. Raw input stays on the device.**
  - Raw user text never reaches a model call that can go to the cloud. Detection uses `ONLY_ON_DEVICE`, wrapped in a **timeout (≤ 8 s)**.
  - If Nano is unavailable, still downloading, or times out, detection falls back to rules only. **It never falls back to the cloud.**
  - Raw text also never goes into `console.*`, error reports or analytics. Log span types and counts only.
- **I2. Only sealed text goes to the cloud.** The cloud call gets sealed text only, and only after the leak gate passes. The gate is **defense in depth, not a guarantee**: it can only catch values that something detected. Say this honestly in the README and UI.
- **I3. Unsealing is deterministic.** Unseal is a single regex pass with word boundaries over a bijective map. No LLM rewrites the answer. Fakes that come back unrestored are flagged to the user.
- **I4. No real PII anywhere public.** The repo, tests, screenshots and demo use synthetic data only.
- **I5. Main stays green.** `npm run build` and `npm test` pass on `main`.

## Ownership and dependency graph

```
S0 (A+B, 30 min)
 └─ S1 scaffold, types, AI Logic, App Check, DEPLOY (A, strongest model)
      ├─ S2 detectors (B) ───────────────┐
      ├─ S3 vault (A) ───────────────────┤
      │                                  └─ S4 pipeline + gate + router (A, strongest model)
      │                                        └─ S6 Try-to-break-it + bench (A)
      ├─ S5 UI shell on stub events from src/types.ts (B, after S2) ── wires to S4 when merged
      │     └─ S7 policy pack (B, if time)
      └─ S8a video Nov 29 evening (both) → S8b README + Devpost Nov 30 morning
Stretch: X1, X2 only if S8a is done by Nov 29 22:00 PST
```

- **Files that cannot be edited in parallel:**
  - `src/types.ts` is frozen after S1. A change to it needs a heads-up message to the other teammate.
  - S5 imports types only, never pipeline internals.

**Schedule (PST)**
- **Nov 28:** S0 and S1 (including the first deploy), then S2 ∥ S3.
- **Nov 29:**
  - morning: S3 → S4 (A); S2 → S5 shell (B)
  - afternoon: S6 (A); S5 wiring and polish (B)
  - evening: record the video (S8a)
- **Nov 30:**
  - morning: S7 if there is time; README, final deploy, Devpost form
  - 11:00: code freeze
  - 13:00: submit

**Workflow:** one branch and PR per step (`step/N-name`). Review is light: the other teammate runs the verify commands and skims, then squash-merges. Without gh or CI, commit directly to `main` with the step number in the message.

---

## S0. Rules and access *(A+B, 30 min, blocking)*

- **A:**
  - Push any existing code.
  - Add B as a repo collaborator.
  - Add B to the Firebase project (Editor role).
- **Both:**
  - Register on Devpost and join the team.
  - **Read the official rules, overview and dates pages.** Correct the constraints above if they differ, and check whether the Best Web category has to be selected.
- If anything predates the contest, write `PRIOR_WORK.md`.

**Exit:** B can push a branch, and both have confirmed the rules.

---

## S1. Scaffold, types, Firebase AI Logic, App Check, first deploy *(A, strongest model, ~3.5 h)*

**Context.** Airlock is a Vite + TypeScript (React) web app. Every model call goes through `firebase/ai` (Firebase AI Logic, SDK ≥ 12.5.0). Judges cannot use a debug token, so the **deployed URL with reCAPTCHA App Check** must work from day 1.

**Tasks**
1. **Scaffold.** Run `npm create vite@latest` (react-ts) and add Vitest.
2. **Firebase project.** Enable AI Logic (Gemini Developer API), App Check and Hosting.
   - Keep the config in `.env.local` (git-ignored) and commit `.env.example`.
   - Register reCAPTCHA Enterprise/v3 for `*.web.app`, and use a debug token on localhost.
3. **Shared types: `src/types.ts`.** Write the contract both teammates build against:
   - `Span {start, end, type, value, source: 'rule'|'nano'|'policy', confidence}`
   - `EntityType` (enum)
   - `RouterEvent {step, where: 'device'|'cloud', reason, ms, bytesOut}`
   - `RunResult {input, spans, sealed, answerSealed, answer, unrestored[], events[], gate}`
   - `Receipt`
4. **Model factories: `src/ai/models.ts`.** This file is the only place that may call `getGenerativeModel`; a grep check in `npm test` enforces it.
   - `getLocalModel()` returns a model with `ONLY_ON_DEVICE` and a timeout wrapper.
   - `getCloudModel()` returns a model with `ONLY_IN_CLOUD` and the current default flash model.
5. **Availability: `src/ai/availability.ts`.**
   - Show the Nano status badge (ready / downloadable / downloading / unavailable).
   - Add a **"Enable on-device AI" button** that calls `initializeDeviceModel()` on a user gesture.
6. **Smoke page.** Run "say hi" on the local model and on the cloud model, and show which one answered.
7. **Deploy.** Run `firebase deploy --only hosting` and open the hosted URL in a clean Chrome profile.

**Verify**
- `npm run build` succeeds.
- On localhost and on the hosted URL, the cloud call works under App Check.
- In Nano-enabled Chrome, the local call works.
- In a browser without Nano, the local call fails within the timeout with a clean message.

**Rollback.** If hybrid mode is blocked, stop and decide as a team. Calling Chrome's `LanguageModel` directly may break the "all inference through Firebase AI Logic" rule.

---

## S2. Detector core *(B, ~5–6 h)*

**Context.** Pure TS in `src/detect/`, returning `Span[]` from `src/types.ts`. Rules do the heavy lifting; Nano adds fuzzy entities such as person names, organizations and addresses. Nano is called only through `getLocalModel()`.

**Tasks**
1. **Rule detectors**, normalised for spaces, dots and dashes:
   - email, including obfuscated forms such as `name at domain dot com`
   - phone numbers: E.164, FR, and MA (`+212`, `06…`, `07…`)
   - IBAN (mod-97 check) and Moroccan RIB (24 digits)
   - card number (Luhn check)
   - Moroccan CIN (`[A-Z]{1,2}\d{5,6}`) and US SSN
   - IPv4, and URLs carrying tokens
   - API-key-like strings (`sk-…`, `AIza…`, long hex or base64)
   - dates of birth
2. **Name heuristic (rules-only path).** Detect capitalised tokens after cues such as "Mr", "Mme", "Dear" or "Bonjour", and match against a small local list of first names (MA/FR/EN). This keeps names covered without Nano.
3. **Nano NER.**
   - Use the structured-output JSON schema, and chunk input under the token limit.
   - Map results back to offsets with normalised search.
   - Spans from Nano are optional extras.
4. **Merge spans.** Overlaps resolve to the longest span, with type priority breaking ties.
5. **Tests.** Write ≥ 40 synthetic cases across EN, FR and MA. Nano cases go in a manual `npm run test:nano` page.

**Exit:** `detect(text, {useNano, policy}) → Promise<Span[]>` is merged.

---

## S3. Seal / unseal vault *(A, ~5 h)*

**Context.** Code lives in `src/vault/`. Each detected value is replaced with a realistic, consistent fake, so the cloud model's reasoning still holds and the answer can be mapped back.

**Tasks**
1. **Surrogates.**
   - **Names:** draw from local MA/FR/EN lists. Matching gender and culture is a nice-to-have; cut it first if time runs short.
   - **Email and phone:** keep the format but use reserved ranges, such as `@example.com` and reserved number blocks.
   - **IBAN and card:** use published test values only. A number that merely passes the checksum could be a real account.
   - **Dates:** shift by one offset per session. This keeps intervals, but weekdays and holidays may not match, so document that.
   - **Organizations and codenames:** replace with `PROJECT-<animal>` or a fake company name.
2. **Collision safety.**
   - A fake must **never appear in the input** or among the other fakes. Regenerate on collision.
   - Name parts get mapped too: if "Youssef Alami" maps to "Karim Bennani", then "Youssef" alone must map to "Karim".
3. **Session map.**
   - The map is bijective and stable across turns.
   - It is persisted in IndexedDB as plain local storage on the device, so queued messages and page reloads can still unseal. Encryption is a stretch goal.
   - It is never sent anywhere.
4. **`seal(text, spans)`.** Replace **every normalised occurrence** of each real value, not only the detected spans.
5. **`unseal(answer, map)`.**
   - Use one combined regex with word boundaries, longest alternatives first, and a case-insensitive pass.
   - Return `unrestored[]` listing any fake tokens that are still present, for example when the cloud model reformatted a phone number.
6. **Tests.**
   - Round-trip: unsealing the sealed text returns the original.
   - Consistency across two messages.
   - A partial name occurrence.
   - Collision cases.
   - No real value appears in the sealed text.

---

## S4. Pipeline, leak gate, router, offline *(A, strongest model, ~3 h; needs S1–S3)*

**Context.** `src/pipeline/run.ts` composes the four steps and produces a `RunResult`. Its events drive the router panel and the receipt.

**Tasks**
1. **Steps.**
   - **Detect** (local, with timeout).
   - **Seal.**
   - **Gate:** blocks the send and shows the reason if either check finds something:
     - (a) rules re-run on the sealed text find an entity that is not a known fake
     - (b) a normalised scan finds any real value or real name part from the map
   - **Pass:** cloud call. Instruct the model: "Identifiers are placeholders; repeat them verbatim, do not reformat."
   - **Return:** unseal, then surface `unrestored`.
2. **Router events.** Each event gives a plain reason. Examples:
   - "Detection on device: raw text never leaves"
   - "Nano unavailable → rules-only detection, still on device"
   - "Reasoning in cloud: sealed, gate passed, needs larger model"
3. **Offline.** Detect and seal still work offline. The sealed prompt is queued in IndexedDB and auto-sent on the `online` event. Unsealing uses the persisted map. If time runs short, keep only the offline detection demo and drop the queue.
4. **Tests.**
   - A fake cloud adapter, used in unit tests only.
   - An injected leak gets blocked.
   - A missed entity is documented as a known limit.

---

## S5. UI and privacy receipt *(B; shell after S2 on stub `RunResult`, wiring once S4 merges; ~5 h)*

**Context.** Design is 25% of judging. The core view is three synchronized panes:
- **You typed:** spans highlighted by type.
- **Google saw:** the exact outbound payload, captured at the adapter.
- **You got back:** the unsealed answer, with any unrestored fakes underlined in a warning colour.

**Tasks**
1. **Main view.**
   - Chat layout, plus an X-ray toggle for the three panes.
   - Router timeline with device and cloud chips, a reason and timing for each step.
   - Nano badge and enable button.
   - Offline banner.
2. **Privacy receipt** (modal plus JSON download). It contains:
   - time
   - entity counts by type, never values
   - the exact outbound payload, with its SHA-256
   - model and mode for each step
   - the gate result
   Call it an "integrity record", not "tamper-proof".
3. **Sample prompts.** Three one-click samples, all synthetic: an HR email, a client contract, and a French support ticket.

**Exit:** a first-time user understands the product in about 10 seconds.

---

## S6. "Try to break it" and benchmark *(A, ~3 h; needs S4)*

1. **Attack set.** About 25 tagged attacks:
   - obfuscated email and phone numbers
   - spelled-out digits
   - Arabic-script names, and Darija in Latin script
   - entities split across lines
   - base64-encoded IDs
   - an API key inside a code block
   - PII inside a URL
   - mixed FR/EN text
2. **Button.** Runs a random attack, or the user's own text, and shows one of: **caught by detector / caught by gate / leaked**. Honest leaks build credibility.
3. **Benchmark.** About 40 labeled synthetic samples, measured in two configs: rules only, and rules + Nano.
   - Report recall and precision per type, plus the gate catch rate.
   - Write the results to `BENCHMARK.md`; they go into the video and README.

---

## S7. Company policy pack *(B, ~1.5 h, if time)*

- Settings to paste term lists and regexes, such as client names, project codenames and internal hostnames.
- Stored locally, and fed into `detect` as `source:'policy'`.
- Ships with a synthetic demo pack: "Project Falcon", "ClientCo".

---

## S8. Ship

**S8a: video (Nov 29 evening, both, on a machine with Nano enabled).** Maximum 3:00, uploaded to YouTube early so processing finishes. Running order:

| Start | Segment | Length |
|---|---|---|
| 0:00 | Hook: "Companies ban AI because of leaks" | 20 s |
| 0:20 | Live three-pane flow on an HR email | 60 s |
| 1:20 | Router panel and receipt | 30 s |
| 1:50 | "Try to break it" live | 30 s |
| 2:20 | Offline detection | 20 s |
| 2:40 | Benchmark numbers and pitch line | 20 s |

**S8b: Nov 30 morning.**
1. **Final deploy**, then a smoke test in a clean Chrome profile.
2. **README in English.** It covers:
   - pitch
   - architecture diagram
   - **why each step runs where it does**
   - setup (`.env.example`, Firebase, App Check debug token)
   - **judge instructions:** Chrome version, how to enable Nano, and what rules-only mode does without it
   - benchmark table
   - **honest limitations:** the gate only catches what detection finds, and fakes can come back reformatted
   - prior-work disclosure
3. **Devpost form:** description, built-with list, repo, video, live URL, and the Best Web category. **Submit by 13:00 PST.**

---

## Stretch (only if S8a is done by Nov 29 22:00 PST)

- **X1. Chrome extension preview.** Seal on submit on chatgpt.com, claude.ai and gemini.google.com, and unseal in the page.
  - **Rules risk:** the cloud model there is not called through Firebase AI Logic. Present it as a roadmap item only.
- **X2. Image redaction.** OCR the image (Tesseract.js), box the PII, blur it, then send the blurred image.

## Mutation protocol: cut order when behind (check Nov 29 at 14:00 and 18:00 PST)

1. X1 and X2
2. S7
3. The offline queue (keep the offline detection demo)
4. Gender-aware names
5. The benchmark, cut to about 20 samples
6. S6, cut to the button only

**Never cut:** S1 deploy, the S4 gate, the S5 three-pane view, S8.

Log every change below with time and reason.

## Change log

- **2026-11-28 rev 1:** plan created.
- **2026-11-28 rev 2:** applied the adversarial review:
  - Nano hang/timeout, the user-gesture download, and rules-only as the primary path
  - the gate blind spot made explicit
  - unseal collisions, word boundaries and unrestored flags
  - persistent map for the queue
  - cloud model name fixed
  - deploy and App Check moved to S1
  - shared types in S1
  - ownership rebalanced
  - video moved to Nov 29
  - reserved test card/IBAN values
  - no raw text in logs
- 2026-11-28 rev 3: MVP built on branch feat/airlock-web-mvp; status section added at top.
