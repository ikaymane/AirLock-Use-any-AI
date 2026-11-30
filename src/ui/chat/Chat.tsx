// ChatLock: a ChatGPT/Claude-style chat where every message goes through Airlock.
// Detect (rules + Gemini Nano when present) -> seal -> gate -> Gemini (sealed only, streamed)
// -> restore on device. Protection stays out of the way until something needs a decision.
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { AirlockSession, forgetStoredSession, type CloudPort } from '../../core/pipeline';
import { ChatStore, chatKeys, type ChatMeta, type LearnedTerm } from '../../core/chatStore';
import { detectSync } from '../../core/detect';
import { composePrompt, readAttachment, type Attachment } from '../../core/attachments';
import { cloudChat, cloudChatStream, CLOUD_MODEL, enableOnDevice, firebaseConfigured, localReadImage, warmLocal } from '../../ai/models';
import { nanoImageStatus, nanoStatus, type NanoStatus } from '../../ai/availability';
import { detectNano, forgetNano, inNanoQueue } from '../../core/detect/nano';
import { redactImage } from '../../core/image';
import { imageProblem, isImage, outboundImages, withImageText, type ImageAttachment } from './images';
import type { EntityType, Prepared } from '../../types';
import { forgetPolicy, loadPolicy, onPolicyChange } from '../policyStore';
import { friendlyCloudError } from '../cloudErrors';
import { Sidebar } from './Sidebar';
import { Composer, type ComposerHandle, type StopItem, type StopState } from './Composer';
import { AssistantMessage, UserMessage } from './Messages';
import { STARTERS } from './starters';
import { ArrowDown, Menu, Moon, NewChat, PanelLeft, Sun } from './icons';
import { modelLabel, type ChatTurn } from './turn';
import './chat.css';

const cloud: CloudPort = { configured: firebaseConfigured, model: CLOUD_MODEL, chat: cloudChat, stream: cloudChatStream };
const UNDO_MS = 5000;
const THEME_KEY = 'chatlock.theme';
const SIDE_KEY = 'chatlock.sidebar';
const reducedMotion = () => matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const remember = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage blocked */
  }
};

/** Learned "protect" terms -> manual spans (whole words, case-insensitive). */
function learnedSpans(text: string, terms: LearnedTerm[]) {
  const out: { start: number; end: number; type: EntityType }[] = [];
  const lower = text.toLowerCase();
  const word = (i: number) => i >= 0 && i < text.length && /[\p{L}\p{N}]/u.test(text[i]);
  for (const t of terms) {
    const n = t.text.toLowerCase();
    if (!n) continue;
    for (let i = lower.indexOf(n); i !== -1; i = lower.indexOf(n, i + 1))
      if (!word(i - 1) && !word(i + n.length)) out.push({ start: i, end: i + n.length, type: t.type });
  }
  return out;
}

const uniqItems = (items: StopItem[]) => [...new Map(items.filter((i) => i.text.trim()).map((i) => [i.text.toLowerCase(), i])).values()];
const keepOf = (s: AirlockSession) => ((s.ui as { keepHealth?: string[] } | null)?.keepHealth ?? []).filter((x) => typeof x === 'string');
const turnsOf = (s: AirlockSession) => ((s.ui as { turns?: ChatTurn[] } | null)?.turns ?? []).map((t) => (t.status === 'streaming' || t.status === 'thinking' ? { ...t, status: 'stopped' as const } : t));

