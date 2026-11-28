# ChatLock — design

Date: 2026-11-28 · Status: approved direction, pending review · Branch: `feat/merge-nassime-detect`

## 1. Intent

ChatLock is the end-user face of Airlock: a chat app that feels exactly like ChatGPT or Claude,
with Airlock running underneath. People type the way they always do and get normal answers with
their real names, numbers and dates in them. Nothing about the experience says "security
software" unless something genuinely needs their decision.

Why now: the hackathon (#BuildHybridAI, Gemini Nano + Gemini cloud) needs a product judges can
*use*, not only a dashboard that explains. It is also the first step toward the startup product;
the browser extension comes after, on the same engine.

Success: a judge opens one link, chats about a realistic HR / medical / banking task, gets a
useful answer with real data restored, and only discovers the protection when they click the
small shield chip and see exactly what left the device.

## 2. Goals, non-goals, anti-goals

**Goals**
- ChatGPT/Claude-grade chat UX: conversation list, streaming answers, markdown, copy, keyboard
  first, responsive, fast.
- Every message goes through the full Airlock pipeline: detect (rules + Nano when available) →
  seal → gate → Gemini (sealed only) → restore → answer check → signed receipt.
- Protection is near-invisible: a shield chip per message; one click shows what left.
- "Inline stop": only when the gate blocks, or a second look suggests a possible unknown name,
  the send turns into a one-line decision with the word highlighted.
- Sharp, professional startup look in the Glacier identity.

**Non-goals (this iteration)**
- Accounts, cloud sync, sharing chats.
- File / image upload, voice, model picker, regenerate / edit message.
- The browser extension.

**Anti-goals (failure even if it "works")**
- Any raw (unsealed) text reaching the cloud, including through the new streaming path.
- A review step on every message, or security jargon in the normal flow.
- Rendering AI output in a way that can exfiltrate data (auto-loaded images, live links with real
  values, raw HTML).
- A half-received fake (placeholder) flashing on screen before the real value is restored.
- New third-party runtime dependencies for markdown or UI (supply-chain surface).

## 3. Constraints

- Same app, same deploy: route `#/chat` inside the existing Vite + React 19 app, Firebase Hosting
  `airlock-97855`. Landing page and dashboard keep working.
- Gemini via Firebase AI Logic only through `src/ai/models.ts` (the only file allowed to create
  models; enforced by a test). Cloud = `ONLY_IN_CLOUD`, sealed text only. Nano = `ONLY_ON_DEVICE`.
- App Check stays mandatory in production builds (fail closed).
- Theme: Glacier tokens from `src/ui/styles.css`; components never hardcode hex.
- All local persistence encrypted with `secureStore` (sealJSON/openJSON), idle crypto-shred
  after 8 h, as today.
- Existing 148 tests + bench stay green.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | New `#/chat` view inside the current app, reusing `AirlockSession`, models, storage and deploy | Fastest; one link for judges; dashboard stays as the "proof" view. Chat UI shares the bundle. |
| B | Separate Vite entry (`chat.html`) sharing only `src/core` | Cleaner split for the extension later, but a second entry point, deploy surface and settings duplication. |
| C | Build the extension (overlay on ChatGPT/Claude) now | That's the planned "after"; it would mean fighting third-party DOMs before we own a working chat. |

Picked A (my call; the user handed over the how and agreed to "inline stop" + "feel light").

## 5. Experience

```
┌────────────────┬──────────────────────────────────────────────────┐
│ ◆ ChatLock     │  Gemini 3.5 Flash Lite ▾          🛡 Protected ● │
│ [+ New chat]   │                                                  │
│                │        you ─ Draft a reply to Julien Moreau      │
│ Today          │              about his sick leave until 15 mars  │
│ · Julien reply │                                  🛡 3 protected ▸│
│ · Q3 invoice   │                                                  │
│ Earlier        │  ◆  Bonjour Julien,                              │
│ · KYC check    │     Suite à votre arrêt maladie …                │
│                │     ⧉ Copy                                       │
│                │                                                  │
│ 🛡 On-device   │  ┌──────────────────────────────────────────┐    │
│   protection   │  │ Message ChatLock…                   🛡 2  ➤│    │
│ Dashboard ↗    │  └──────────────────────────────────────────┘    │
└────────────────┴──────────────────────────────────────────────────┘
```

- **Empty state**: greeting, one-line promise ("Use AI with real client data. It never leaves
  your device unprotected."), 4 starter cards with synthetic realistic tasks (HR letter, invoice
  dispute FR, KYC check IN, medical referral US).
- **Composer**: auto-growing textarea, Enter sends, Shift+Enter newline, Stop while streaming.
  A tiny live shield counter ("🛡 2") shows how many items will be protected (rules only,
  debounced ~150 ms; Nano runs at send).
- **User message**: right-aligned bubble with the user's real text. Under it a shield chip
  "🛡 N protected" (or "🛡 Nothing sensitive"). Click → inline drawer "What left your device":
  the sealed text with each fake highlighted and typed (Person, Date, Health info…), the tier
  (Rules / Rules + Gemini Nano), gate result, receipt hash (short). No real values in the drawer
  except the user's own message above it.
- **Assistant message**: full-width, markdown rendered, streaming with a caret; actions: Copy.
  If the answer check raised flags, a quiet amber line under it ("1 link added by the AI",
  "1 placeholder came back altered") with the detail on click.
- **Inline stop** (rare): on send, if the gate blocks or suggestions exist, the composer area
  becomes a decision bar:
  `⚠ 1 thing needs a look: “Quillet” might be a name.   [Protect & send]  [Send as is]  [Edit]`
  The word is highlighted in the user's draft. "Protect & send" adds it as a manual span and
  re-runs prepare. "Send as is" is offered only for *suggestions*, never when the gate failed
  (a gate failure can only be protected or edited). Enter = primary action.
- **Header**: model label; status pill: "Protected · on device" (green) — tooltip lists the tier
  (Rules + Gemini Nano / Rules), offline state, cloud state.
- **Sidebar**: New chat, conversations grouped Today / Previous 7 days / Older, delete per chat
  (hover ⋯), footer: protection status + "Dashboard ↗" (to `#/app`) + "Forget everything".
- **Mobile** (< 768 px): sidebar becomes a drawer; composer sticks to the bottom.
- **Errors**: cloud not configured / App Check / timeout → assistant-style error bubble with a
  retry; offline → composer disabled with "You're offline. Messages stay on this device."

## 6. How it works

### 6.1 Routing
`Root.tsx` gains a third view: `#/chat` → `<Chat/>` (same door transition). Landing gets a primary
CTA "Open ChatLock"; the dashboard sidebar gets a "ChatLock" link.

### 6.2 Conversations and storage
- One conversation = one `AirlockSession` with its own vault and sealed history.
  `AirlockSession` gains a `storeKey` option (default stays `airlock.session.v2`, dashboard
  unchanged) → `airlock.chat.<id>`.
- Index `airlock.chats.v1`: `[{ id, title, createdAt, updatedAt }]`, **encrypted** with sealJSON
  (titles come from the user's first message and contain real data). Same 8 h idle shred.
- Deleting a chat removes only its blob and index entry. It must NOT call `destroyKey()` (that
  would make every other chat unreadable). `AirlockSession.forget()` gets a flag for this.
  "Forget everything" removes all chat blobs + index and destroys the key.
- Re-rendering a past chat needs no plaintext store: user and model turns come from the sealed
  `history` restored through the conversation's vault; per-turn shield data (counts, tier,
  flags, sealed text) comes from `receipts[i]`.

### 6.3 Pipeline: streaming without weakening the gate
- `CloudPort` gains optional `stream(history, sealed, onText(delta))` → `{ text, source }`;
  `models.ts` implements it with `ChatSession.sendMessageStream` (cloud model, sealed only).
- `AirlockSession.send(p, { onDelta })`: unchanged order — gate must have passed (`!p.gate.passed`
  → blocked, as today), stream sealed answer, then restore / check / receipt on the full text.
  If the stream fails mid-way, the partial answer is kept and an error shown; history only gets
  the turn when the stream completed.
- **Progressive restore** (`Vault.restoreStreaming(sealedSoFar, done)`): returns the restored
  text safe to display. While `done=false`, it hides the tail that could still be the start of a
  fake (hold back `maxFakeLength` characters; if a complete fake straddles the cut, cut at its
  start). Invariant: a fake, or any prefix of a fake ≥ 3 chars, is never displayed while the
  stream is open. At `done=true` it equals `restore()`.
- Link safety: `restore()` already refuses to write real values inside links (bare, markdown,
  `<…>`, quoted attributes).

### 6.4 Inline stop
`prepare()` already returns `gate.passed`, `gate.checks` and `gate.suggestions`. The chat calls
it on send:
- passed and no suggestions → send immediately (the common path, ~10–60 ms on rules).
- otherwise → decision bar. Highlight comes from mapping each suggestion / rescan hit back to
  the user's input text (first occurrence, case-insensitive).
- "Protect & send" → manual span(s) → `prepare` again → send if passed.

### 6.5 Detection tier
Nano is used automatically when `nanoStatus()` is `available` (no user toggle in ChatLock);
otherwise rules + policy. If Nano is `downloadable`, a quiet "Turn on on-device AI" item in the
status pill menu triggers `enableOnDevice()` (must run from a click). Policy: the same stored
policy as the dashboard (extract `loadPolicy` into a shared module); `maskAmounts` defaults off
so the AI can still do maths with amounts.

### 6.6 Markdown rendering (safe by construction)
Own small renderer (no dependency): markdown → React elements, never `innerHTML`.
Supported: paragraphs, headings, bold/italic, inline code, fenced code blocks (with Copy),
ordered/unordered lists, blockquotes, horizontal rules, simple tables, links.
- No raw HTML: tags render as text. No images: `![alt](url)` renders as text "[image: alt]".
- Links: only `http(s)`; rendered as anchors with `rel="noopener noreferrer nofollow"`,
  `target="_blank"`, `referrerpolicy="no-referrer"`, and a small "external" mark; links the AI
  added (not in what we sent) get the amber flag. `javascript:`, `data:` etc. render as text.
- Invisible / tag characters are already stripped from the displayed answer.

## 7. What's left to the builder
- Exact component split, CSS structure (scoped under `.chat`), animation details.
- Conversation title rule (first ~6 words of the first message is fine).
- Starter-card texts (synthetic data, one per region).
- Offline queue: disable-and-explain is enough for this iteration.

## 8. Testing
- Unit: `restoreStreaming` never shows a fake / fake prefix across random chunkings (property
  test over the 42 corpus fixtures); equals `restore()` at the end.
- Unit: markdown renderer: no `<img>`, no `dangerouslySetInnerHTML`, `javascript:` links inert,
  HTML rendered as text, tables/lists/code correct.
- Unit: chat store: titles encrypted at rest, delete isolates (other chats still open), forget
  everything wipes all, idle TTL.
- Pipeline: `send` with a streaming mock cloud: gate still required; sealed-only payload;
  receipt written; partial-stream failure path.
- Browser: real app on dev server: send, stream, shield drawer, inline stop with the
  `unknown-name` attack ("Zorvan Quillet approved the budget"), delete chat, reload persistence,
  mobile width, no console errors.
- Security: re-run the audit suite; add a hostile-answer case for the markdown renderer.

## 9. Review outcomes (Opus 5.5 review, 2026-11-28) and builder calls

Applied (marked *call* where the builder decided):
- **Keys:** one key per chat (`chat-<id>`), index key `chat-index`, dashboard keeps `session-v1`.
  Deleting a chat crypto-shreds only that chat; an expired/corrupt chat never shreds others.
- **Retention (*call*):** chats live 7 days idle (`CHAT_TTL_MS`), dashboard keeps 8 h. Sidebar groups
  Today / Yesterday / Previous 7 days. Revisit if the product wants longer history.
- **Learned terms (*call*):** "Protect & send" and "Send as is" are remembered across all chats
  (encrypted in the index), so a false positive asks once.
- **Stop / failure:** a stopped answer is kept (cut at a safe point, never mid-fake) and recorded;
  a failed send keeps history clean; both write a receipt with `status`, since the sealed prompt left.
- **Display state (*call*):** turns are stored in the chat's encrypted session (`AirlockSession.ui`)
  instead of being rebuilt from sealed history (lossless, nothing new exposed).
- **Rendering:** markdown is parsed from the SEALED answer and only text nodes are restored; link
  addresses keep fakes; links are inert while streaming; no images, no HTML sink.
- **Streaming hold-back:** only a tail that can still grow into a fake is held (no stall on long keys).
- **Invisible characters** are stripped before restore (the answer check still sees the raw text).
- **dispose():** no write after delete / forget-everything (no key re-created, nothing re-saved).
- **Inline stop:** gate returns structured `hits`; manual spans keep their type; `ignored` applies to
  suggestions; fake-plus-title noise ("Herr Emma") is filtered; measured stop rate on corpus +
  everyday text: 1–3 in 60 (regression test).
- **Typing privacy:** `spellCheck=false`, `autoCorrect=off`, Grammarly opt-out on the composer; chat
  titles never go into `document.title`.
- **Tabs:** BroadcastChannel keeps tabs in sync (index changes, chat saves, forget everything).
- **UX:** thinking shimmer, no model ▾, rename, delete with 5 s undo, confirm "Forget everything",
  auto-scroll with jump-to-latest, Esc stops, focus returns, Ctrl+Shift+O new chat, copy on user and
  code blocks, shield chip hidden when nothing was protected, "ChatLock by Airlock", dark mode.

Found while driving the app (fixed): health fakes now neutral and singular ("absence prolongée",
"leave of absence") so the AI doesn't answer a sick employee with "enjoy your leave"; fake emails
follow the fake person; a chat appears in the list only once its first message is sent (abandoned
drafts are shredded, orphans cleaned after 10 min); `suggestNamePairs` scans overlapping pairs
("Ask Brumley Ostrander" was missed).

Retracted: "no CSP" — production builds ship a meta CSP from `vite.config.ts` (tested).
Not done this iteration: syntax highlighting (code blocks are deliberate monochrome).
