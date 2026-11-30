# Contributing

## Branches and pull requests

- `main` is what is deployed. Work on a branch (`fix/...`, `feat/...`), open a pull request, wait for CI (types, tests, build), then merge.
- One subject per pull request. Say what a person would notice, and how you checked it.
- The extension lives in `extension/` on its own branch.

```bash
npm ci
npm run dev          # http://localhost:5173
npx tsc --noEmit -p .
npx vitest run       # rewrites the date in BENCHMARK.md: put it back if nothing else changed
npm run e2e          # screen tests (first: npx playwright install chromium --only-shell)
npm run build
```

## House rules

1. **Never weaken the gate.** A check may become stricter. If it stops people too often, fix what it looks at, with a test, not the check.
2. **Only `src/ai/models.ts` creates models**, through Firebase AI Logic: `ONLY_ON_DEVICE` for raw text, `ONLY_IN_CLOUD` for sealed text. Never a "prefer" mode. A test enforces it.
3. **Raw text never leaves the device.** When something is missing (Nano, keys, network), do less. Never fall back to the cloud.
4. **Every regex is linear.** Anchor it, bound its repetitions, and add a bomb to `src/redteam/audit.test.ts` or `encoded.test.ts`.
5. **A twin is never the real value**, is not in the user's text, and belongs to one value only. Restoring gives back exactly what was typed.
6. **Links are never restored**, answers are drawn without HTML and without images.
7. **Measure on documents we did not write.** Improve on the tune half only; read nothing but totals from the held-out half (`docs/EVAL.md`). Publish the misses.
8. **A file is read as the eye sees it.** New format, new hidden thing: add it to `src/core/documents.test.ts`.
9. **No secrets, no real people** in the repository, the tests or the captures. The App Check debug token stays in `.env.local` as `APPCHECK_DEBUG_TOKEN` (no `VITE_` prefix); a build that contains it fails.
10. No new runtime dependency without a reason in the pull request.

## Regenerating things

| What | Command |
|---|---|
| Attack lab results | `npm run bench` |
| Sample files | `python scripts/make-samples.py` |
| README pictures | `python scripts/readme/build.py` |
| Office test files (Windows, Office) | `scripts/make-office-files.ps1`, `scripts/make-shape-files.ps1` |
| Public datasets | `python -I scripts/fetch-eval-data.py .eval-data` |
| Nano measure (Chrome console) | `scripts/nano-eval.js` |