export default function Chat({ onDashboard }: { onDashboard(): void }) {
  const [store] = useState(() => new ChatStore());
  const [chats, setChats] = useState<ChatMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [session, setSession] = useState<AirlockSession | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  // PDF and Word files being read on this device; `filesRef` is the list as it is now, not as this render saw it
  const [reading, setReading] = useState<{ id: string; name: string; step: string }[]>([]);
  const readers = useRef(new Map<string, AbortController>());
  const filesRef = useRef<Attachment[]>([]);
  filesRef.current = files;
  const stopReading = useCallback((id?: string) => {
    for (const [k, c] of readers.current) if (!id || k === id) (c.abort(), readers.current.delete(k));
    setReading((rs) => (id ? rs.filter((r) => r.id !== id) : []));
  }, []);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [nanoImages, setNanoImages] = useState(false);
  const [stop, setStop] = useState<StopState | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [nano, setNano] = useState<NanoStatus>('unsupported');
  const [nanoProgress, setNanoProgress] = useState<number | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [policy, setPolicy] = useState(loadPolicy);
  useEffect(() => onPolicyChange(() => setPolicy(loadPolicy())), []);
  /** Illnesses this chat's user chose to send as written, and those in the message being typed. */
  const [keepHealth, setKeepHealth] = useState<string[]>([]);
  const [liveHealth, setLiveHealth] = useState<string[]>([]);
  const [sideOpen, setSideOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  const [liveCount, setLiveCount] = useState(0);
  const [atBottom, setAtBottom] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      /* storage blocked */
    }
    return matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  // theme switch: a circular reveal from the toggle (View Transitions); instant where unsupported
  const toggleTheme = (e: MouseEvent<HTMLButtonElement>) => {
    const next = theme === 'dark' ? 'light' : 'dark';
    remember(THEME_KEY, next);
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || reducedMotion()) return setTheme(next);
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    doc
      .startViewTransition(() => flushSync(() => setTheme(next)))
      .ready.then(() =>
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 520, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
        ),
      )
      .catch(() => {});
  };
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDE_KEY) === 'closed';
    } catch {
      return false;
    }
  });
  const toggleSidebar = useCallback(
    () =>
      setCollapsed((c) => {
        remember(SIDE_KEY, c ? 'open' : 'closed');
        return !c;
      }),
    [],
  );
  /** Turns created after this moment animate in; a chat opened from history appears at once. */
  const openedAt = useRef(Date.now());

  const sessions = useRef(new Map<string, AirlockSession>());
  const pending = useRef<{ p: Prepared; text: string; files: Attachment[]; images: ImageAttachment[]; s: AirlockSession; id: string } | null>(null);
  /** A chat whose first message has not been sent yet: not in the list, shredded if abandoned. */
  const draftId = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRef = useRef<string | null>(null);
  const deleting = useRef(new Map<string, number>());
  const composer = useRef<ComposerHandle>(null);
  const thread = useRef<HTMLDivElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  activeRef.current = activeId;

  const cloudReady = firebaseConfigured();
  const useNano = nano === 'available';

  const syncChats = useCallback(() => setChats(store.chats.filter((c) => !deleting.current.has(c.id))), [store]);
  const announce = (msg: { type: 'chat' | 'index' | 'forget'; id?: string }) => channel.current?.postMessage(msg);

  const getSession = (id: string) => {
    let s = sessions.current.get(id);
    if (!s) sessions.current.set(id, (s = new AirlockSession(cloud, true, chatKeys(id))));
    return s;
  };

  // ---------- boot: chats, on-device model, connectivity ----------
  useEffect(() => {
    store.ready.then(syncChats);
    nanoStatus().then(setNano);
    nanoImageStatus().then((st) => setNanoImages(st === 'available'));
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => (removeEventListener('online', on), removeEventListener('offline', off));
  }, [store, syncChats]);

  const showToast = (text: string, undo?: () => void) => {
    setToast({ text, undo });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), UNDO_MS);
  };

  const dropDraft = () => {
    const id = draftId.current;
    if (!id || store.chats.some((c) => c.id === id)) return void (draftId.current = null);
    const s = sessions.current.get(id);
    s?.forget({ shredKey: true });
    s?.dispose();
    sessions.current.delete(id);
    draftId.current = null;
  };

  // ---------- navigation ----------
  const newChat = useCallback(() => {
    abortRef.current?.abort();
    dropDraft();
    openedAt.current = Date.now();
    setActiveId(null);
    setSession(null);
    setTurns([]);
    setKeepHealth([]);
    setStop(null);
    pending.current = null;
    setDraft('');
    stopReading();
    setFiles([]);
    setImages([]);
    setSideOpen(false);
    setTimeout(() => composer.current?.focus(), 0);
  }, []);

  const openChat = useCallback(async (id: string, keepDraft = false) => {
    if (id !== activeRef.current) abortRef.current?.abort();
    if (id !== draftId.current) dropDraft();
    const s = getSession(id);
    await s.ready;
    openedAt.current = Date.now();
    setActiveId(id);
    setSession(s);
    setTurns(turnsOf(s));
    setKeepHealth(keepOf(s));
    setStop(null);
    pending.current = null;
    if (!keepDraft) (stopReading(), setDraft(''), setFiles([]), setImages([]));
    setSideOpen(false);
    setAtBottom(true);
    setTimeout(() => composer.current?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- other tabs ----------
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('airlock-chatlock');
    channel.current = ch;
    ch.onmessage = async (e: MessageEvent<{ type: string; id?: string }>) => {
      if (e.data.type === 'forget') {
        forgetNano();
        for (const s of sessions.current.values()) s.dispose();
        sessions.current.clear();
        await store.reload();
        setPolicy(loadPolicy());
        syncChats();
        newChat();
        return;
      }
      await store.reload();
      syncChats();
      if (e.data.type === 'chat' && e.data.id && e.data.id === activeRef.current && !abortRef.current) {
        sessions.current.delete(e.data.id); // re-read what the other tab saved
        void openChat(e.data.id, true);
      }
    };
    return () => ch.close();
  }, [store, syncChats, newChat, openChat]);

  // ---------- live shield counter (rules only, debounced) ----------
  useEffect(() => {
    const text = withImageText(composePrompt(draft, files), images);
    const painted = images.reduce((n, i) => n + (i.mode === 'image' ? (i.red?.covered ?? 0) : 0), 0);
    const t = window.setTimeout(() => {
      const found = text.trim() ? detectSync(text, { policy, manual: learnedSpans(text, store.protect), ignored: store.ignore }) : [];
      const ill = [...new Map(found.filter((s) => s.type === 'HEALTH' && s.source !== 'manual').map((s) => [s.value.toLowerCase(), s.value])).values()];
      setLiveHealth((old) => (old.join('\n') === ill.join('\n') ? old : ill));
      const keep = new Set(keepHealth);
      setLiveCount(painted + found.filter((s) => !(s.type === 'HEALTH' && keep.has(s.value.toLowerCase()))).length);
    }, files.length || images.length ? 300 : 150);
    return () => window.clearTimeout(t);
  }, [draft, files, images, policy, store, keepHealth]);

  // ---------- Nano reads the message while it is being written, on this device ----------
  useEffect(() => {
    if (useNano) warmLocal();
  }, [useNano]);
  useEffect(() => {
    const text = composePrompt(draft, []).trim();
    if (!useNano || text.length < 3 || text.length > 4000) return;
    let stale = false;
    const t = window.setTimeout(() => void detectNano(text, { background: true, budgetMs: 60_000, stale: () => stale }).catch(() => {}), 500);
    return () => {
      stale = true; // it was typed on: the next pause reads the new text
      window.clearTimeout(t);
    };
  }, [draft, useNano]);

  // ---------- attachments: read on this device, never uploaded as files ----------
  const patchImage = (id: string, patch: Partial<ImageAttachment>) => setImages((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  /** Read one image on this device: OCR + paint over + re-check, and Gemini Nano's reading when it takes images. */
  const processImage = async (img: ImageAttachment) => {
    let red: ImageAttachment['red'];
    let nanoText: string | undefined;
    let ocrError = '';
    try {
      red = await redactImage(img.file, { policy, ignored: store.ignore, manual: (t) => learnedSpans(t, store.protect), onStep: (step) => patchImage(img.id, { step }) });
    } catch (e) {
      ocrError = (e as Error).message;
    }
    if (nanoImages) {
      patchImage(img.id, { step: 'Gemini Nano is reading it on this device' });
      nanoText = await inNanoQueue(() => localReadImage(img.file)).catch(() => undefined);
    }
    if (!red && !nanoText) return patchImage(img.id, { status: 'error', step: undefined, error: `Could not read this image on the device${ocrError ? ` (${ocrError})` : ''}. Nothing was sent.` });
    // what the image says is checked from now on too, not only once the message is sent
    if (useNano && nanoText) void detectNano(withImageText('', [{ ...img, status: 'ready', mode: 'text', red, nanoText }]), { budgetMs: 120_000, background: true }).catch(() => {});
    // the image never leaves when Nano could read it; otherwise the painted-over copy is the default
    patchImage(img.id, { status: 'ready', step: undefined, red, nanoText, mode: nanoText || !red ? 'text' : 'image' });
  };

  const attach = async (list: File[]) => {
    const refused: string[] = [];
    let imgCount = images.length;
    for (const f of list) {
      if (isImage(f)) {
        const problem = imageProblem(f, imgCount);
        if (problem) {
          refused.push(`${f.name}: ${problem}`);
          continue;
        }
        imgCount++;
        const img: ImageAttachment = { id: crypto.randomUUID(), name: f.name, size: f.size, file: f, status: 'reading', step: 'Opening', mode: 'image' };
        setImages((xs) => [...xs, img]);
        void processImage(img);
        continue;
      }
      const id = crypto.randomUUID();
      const ac = new AbortController();
      readers.current.set(id, ac);
      setReading((rs) => [...rs, { id, name: f.name, step: 'Opening' }]);
      const r = await readAttachment(f, filesRef.current, {
        signal: ac.signal,
        onStep: (step) => setReading((rs) => rs.map((x) => (x.id === id ? { ...x, step } : x))),
      });
      if (ac.signal.aborted) continue; // removed, or another chat was opened, while it was being read
      stopReading(id);
      if (!r.ok) {
        refused.push(`${r.name}: ${r.reason}`);
        continue;
      }
      if (r.file.warn) refused.push(`${r.file.name}: ${r.file.warn}`);
      filesRef.current = [...filesRef.current, r.file];
      setFiles(filesRef.current);
      // Nano starts reading it now, on this device, so sending does not have to wait for it
      if (useNano) void detectNano(composePrompt('', [r.file]), { budgetMs: 240_000, background: true }).catch(() => {});
    }
    if (stop) (setStop(null), (pending.current = null));
    if (refused.length) showToast(refused[0] + (refused.length > 1 ? ` (+${refused.length - 1} more)` : ''));
    composer.current?.focus();
  };

  // ---------- scroll: follow the answer unless the user scrolled up ----------
  useEffect(() => {
    const el = thread.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [turns, atBottom]);
  const onScroll = () => {
    const el = thread.current;
    if (el) setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  // ---------- send ----------
  const commit = async (s: AirlockSession, id: string, p: Prepared, text: string, attached: Attachment[] = [], imgs: ImageAttachment[] = []) => {
    const fakes = p.spans.flatMap((sp) => {
      const e = s.vault.lookup(sp.value, sp.type);
      return e ? [{ text: e.fake, type: sp.type }] : [];
    });
    const turn: ChatTurn = {
      id: crypto.randomUUID(),
      user: text,
      ...(attached.length ? { files: attached.map((f) => ({ name: f.name, size: f.size, ext: f.ext })) } : {}),
      ...(imgs.length
        ? { images: imgs.map((i) => ({ name: i.name, mode: i.mode, thumb: i.mode === 'image' ? i.red?.thumb : undefined, covered: i.red?.covered ?? 0, reader: i.nanoText ? ('nano' as const) : ('ocr' as const) })) }
        : {}),
      sealed: p.sealed,
      fakes,
      protectedCount: p.spans.length + imgs.reduce((n, i) => n + (i.mode === 'image' ? (i.red?.covered ?? 0) : 0), 0),
      tier: p.tier,
      status: 'thinking',
      time: Date.now(),
    };
    // this chat's turns, kept locally: the user may switch chats while the answer streams
    let local = [...turnsOf(s), turn];
    const show = () => activeRef.current === id && setTurns(local);
    const update = (patch: Partial<ChatTurn>) => {
      local = local.map((t) => (t.id === turn.id ? { ...t, ...patch } : t));
      show();
    };
    // the chat exists in the list from its first SENT message on
    if (!store.chats.some((c) => c.id === id)) {
      store.create(id);
      if (draftId.current === id) draftId.current = null;
      setActiveId(id);
      activeRef.current = id;
      setSession(s);
    }
    show();
    setDraft('');
    setFiles([]);
    setImages([]);
    setStop(null);
    pending.current = null;
    setPreparing(false);
    setStreaming(true);
    setAtBottom(true);
    store.touch(id, text || attached[0]?.name || imgs[0]?.name || 'File');
    syncChats();
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const r = await s.send(p, { signal: ac.signal, onText: (sealedSoFar) => update({ status: 'streaming', answerSealed: sealedSoFar }) });
      if (r.status === 'done' || r.status === 'stopped') update({ status: r.status, answerSealed: r.answerSealed, answer: r.answer, flags: r.flags, receiptHash: r.receipt.hash });
      else update({ status: 'error', error: r.status === 'queued' ? "You're offline. Nothing was sent." : 'Blocked before sending: nothing left this device.' });
    } catch (e) {
      const err = e as Error;
      update(err?.name === 'AbortError' ? { status: 'stopped', answerSealed: '', answer: '' } : { status: 'error', error: friendlyCloudError(err?.message ?? String(e)) });
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setStreaming(false);
      s.ui = { turns: local, keepHealth: keepOf(s) };
      s.saveNow();
      announce({ type: 'chat', id });
      if (activeRef.current === id) composer.current?.focus();
    }
  };

  const send = async (textArg?: string) => {
    const text = (textArg ?? draft).trim();
    const attached = files;
    const imgs = images;
    if ((!text && !attached.length && !imgs.length) || streaming || preparing || reading.length || imgs.some((i) => i.status === 'reading')) return;
    // files and text-only images become part of the message: detected, sealed and gated with it
    const prompt = withImageText(composePrompt(text, attached), imgs);
    setPreparing(true);
    try {
      let id = activeId;
      let s = session;
      if (!id || !s) {
        id = draftId.current ?? crypto.randomUUID();
        draftId.current = id;
        s = getSession(id);
        await s.ready;
      }
      s.ignored = [...store.ignore];
      s.ui = { turns: turnsOf(s), keepHealth };
      const p = await s.prepare(prompt, { useNano, policy, keepHealth }, learnedSpans(prompt, store.protect), await outboundImages(imgs.filter((i) => i.status === 'ready')));
      if (!p.gate.passed || p.gate.suggestions.length) {
        // the rare moment protection needs a decision: keep the draft, ask in one line
        pending.current = { p, text, files: attached, images: imgs, s, id };
        setDraft(text);
        setStop(
          !p.gate.passed
            ? { hard: true, items: uniqItems((p.gate.hits ?? []).map((h) => ({ text: h.value, type: h.type }))) }
            : { hard: false, items: uniqItems(p.gate.suggestions.map((x) => ({ text: x.text, type: x.type }))) },
        );
        setPreparing(false);
        return;
      }
      await commit(s, id, p, text, attached, imgs);
    } catch (e) {
      showToast(friendlyCloudError((e as Error).message));
    } finally {
      setPreparing(false);
    }
  };

  const protectAndSend = async () => {
    const st = stop;
    const pend = pending.current;
    if (!st || !pend) return;
    for (const it of st.items) store.learnProtect({ text: it.text, type: it.type });
    setStop(null);
    pending.current = null;
    // images sent as images are painted again with what was just learned, before anything leaves
    const toRepaint = images.filter((i) => i.mode === 'image' && i.status === 'ready');
    if (toRepaint.length) {
      setImages((xs) => xs.map((x) => (toRepaint.some((r) => r.id === x.id) ? { ...x, status: 'reading', step: 'Painting over again' } : x)));
      await Promise.all(toRepaint.map((i) => processImage(i)));
      return; // the user sends again once the new copies are ready
    }
    await send(pend.text);
  };

  const sendAsIs = async () => {
    const st = stop;
    const pend = pending.current;
    if (!st || st.hard || !pend) return;
    for (const it of st.items) store.learnIgnore(it.text);
    await commit(pend.s, pend.id, pend.p, pend.text, pend.files, pend.images);
  };

  const retry = (t: ChatTurn) => {
    // file contents are not kept after sending (only their sealed form is): ask for them again
    if (t.files?.length || t.images?.length) {
      setDraft(t.user);
      showToast('Attach the files or images again, then send.');
      composer.current?.focus();
      return;
    }
    const rest = turns.filter((x) => x.id !== t.id);
    setTurns(rest);
    if (session) session.ui = { turns: rest, keepHealth };
    void send(t.user);
  };

  // ---------- chat management ----------
  const finalizeDelete = useCallback(
    async (id: string) => {
      const timer = deleting.current.get(id);
      if (timer === undefined) return;
      window.clearTimeout(timer);
      sessions.current.get(id)?.dispose();
      sessions.current.delete(id);
      await store.remove(id);
      deleting.current.delete(id);
      syncChats();
      announce({ type: 'index' });
    },
    [store, syncChats],
  );

  const deleteChat = (id: string) => {
    if (id === activeId) newChat();
    deleting.current.set(id, window.setTimeout(() => void finalizeDelete(id), UNDO_MS));
    syncChats();
    showToast('Chat deleted', () => {
      window.clearTimeout(deleting.current.get(id));
      deleting.current.delete(id);
      syncChats();
      setToast(null);
    });
  };

  // a pending delete must not survive closing the tab
  useEffect(() => {
    const flush = () => deleting.current.forEach((_t, id) => void finalizeDelete(id));
    addEventListener('pagehide', flush);
    return () => removeEventListener('pagehide', flush);
  }, [finalizeDelete]);

  const forgetAll = async () => {
    setConfirmForget(false);
    forgetNano();
    abortRef.current?.abort();
    for (const t of deleting.current.values()) window.clearTimeout(t);
    deleting.current.clear();
    for (const s of sessions.current.values()) s.dispose();
    sessions.current.clear();
    await store.forgetAll();
    // the dashboard's session and the company policy hold real names too
    await forgetStoredSession();
    forgetPolicy();
    setPolicy(loadPolicy());
    syncChats();
    newChat();
    announce({ type: 'forget' });
    showToast('Everything was forgotten on this device.');
  };

  // ---------- shortcuts ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        newChat();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === 'Escape') {
        if (confirmForget) setConfirmForget(false);
        else abortRef.current?.abort();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [newChat, toggleSidebar, confirmForget]);

  const enableNano = async () => {
    setNanoProgress(0);
    try {
      await enableOnDevice((p) => setNanoProgress(p));
      setNano(await nanoStatus());
    } catch (e) {
      showToast(`Gemini Nano could not start: ${(e as Error).message}`);
    } finally {
      setNanoProgress(null);
    }
  };

  const disabledReason = !cloudReady ? 'Cloud AI is not connected yet' : !online ? "You're offline. Nothing leaves this device." : undefined;
  const tierLabel = useNano ? 'Gemini Nano + rules, on this device' : 'Rules + policy, on this device';
  const activeTitle = chats.find((c) => c.id === activeId)?.title;

  return (
    <div className={`cl ${collapsed ? 'collapsed' : ''}`} data-theme={theme}>
      <Sidebar
        chats={chats}
        activeId={activeId}
        open={sideOpen}
        tierLabel={tierLabel}
        nanoAction={
          nano === 'downloadable' || nano === 'downloading' || nanoProgress !== null
            ? { label: nanoProgress !== null ? `Downloading Gemini Nano… ${Math.round(nanoProgress * 100)}%` : 'Turn on Gemini Nano (on-device AI)', run: enableNano }
            : undefined
        }
        onClose={() => setSideOpen(false)}
        onCollapse={toggleSidebar}
        onNew={newChat}
        onSelect={(id) => void openChat(id)}
        onRename={(id, t) => (store.rename(id, t), syncChats(), announce({ type: 'index' }))}
        onDelete={deleteChat}
        onForget={() => setConfirmForget(true)}
        onDashboard={onDashboard}
      />
      <main className="cl-main">
        <header className="cl-top">
          <button type="button" className="cl-icon-btn cl-only-mobile" aria-label="Open chats" onClick={() => setSideOpen(true)}>
            <Menu />
          </button>
          <div className="cl-top-tools" inert={!collapsed}>
            <button type="button" className="cl-icon-btn" aria-label="Open sidebar" title="Open sidebar (Ctrl+Shift+S)" onClick={toggleSidebar}>
              <PanelLeft />
            </button>
            <button type="button" className="cl-icon-btn" aria-label="New chat" title="New chat (Ctrl+Shift+O)" onClick={newChat}>
              <NewChat />
            </button>
          </div>
          <div className="cl-model">
            {modelLabel(CLOUD_MODEL)}
            {activeTitle && (
              <span className="cl-top-title" key={activeId}>
                {' '}
                · {activeTitle}
              </span>
            )}
          </div>
          <span className={`cl-placard cl-status ${online ? 'ok' : 'warn'}`} title={`${tierLabel}. Only protected text reaches ${modelLabel(CLOUD_MODEL)}.`}>
            {online ? 'Protected' : 'Offline'}
          </span>
          <button type="button" className="cl-tool cl-theme" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
            <span className={`cl-swap ${theme === 'dark' ? 'on' : ''}`}>
              <Sun width={16} height={16} />
            </span>
            <span className={`cl-swap ${theme === 'dark' ? '' : 'on'}`}>
              <Moon width={16} height={16} />
            </span>
          </button>
        </header>

        <div className="cl-thread" ref={thread} onScroll={onScroll}>
          {turns.length ? (
            <div className="cl-col">
              {turns.map((t) => (
                <Fragment key={t.id}>
                  <UserMessage turn={t} fresh={t.time >= openedAt.current} />
                  {session && <AssistantMessage turn={t} vault={session.vault} fresh={t.time >= openedAt.current} onRetry={t.status === 'error' ? () => retry(t) : undefined} />}
                </Fragment>
              ))}
            </div>
          ) : (
            <div className="cl-empty" key={activeId ?? 'new'}>
              <span className="cl-placard">ChatLock · Gemini behind Airlock</span>
              <h1>
                What are we working on?
                <span>Your data stays on this device.</span>
              </h1>
              <div className="cl-starters">
                {STARTERS.map((s, i) => (
                  <button key={s.title} type="button" className="cl-starter" style={{ '--i': i } as CSSProperties} disabled={!!disabledReason || preparing} onClick={() => void send(s.prompt)}>
                    <span className="cl-starter-n">{String(i + 1).padStart(2, '0')}</span>
                    <b>{s.title}</b>
                    <span className="cl-starter-hint">{s.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {!atBottom && turns.length > 0 && (
          <button
            type="button"
            className="cl-jump"
            aria-label="Jump to latest"
            onClick={() => {
              setAtBottom(true);
              thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: 'smooth' });
            }}
          >
            <ArrowDown width={16} height={16} />
          </button>
        )}

        <Composer
          ref={composer}
          value={draft}
          onChange={(v) => {
            setDraft(v);
            if (stop) (setStop(null), (pending.current = null));
          }}
          onSend={() => void send()}
          onStop={() => abortRef.current?.abort()}
          streaming={streaming}
          preparing={preparing}
          disabledReason={disabledReason}
          shieldCount={liveCount}
          busyNote={useNano ? 'Gemini Nano is reading, on this device' : 'Checking, on this device'}
          stop={stop}
          health={{ swapped: liveHealth.filter((h) => !keepHealth.includes(h.toLowerCase())), kept: liveHealth.filter((h) => keepHealth.includes(h.toLowerCase())) }}
          onKeepHealth={(keep) => {
            const now = liveHealth.map((h) => h.toLowerCase());
            setKeepHealth((k) => (keep ? [...new Set([...k, ...now])] : k.filter((x) => !now.includes(x))));
            composer.current?.focus();
          }}
          onProtect={() => void protectAndSend()}
          onSendAsIs={() => void sendAsIs()}
          onEdit={() => (setStop(null), (pending.current = null), composer.current?.focus())}
          files={files}
          reading={reading}
          images={images.map((i) => ({
            id: i.id,
            name: i.name,
            status: i.status,
            step: i.step,
            error: i.error,
            mode: i.mode,
            thumb: i.red?.thumb,
            covered: i.red?.covered ?? 0,
            leftover: i.red?.leftover.length ?? 0,
            canImage: !!i.red,
            canText: !!(i.red || i.nanoText),
            nano: !!i.nanoText,
          }))}
          onToggleImageMode={(iid) => {
            setImages((xs) => xs.map((x) => (x.id === iid ? { ...x, mode: x.mode === 'image' ? 'text' : 'image' } : x)));
            if (stop) (setStop(null), (pending.current = null));
          }}
          onAttach={(list) => void attach(list)}
          onRemoveFile={(fid) => {
            stopReading(fid);
            setFiles((fs) => fs.filter((f) => f.id !== fid));
            setImages((xs) => xs.filter((x) => x.id !== fid));
            if (stop) (setStop(null), (pending.current = null));
          }}
        />
      </main>

      {toast && (
        <div className="cl-toast" role="status">
          {toast.text}
          {toast.undo && (
            <button type="button" onClick={toast.undo}>
              Undo
            </button>
          )}
        </div>
      )}

      {confirmForget && (
        <div className="cl-modal-scrim" onClick={() => setConfirmForget(false)}>
          <div className="cl-modal" role="dialog" aria-modal="true" aria-labelledby="cl-forget-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="cl-forget-title">Forget everything?</h2>
            <p>Every chat, the dashboard session, your company policy and their encryption keys will be destroyed on this device. This can't be undone.</p>
            <div className="cl-modal-actions">
              <button type="button" className="cl-btn ghost" onClick={() => setConfirmForget(false)} autoFocus>
                Cancel
              </button>
              <button type="button" className="cl-btn danger" onClick={() => void forgetAll()}>
                Forget everything
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
