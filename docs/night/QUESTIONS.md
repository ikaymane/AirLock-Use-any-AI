# Decisions taken while you slept (change any of them)

| # | Question | What I did | Yours to decide |
|---|---|---|---|
| 1 | Merge `fix/nano-firebase`? | Proven in your Chrome, merged only into `night/submission`. Not pushed. | Merge to `main`, push |
| 2 | Deploy? | Not done. `docs/night/DEPLOY-CHECKLIST.md`. The new CSP (`connect-src data:`) is needed for Nano to read images on the live site. | Deploy |
| 3 | The two PDFs you deleted in the main checkout (`Airlock-Explained.pdf`, `Findings Explained.pdf`) | Left alone there. On the night branch only the hidden properties of `Findings Explained.pdf` were removed. The old version, with your full name in its properties, is still in the public git history. | Delete both files? Rewrite history? (I would delete the files and leave the history) |
| 4 | Voice | Kokoro `af_heart` (Apache-2.0), 0.77 speed, about 140 words a minute. The other three were generated only as two-line tests; I cannot hear, so the choice rests on the model's own grade and on a transcriber understanding every line. | Keep, or record your own: `docs/video/VOICEOVER.txt` |
| 5 | Film length | 2:41 instead of 2:20 to 2:35 (limit 3:00): at a calm pace the script needs it. | Cut? |
| 6 | Number in the film | 94.4 % (tonight's run through Firebase), not 94.9 % (the older one). | - |
| 7 | "All 92 unusual names sealed" | Not used anywhere new: a second, harder file tonight did not reproduce it. `docs/EVAL.md` says both. | - |
| 8 | A shot killed | The document that "turns to dust": the code only asks Gemini to ignore orders in files, so the picture would promise too much. | - |
| 9 | Landing page | It now mentions files (one line, see PROGRESS). The rest untouched. | - |
| 10 | Devpost text | Places marked CHECK: the test count, the dates, Nassime's earlier prototype. | Check, paste |
| 11 | GitHub About box must show the licence; both teammates on Devpost | Cannot do it for you. | Do it |
| 12 | App Check debug token | It appeared once in this session's local log while I checked network requests in your Chrome (never committed, never sent anywhere). | Optional: rotate it in the Firebase console |
| 13 | Scheduled tasks `airlock-night-relay-a/b` (unused) and `airlock-addon-backup` | Left as they are. | Remove |
| 14 | Tonight's fixes beyond P0 | Half-sealed names at the gate; titles in Nano's items; a request listed as a person; the seventh card; three error texts. Each has a test and its own commit. | Review |
