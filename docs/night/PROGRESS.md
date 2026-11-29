# Night progress: finished 29 Nov 2026

| Part | State |
|---|---|
| P0 Firebase rule | Proven in Chrome 158. Branch `fix/nano-firebase` (4 commits), merged only into `night/submission` |
| Book | `Airlock-video/out/Airlock-Book.pdf`, 40 pages, 21 chapters, 60 tests; sources and FACTS.md in `Airlock-video/book/` |
| Film | `Airlock-video/out/airlock-launch-1080p60.mp4`, 2:41, -14.0 LUFS, peak -1.3 dBFS; preview, captions, two thumbnails, YOUTUBE.md |
| README | Checked in a GitHub-like page: light and dark, 1280 and 390 px, no overflow, no broken picture, 4.1 MB; Mermaid renders |
| Pack | SUBMISSION, samples (tested with our readers), CI, CONTRIBUTING, DEPLOY-CHECKLIST, landing line, 375 px and keyboard checked |
| Checks | 475 tests in 25 files, `tsc`, build, `npm audit` 0, all green |

## Film scores (last round, my own eyes on contact sheets; nobody has heard it)

| Shot | Score | Why |
|---|---|---|
| 1 Cold open | 8 | Real box, close; values warm on the word |
| 2 Sucked out | 8 | Reads without sound; hard black |
| 3 The ban | 8 | Type becomes door; blades a little flat |
| 4 Title | 9 | The object, one move, title inside the iris |
| 5 The exchange | 9 | 3D values are the ones of the real request |
| 6 X-ray | 8 | Clear; the papers are drawings of our sample files, the chips are real |
| 7 Disguises | 8 | Busy then silent on zero |
| 8 Numbers | 8 | Small print readable; the second plate holds long |
| 9 Seven rings | 8 | Clear; labels small on a phone |
| 10 Logo | 8 | Same frame as shot 1, resolved |

## Not done, not verified

- Vertical teaser: not made.
- 3D is 1600x900 at 30 fps inside a 1080p60 film.
- The voice and music were measured (loudness, peaks, transcription), never heard by a person.
- README on GitHub itself: the animated SVG and WebP can only be confirmed after a push.
- Offline use and use without any key: unit tests only.
- The live site: nothing was deployed.

## Commands

`Airlock-video/film`: `python scripts/retime.py <voice>`, `python scripts/mix.py`, copy `audio/mix.wav` to `public/mix.wav`, `bash final.sh`.
Book: `node Airlock-video/book/story.mjs`, then `node Airlock-video/book/build.mjs --png`.
README pictures: `python scripts/readme/build.py --loops`.
