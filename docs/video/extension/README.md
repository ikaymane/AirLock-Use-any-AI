# Scene 18b: the extension

A 16-second scene for the film "Somebody smaller" (`../STORYBOARD.md`). It shows the Chrome extension, the
part of Airlock that works on the AIs people already use. It goes **between scene 18 and scene 19**, at
1:18.5. Scene 18 ends on "your real words never leave as plan B" and scene 19 opens on "Use any AI. Keep
every secret." The new scene is the "any AI" before it. The film grows from 1:25.2 to 1:41.2.

Same world as the rest of the film: light canvas with the grid, Airlock colours. Red is real and at
risk, blue is a double, navy is home again. The scene starts and ends on a plain light frame, so a hard
cut works on both sides.

| Time in scene | Film time | Picture | Voice (`g` lines in `../VOICEOVER.txt`) |
|---|---|---|---|
| 0.0 to 3.0 | 1:18.5 | Three tabs: chatgpt.com, gemini.google.com, claude.ai, each with a real name in red. The Airlock mark hops from tab to tab; each name turns into a blue double; PROTECTED | Already on another AI? He comes along. |
| 3.0 to 5.6 | 1:21.5 | **Real capture**, chatgpt.com: the camera goes to the Airlock panel. Red ring: "You type here · real" | Type in his panel, not in their box. |
| 5.6 to 7.4 | 1:24.1 | Same capture, the page's own message. Blue ring: "ChatGPT got · doubles" | ChatGPT only gets the doubles. |
| 7.4 to 9.2 | 1:25.9 | Same capture, the panel's answer. Navy ring: "The answer · real again, here only" | The answer turns real. Right here. |
| 9.2 to 12.6 | 1:27.7 | **Real captures**: ChatGPT, Gemini, Claude, each panel saying PROTECTING. "14 languages and scripts on ChatGPT and Gemini" | ChatGPT. Gemini. Claude. Checked live, in real Chrome. |
| 12.6 to 16.0 | 1:31.1 | "The page never holds a real value." plus the panel's "What left your device" receipt. "No network request from the extension itself" | And the page never holds a real value. |

## Files

| File | What |
|---|---|
| `scene-18b-extension.mp4` | the scene, clean (no captions, no sound), 1920x1080, 25 fps, 16.0 s |
| `scene-18b-extension-captions.mp4` | the same with the captions burned in, for review |
| `captions-18b.srt` | captions, timed from the start of the scene (add 1:18.5 in the film) |
| `scene.html` | the scene's source: time-driven, `seek(t)` draws any frame |
| `render.mjs` | renders `scene.html` to MP4 with Playwright and ffmpeg |
| `captures/` | the real captures, cropped so no account, name or history shows |

## Put it in the film

1. Record the six `g` lines of `../VOICEOVER.txt` with the narrator's voice into
   `film2/audio/raw/<voice>/g1.mp3` … `g6.mp3`, like the other lines.
2. In the film timeline, insert `scene-18b-extension.mp4` at 1:18.5 and shift scene 19 by 16.0 s.
   Place the voice lines at the times above.
3. Captions: insert `captions-18b.srt` at 1:18.5 and shift the last two captions of
   `../captions.srt` by 16.0 s.

Without the `film2/` project, ffmpeg can splice it into a rendered film:

```
ffmpeg -i film.mp4 -i docs/video/extension/scene-18b-extension.mp4 -filter_complex "[0:v]trim=0:78.5,setpts=PTS-STARTPTS[a];[0:v]trim=78.5,setpts=PTS-STARTPTS[c];[a][1:v][c]concat=n=3:v=1[v];[0:a]atrim=0:78.5,asetpts=PTS-STARTPTS[x];[0:a]atrim=78.5,asetpts=PTS-STARTPTS[z];anullsrc=r=48000:cl=stereo,atrim=0:16[s];[x][s][z]concat=n=3:v=0:a=1[a2]" -map "[v]" -map "[a2]" -c:v libx264 -crf 18 -c:a aac film-with-extension.mp4
```

(This leaves 16 s of silence for the voice lines and music; mix them in afterwards.)

## Render again

```
node docs/video/extension/render.mjs              # clean
node docs/video/extension/render.mjs --captions   # with captions
node docs/video/extension/render.mjs --still=6.6  # one frame, as PNG
```

To refresh the captures: `npm run live:ext -- chatgpt,gemini,claude en`, then crop
`extension/e2e/shots/chrome-*-en.png` again (never keep a sidebar, account name or history in a crop).
