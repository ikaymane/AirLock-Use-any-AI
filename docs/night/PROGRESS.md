# Night progress (resume from here)

State on 29 Nov 2026, 06:35 local.

| Part | State |
|---|---|
| P0 | Done and proven in Chrome: branch `fix/nano-firebase`, merged into `night/submission` |
| Book | `Airlock-video/out/Airlock-Book.pdf` (rebuild: `node Airlock-video/book/build.mjs --png`) |
| Film | v1 complete: `Airlock-video/out/airlock-launch-v1-1080p30.mp4`. Then quality loop, 1080p60, thumbnails, YOUTUBE.md |
| README | Written; pictures by `python scripts/readme/build.py --loops` (needs `Airlock-video/film`) |
| Pack | SUBMISSION, samples, CI, CONTRIBUTING, DEPLOY-CHECKLIST done; polish of `#/chat` at 375 px and the landing line to do |

Film commands (in `Airlock-video/film`): `python scripts/retime.py af_heart`, `python scripts/mix.py && cp audio/mix.wav public/mix.wav`, `node scripts/render.mjs stills 0-160 --step 2 --cols 8`, `node scripts/render.mjs video ../out/airlock-launch-1080p60.mp4 --comp Film60 --crf 16`.
README check: `node scripts/readme-shot.mjs` (light, dark, 1280, 390).
