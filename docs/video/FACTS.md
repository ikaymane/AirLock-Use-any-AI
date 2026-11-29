# Facts shown or said in the film

Every number and claim, and the line it comes from. If a line changes, the film must change.

| In the film | Source |
|---|---|
| The message, the three values, "3 will be protected" | Real capture of ChatLock (`npm run dev`), invented data; the IBAN is the published Moroccan example |
| What left: Nadia Mernissi, MA00 6024 9195 9437 9984 6500 3740, lower back pain | The request really sent to Gemini in that capture (the app's own twins; random numbers seeded so that the 3D shows the same ones) |
| The answer with the real values back | Real answer of `gemini-3.5-flash-lite`, 29 Nov 2026, same capture |
| A name under a black box, white text on white paper, a hidden column: not read | `public/samples/*`, `src/core/samples.test.ts` |
| "16 hidden left out", "2 hidden left out", "6 hidden left out" | Real capture with the three sample files |
| "It reads a file the way you do" | Documents section of `docs/EVAL.md`; limits: a Word shape can hide a visible paragraph too, scans are read by OCR |
| 30 disguises, 22 readable on the first run, 0 now | `docs/EVAL.md` "Documents", `src/redteam/encoded.test.ts` |
| 52 / 53 attacks stopped, rules alone | `BENCHMARK.md` |
| 80.3 % to 94.4 % of private values found; 355 of 376; held-out sample of 180 documents; rules + Gemini Nano | `docs/EVAL.md` "Rules + Gemini Nano" (run of 29 Nov 2026 through Firebase AI Logic; the run before gave 94.9 %) |
| "What it still misses is in the repo" | `docs/EVAL.md` "Honest limits", `BENCHMARK.md` |
| Six of seven steps on the device | `src/core/pipeline.ts`: inspect, seal, gate, restore, check, receipt on the device; reason in the cloud |
| Firebase AI Logic runs both sides, `ONLY_ON_DEVICE`, `ONLY_IN_CLOUD` | `src/ai/models.ts` |
| Without Nano it still protects you | rules tier: `docs/EVAL.md` (81.8 % on 2,843 held-out documents), `BENCHMARK.md` |
| It never falls back to the cloud with your real words | `src/ai/models.ts` (three locks), `src/ai/models.test.ts` "raw text never reaches the cloud". It is about detection: what no detector recognises is still sent |
| airlock-97855.web.app | the Hosting site of the project (redeploy pending: see `docs/night/DEPLOY-CHECKLIST.md`) |

Not said on purpose: "all 92 unusual names sealed". A second, harder file on 29 Nov did not reproduce it (`docs/EVAL.md`, "Long documents").
