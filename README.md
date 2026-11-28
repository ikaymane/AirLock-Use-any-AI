# Airlock

**The on-device security layer between your company and generative AI.**

> Companies say no to AI because of data leaks. Airlock lets them say yes.

Employees paste names, client details, IDs, bank accounts and API keys into chatbots every day. Many companies respond by banning AI. Airlock keeps the AI and removes the leak. Everything that touches real data runs **on the device** (Gemini Nano + deterministic detectors). Only **sealed** text, where real values have been swapped for realistic fakes, goes to **Gemini in the cloud** for the heavy reasoning. The answer comes back and the real data is put back in, locally.

Built for **#BuildHybridAI 2026**. All AI inference goes through **Firebase AI Logic**, with **App Check**.

## Why hybrid, step by step

| # | Step | Where | Why there |
|---|------|-------|-----------|
| 1 | **Inspect**: find personal data, secrets and company terms | 🔒 Device: Gemini Nano (`InferenceMode.ONLY_ON_DEVICE`) + rules + policy pack | The raw text is the most sensitive thing. It must not touch a server, even to be scanned. |
| 2 | **Seal**: swap each value for a realistic, consistent fake | 🔒 Device | Realistic fakes keep answers good. "Karim" works better than `[NAME_1]`. |
| 3 | **Gate**: double lock on what would leave, then human review | 🔒 Device | Defense in depth. If something slips, the send is blocked. |
| 4 | **Reason** | ☁ Cloud: Gemini (`InferenceMode.ONLY_IN_CLOUD`) | Heavy reasoning needs a large model, and it only ever sees fakes. |
| 5 | **Restore**: map fakes back to real values | 🔒 Device, deterministic | Exact and explainable. No AI rewrites the answer. |
| 6 | **Check answer**: altered placeholders, injected links, risky instructions | 🔒 Device | Security goes both ways. |
| 7 | **Receipt**: SHA-256 of exactly what left, chained | 🔒 Device | Compliance teams (GDPR, Moroccan law 09-08 / CNDP) can audit instead of trusting. |

The **Router** panel shows every step live: where it ran, why, how long it took, and how many bytes left.

### Weak spots we turned into features

- **"Most browsers don't have Gemini Nano."** Detection is tiered. The rules + policy tier runs everywhere and stops 52/53 of our attacks on its own (the one miss, a name in no dictionary, is flagged at the gate). Nano adds fuzzy entities when available. Detection **never** falls back to the cloud: the local model is `ONLY_ON_DEVICE`, and any non-local result is refused.
- **"A leak check can only catch what it sees."** That's true, so Airlock uses a *double lock*:
  1. No real value from the vault may remain. Matching ignores separators and accents.
  2. A full rules re-scan of the sealed text must come back clean.
  3. Nano gives a second opinion.
  4. You see exactly **what Google will see** before sending, and can seal any selection in one click.
- **"Fakes might not come back."** Restoring tolerates reformatting: `+212 6 33 58 70 37` still matches `+212633587037`. If the AI changes a placeholder beyond recognition, the answer check flags it instead of hiding it.
- **"Trust us" is not security.** The **Try to break it** tab attacks Airlock live with 53 tricks: obfuscated emails, invisible characters, look-alike letters, spelled-out numbers, Arabic and Darija names, base64, keys in code, and more. The score is shown honestly, leaks included. See [BENCHMARK.md](BENCHMARK.md).

### Five shields, one layer

🪪 Personal data · 🔑 Secrets · 🏢 Company policy · 🛡 Answer check · 🧾 Audit receipts

Personal-data coverage includes Moroccan, French and English formats: CIN, RIB, +212 numbers, Arabic-script names, Darija cue words.

## Run it

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web config (see below)
npm run dev                  # http://localhost:5173
npm test                     # unit tests incl. invariant checks
npm run bench                # regenerates BENCHMARK.md
```

Without Firebase config, every on-device step still works: inspect, seal, gate, review, Try to break it and the policy pack. Sending to the cloud needs the config.

### Firebase setup (about 10 min)

1. Create a Firebase project, then add a **Web app**. Copy its config into `.env.local`.
2. Open **AI Logic** and enable the **Gemini Developer API**.
3. Set up **App Check**:
   - Register the web app with **reCAPTCHA Enterprise** and put the site key in `VITE_RECAPTCHA_ENTERPRISE_KEY`.
   - For localhost, set `VITE_APPCHECK_DEBUG=true`. Then copy the debug token printed in the browser console into App Check, under Manage debug tokens.
4. Optionally set `VITE_CLOUD_MODEL` to the current default model in the Firebase AI Logic docs.
5. Deploy with `npm run build && firebase deploy --only hosting`.

### Turning on Gemini Nano (optional, for the full tier)

- Use Chrome desktop 139+ and follow the [Chrome built-in AI setup](https://developer.chrome.com/docs/ai/get-started).
- Hardware: about 22 GB of free disk, plus either a GPU with more than 4 GB VRAM or 16 GB RAM.
- In Airlock, click **Enable on-device AI** in the header, which downloads the model. The chip switches to *Gemini Nano on device: ON*.

## Code map

```
src/ai/models.ts          the ONLY place models are created: local = ONLY_ON_DEVICE, cloud = ONLY_IN_CLOUD
src/core/detect/          rules (EN/FR/MA, secrets, base64, spelled digits), names, policy, Nano
src/core/vault.ts         realistic fakes, collision-safe, consistent; seal + deterministic restore
src/core/gate.ts          double lock + Nano second opinion
src/core/answerCheck.ts   checks on the way back in
src/core/receipt.ts       SHA-256 integrity receipts, chained
src/core/pipeline.ts      the 7 steps + router events + offline queue
src/redteam/attacks.ts    "Try to break it" attack set
src/ui/                   React UI: X-ray (3 panes), router, gate, receipts, policy, how-it-works
```

Invariant tests enforce two rules: only `models.ts` may create a model, and the cloud adapter only ever receives sealed text.

## Honest limits

- The gate can only stop what some detector sees. Human review, one-click sealing and the published attack score exist for that reason.
- If the cloud model translates or reshapes a placeholder, it can't be restored automatically, and Airlock tells you so.
- The receipt chain is an integrity record kept on the device. For hard proof, compare `outboundSha256` against your network proxy logs.
- Demo data is synthetic. The real↔fake map is stored in this browser's localStorage and is wiped by **Forget session**.

## Roadmap

The same core can sit behind a Chrome extension on ChatGPT, Claude and Gemini, an Android app, and an enterprise policy console.

## License

Apache-2.0
