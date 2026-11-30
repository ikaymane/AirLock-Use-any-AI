// The panel: our own composer and answer view, inside an extension iframe the host page cannot
// read. Real text exists only here. What leaves goes through the engine as it is:
// detect -> seal -> gate (double lock) -> the site's AI gets SEALED text -> restored here.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AirlockSession } from '../../../src/core/pipeline';
import { detectSync } from '../../../src/core/detect';
import { ATTACH_ACCEPT, composePrompt, readAttachment, type Attachment } from '../../../src/core/attachments';
import { mask } from '../../../src/core/gate';
import { Markdown } from '../../../src/ui/chat/markdown';
import { Mark } from '../../../src/ui/Logo';
import { Close, Paperclip } from '../../../src/ui/chat/icons';
import { TYPE_LABEL, type AnswerFlag, type EntityType } from '../../../src/types';
import { sendProtected, type Manual } from './flow';
import type { PolicyPack } from '../../../src/core/detect/policy';
import type { SiteState } from '../protocol';
import type { SiteLink } from './link';
import type { Sessions } from './sessions';

export interface PanelTurn {
  id: string;
  /** What the user typed (real: shown on this device only). */
  text: string;
  files: { name: string; note?: string }[];
  status: 'checking' | 'blocked' | 'sending' | 'streaming' | 'done' | 'stopped' | 'error';
  sealed?: string;
  answerSealed?: string;
  fakes?: { real: string; fake: string; type: EntityType }[];
  flags?: AnswerFlag[];
  error?: string;
  blocked?: { reason: string; hits: { value: string; type: EntityType }[]; fixable: boolean };
}

export interface PanelEnv {
  link: SiteLink;
  sessions: Sessions;
  policy: PolicyPack | null;
  /** 'available' = Gemini Nano runs on this device (through Firebase AI Logic). */
  nano: () => Promise<string>;
  openOptions: () => void;
  hide: () => void;
  onFiles: (cb: (files: File[]) => void) => void;
  onForget: (cb: () => void) => void;
}

const Gear = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

/** The sealed text with each fake marked, as the web app's drawer shows it (text content unchanged). */
function Sealed({ text, fakes }: { text: string; fakes?: { fake: string }[] }) {
  const list = [...new Set((fakes ?? []).map((f) => f.fake).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!list.length) return <>{text}</>;
  const re = new RegExp(`(${list.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return (
    <>
      {text.split(re).map((part, i) =>
        i % 2 ? (
          <mark key={i} className="ap-fake">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

const turnsOf = (s: AirlockSession): PanelTurn[] =>
  (((s.ui as { turns?: PanelTurn[] } | null)?.turns ?? []) as PanelTurn[]).map((t) => (t.status === 'streaming' || t.status === 'sending' || t.status === 'checking' ? { ...t, status: 'stopped' } : t));

export function App({ env }: { env: PanelEnv }) {
  const { link, sessions, policy } = env;
  const [site, setSite] = useState<SiteState | null>(link.state);
  const [session, setSession] = useState<AirlockSession | null>(null);
  const [turns, setTurns] = useState<PanelTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [reading, setReading] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; warn?: boolean } | null>(null);
  const [offer, setOffer] = useState<File[] | null>(null);
  const [nano, setNano] = useState('unsupported');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const blockedRef = useRef(new Map<string, { prompt: string; text: string; files: Attachment[]; manual: Manual[] }>());
  const sessionRef = useRef<AirlockSession | null>(null);
  sessionRef.current = session;
  const thread = useRef<HTMLDivElement>(null);

  const useNano = nano === 'available';
  const label = site?.label ?? 'this site';
  const paused = !site || !site.ready || !site.enabled;

  // ---------- site state -> the conversation's own session ----------
  const follow = useCallback(
    (st: SiteState | null) => {
      setSite(st);
      if (!st) return;
      const s = sessions.current(st.site, st.conversationId);
      if (s !== sessionRef.current) {
        setSession(s);
        sessionRef.current = s;
        // only if it is still the shown session (a Forget or a switch may have happened meanwhile)
        void s.ready.then(() => sessionRef.current === s && setTurns(turnsOf(s)));
      }
    },
    [sessions],
  );

  useEffect(() => {
    follow(link.state);
    const off = link.on((m) => {
      if (m.t === 'state') follow(m);
      else if (m.t === 'moved') {
        setDraft((d) => (d ? d + '\n' : '') + m.text);
        setNotice(
          m.seen
            ? { text: `Moved here from ${link.state?.label ?? 'the site'}'s own box, which was cleared. The site may already have seen it: it saves drafts as you type.`, warn: true }
            : { text: `Your paste came here instead. ${link.state?.label ?? 'The site'} did not receive it.` },
        );
        box.current?.focus();
      } else if (m.t === 'focus') {
        const el = box.current;
        if (!el) return;
        el.focus();
        // written into the field at once: the next keys, typed here directly, land after it
        if (m.key) {
          el.setRangeText(m.key, el.selectionStart, el.selectionEnd, 'end');
          setDraft(el.value);
        }
      }
    });
    void env.nano().then(setNano);
    env.onFiles((f) => setOffer(f));
    env.onForget(() => {
      setTurns([]);
      setDraft('');
      setFiles([]);
      setSession(null);
      sessionRef.current = null;
      follow(link.state);
      setNotice({ text: 'Everything was forgotten on this device.' });
    });
    return () => void off();
  }, [link, env, follow]);

  // follow the answer as it streams, unless the user scrolled up to read; a new turn always shows
  const pinned = useRef(true);
  const lastCount = useRef(0);
  useEffect(() => {
    const el = thread.current;
    if (!el) return;
    if (pinned.current || turns.length > lastCount.current) el.scrollTo({ top: el.scrollHeight });
    lastCount.current = turns.length;
  }, [turns]);
  const onScroll = () => {
    const el = thread.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  // the composer grows with what is typed (up to its max height in CSS)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft]);

  // the restored answer, as plain text, for the Copy button (real values: this device only)
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(t: PanelTurn) {
    const s = sessionRef.current;
    if (!s || t.answerSealed === undefined) return;
    const text = s.vault.restore(t.answerSealed).text;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // the clipboard API may be refused in a frame: the old way still works on a click
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(t.id);
    setTimeout(() => setCopied((c) => (c === t.id ? null : c)), 1600);
  }

  const live = useMemo(() => {
    const t = composePrompt(draft, files);
    return t.trim() ? detectSync(t, { policy }).length : 0;
  }, [draft, files, policy]);

  // ---------- turns, kept with the session (encrypted) ----------
  const save = (s: AirlockSession, next: PanelTurn[]) => {
    s.ui = { turns: next };
    s.saveNow();
    if (s === sessionRef.current) setTurns(next);
  };
  const patch = (s: AirlockSession, id: string, p: Partial<PanelTurn>) => {
    const cur = ((s.ui as { turns?: PanelTurn[] } | null)?.turns ?? []).map((t) => (t.id === id ? { ...t, ...p } : t));
    save(s, cur);
  };

  async function run(s: AirlockSession, id: string, text: string, attached: Attachment[], manual: Manual[]) {
    const prompt = composePrompt(text, attached);
    const ac = new AbortController();
    abort.current = ac;
    try {
      const r = await sendProtected(s, prompt, { useNano, policy }, manual, {
        signal: ac.signal,
        onSealed: (sealed, fakes) => patch(s, id, { status: 'sending', sealed, fakes, blocked: undefined }),
        onText: (soFar) => patch(s, id, { status: 'streaming', answerSealed: soFar }),
      });
      sessions.settled(s, r.status === 'done' || r.status === 'stopped' || (r.status === 'error' && r.sent));
      if (r.status === 'blocked') {
        blockedRef.current.set(id, { prompt, text, files: attached, manual: r.manual });
        patch(s, id, { status: 'blocked', blocked: { reason: r.reason, hits: r.hits, fixable: r.fixable } });
      } else if (r.status === 'error') patch(s, id, { status: 'error', error: r.error });
      else patch(s, id, { status: r.status, answerSealed: r.answerSealed, flags: r.flags });
    } finally {
      abort.current = null;
    }
  }
  async function submit() {
    const s = sessionRef.current;
    const text = draft.trim();
    if (!s || busy || (!text && !files.length)) return;
    if (paused) {
      setNotice({ text: site?.enabled === false ? `Airlock is off on ${label}. Nothing was sent.` : `Protection paused: ${label} changed (${site?.missing.join(', ') || 'page not ready'}). Nothing is sent.`, warn: true });
      return;
    }
    const id = crypto.randomUUID();
    const attached = files;
    setDraft('');
    setFiles([]);
    setNotice(null);
    sessions.used(s);
    save(s, [...turns, { id, text, files: attached.map((f) => ({ name: f.name, ...(f.note ? { note: f.note } : {}) })), status: 'checking' }]);
    setBusy(true);
    try {
      await run(s, id, text, attached, []);
    } finally {
      setBusy(false);
    }
  }

  async function protectAndSend(t: PanelTurn) {
    const s = sessionRef.current;
    const b = blockedRef.current.get(t.id);
    if (!s || !b || busy) return;
    setBusy(true);
    patch(s, t.id, { status: 'checking', blocked: undefined });
    try {
      await run(s, t.id, b.text, b.files, b.manual);
    } finally {
      setBusy(false);
    }
  }

  function edit(t: PanelTurn) {
    const s = sessionRef.current;
    const b = blockedRef.current.get(t.id);
    if (!s) return;
    setDraft(b?.text ?? t.text);
    setFiles(b?.files ?? []);
    blockedRef.current.delete(t.id);
    save(s, turns.filter((x) => x.id !== t.id));
    box.current?.focus();
  }

  /** After an error or a stop: the text goes back to the composer, the turn stays (it may already
   *  have left, and its record of what left must not disappear). */
  function reuse(t: PanelTurn) {
    setDraft(t.text);
    box.current?.focus();
  }

  // files are read one after another, even when a drop and the picker arrive together: each read
  // sees the files already attached (limits per message), and none is lost
  const reads = useRef<Promise<void>>(Promise.resolve());
  const filesRef = useRef<Attachment[]>([]);
  filesRef.current = files;
  function addFiles(list: File[]) {
    reads.current = reads.current.then(async () => {
      for (const f of list) {
        setReading(f.name);
        const r = await readAttachment(f, filesRef.current, { onStep: (st) => setReading(`${f.name}: ${st}`) }).catch(() => ({ ok: false as const, name: f.name, reason: 'This file could not be read on this device. Nothing was sent.' }));
        if (r.ok) {
          filesRef.current = [...filesRef.current, r.file];
          setFiles(filesRef.current);
        } else setNotice({ text: `${r.name}: ${r.reason}`, warn: true });
      }
      setReading(null);
      box.current?.focus();
    });
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const restore = (s: AirlockSession) => (x: string) => s.vault.restore(x).text;

  return (
    <div className="ap" data-paused={paused || undefined}>
      <header className="ap-head">
        <div className="ap-brand">
          <Mark size={20} />
          <strong className="ap-name">AIRLOCK</strong>
          <span className="ap-chip">{site?.enabled === false ? `Off on ${label}` : paused ? 'Paused' : `Protecting ${label}`}</span>
        </div>
        <div className="ap-tools">
          <button type="button" className="ap-icon" onClick={env.openOptions} aria-label="Settings">
            <Gear />
          </button>
          <button type="button" className="ap-icon" onClick={env.hide} aria-label="Hide Airlock">
            <Close width={16} height={16} />
          </button>
        </div>
      </header>

      {paused && site && (
        <p className="ap-line warn" role="alert">
          {site.enabled ? `${label} changed: ${site.missing.join(', ') || 'page'} not found. Protection paused, nothing is sent.` : `Airlock is off on ${label}. Turn it on in Settings.`}
        </p>
      )}
      <p className="ap-tier">
        <span className={`ap-placard${useNano ? ' ok' : ''}`}>
          <span className="ap-clip">{useNano ? 'Gemini Nano + rules, on this device' : 'Rules + policy on this device (Gemini Nano not available here)'}</span>
        </span>
      </p>

      <div className="ap-thread" ref={thread} onScroll={onScroll} aria-live="polite">
        {!turns.length && (
          <div className="ap-empty">
            <span className="ap-placard">Protected composer</span>
            <h1>
              Write here instead of {label}'s box.<span>Keep every secret.</span>
            </h1>
            <p className="dim">Names, emails, IDs and secrets are swapped for realistic fakes on this device. {label} only gets the protected text; its answer is restored here.</p>
            <ol className="ap-steps">
              <li>
                <b>01</b>Your real words stay in this panel. The page cannot read it.
              </li>
              <li>
                <b>02</b>Each secret gets a double before anything leaves.
              </li>
              <li>
                <b>03</b>The answer comes home and turns real, here only.
              </li>
            </ol>
          </div>
        )}
        {session &&
          turns.map((t) => (
            <article key={t.id} className="ap-turn">
              <div className="ap-user" dir="auto">
                <p>{t.text}</p>
                {t.files.map((f) => (
                  <span key={f.name} className="ap-file">
                    {f.name}
                    {f.note ? ` · ${f.note}` : ''}
                  </span>
                ))}
              </div>
              {t.status === 'checking' && (
                <p className="ap-line wait">
                  <i className="ap-spin" aria-hidden />
                  Checking on this device…
                </p>
              )}
              {t.status === 'blocked' && t.blocked && (
                <div className="ap-line bad" role="alert">
                  <p>Blocked, nothing was sent. {t.blocked.reason}</p>
                  {!!t.blocked.hits.length && <p className="dim">Still readable: {t.blocked.hits.map((h) => `${TYPE_LABEL[h.type]} ${mask(h.value)}`).join(', ')}</p>}
                  <div className="ap-row">
                    {t.blocked.fixable && (
                      <button type="button" className="ap-btn" onClick={() => void protectAndSend(t)} disabled={busy}>
                        Protect &amp; send
                      </button>
                    )}
                    <button type="button" className="ap-btn ghost" onClick={() => edit(t)}>
                      Edit
                    </button>
                  </div>
                </div>
              )}
              {t.status === 'sending' && (
                <p className="ap-line wait">
                  <i className="ap-spin" aria-hidden />
                  Sent to {label}, protected. Waiting for the answer…
                </p>
              )}
              {t.status === 'error' && (
                <div className="ap-line bad" role="alert">
                  <p>{t.error}</p>
                  <div className="ap-row">
                    <button type="button" className="ap-btn ghost" onClick={() => reuse(t)} disabled={busy}>
                      Edit and retry
                    </button>
                  </div>
                </div>
              )}
              {(t.status === 'streaming' || t.status === 'done' || t.status === 'stopped') && t.answerSealed !== undefined && (
                <div className="ap-answer" dir="auto">
                  <Markdown
                    source={t.status === 'streaming' ? t.answerSealed.slice(0, session.vault.streamCut(t.answerSealed)) : t.answerSealed}
                    restore={restore(session)}
                    linksLive={t.status !== 'streaming'}
                    sentText={t.sealed}
                  />
                  {t.status === 'stopped' && <p className="dim">Stopped.</p>}
                  {t.status !== 'streaming' && t.answerSealed.trim() && (
                    <div className="ap-actions">
                      <button type="button" className="ap-link" onClick={() => void copy(t)} aria-label="Copy the answer, with your real details">
                        {copied === t.id ? 'Copied' : 'Copy'}
                      </button>
                      {t.status === 'stopped' && (
                        <button type="button" className="ap-link" onClick={() => reuse(t)} disabled={busy}>
                          Edit and retry
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {!!t.flags?.length && (
                <ul className="ap-flags">
                  {t.flags.map((f, i) => (
                    <li key={i}>{f.detail}</li>
                  ))}
                </ul>
              )}
              {t.sealed && (
                <details className="ap-details">
                  <summary>
                    What left your device{t.fakes?.length ? ` · ${t.fakes.length} protected` : ''}
                  </summary>
                  <pre dir="auto">
                    <Sealed text={t.sealed} fakes={t.fakes} />
                  </pre>
                  {!!t.fakes?.length && (
                    <ul>
                      {t.fakes.map((f) => (
                        <li key={f.fake}>
                          <span className="dim">{TYPE_LABEL[f.type]}</span>
                          <span>
                            <span className="ap-real">{f.real}</span> → <code>{f.fake}</code>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              )}
            </article>
          ))}
      </div>

      {offer && (
        <div className="ap-line" role="dialog" aria-label="Files dropped on the page">
          <p>
            {offer.length} file{offer.length > 1 ? 's' : ''} dropped on {label}. Read {offer.length > 1 ? 'them' : 'it'} here, on this device, and send only the protected text?
          </p>
          <div className="ap-row">
            <button type="button" className="ap-btn" onClick={() => (void addFiles(offer), setOffer(null))}>
              Attach through Airlock
            </button>
            <button type="button" className="ap-btn ghost" onClick={() => setOffer(null)}>
              Discard
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p className={`ap-line${notice.warn ? ' warn' : ''}`} role="status">
          {notice.text}{' '}
          <button type="button" className="ap-link" onClick={() => setNotice(null)}>
            OK
          </button>
        </p>
      )}

      <form
        className="ap-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="ap-card">
        {(files.length > 0 || reading) && (
          <div className="ap-files">
            {files.map((f) => (
              <span key={f.id} className="ap-file">
                {f.name}
                <button type="button" className="ap-link" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x.id !== f.id))}>
                  ✕
                </button>
              </span>
            ))}
            {reading && <span className="dim">Reading {reading}…</span>}
          </div>
        )}
        <textarea
          ref={box}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder={`Message ${label}, protected`}
          aria-label={`Message ${label}, protected by Airlock`}
          rows={3}
          dir="auto"
          spellCheck={false}
          autoFocus
        />
        <div className="ap-bar">
          <button type="button" className="ap-btn ghost" onClick={() => fileInput.current?.click()} aria-label="Attach a file">
            <Paperclip width={15} height={15} />
            Attach
          </button>
          <input ref={fileInput} type="file" multiple hidden accept={ATTACH_ACCEPT} onChange={(e) => (void addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
          <span className={`ap-count${live ? ' on' : ''}`} aria-live="polite">
            {live ? `${live} will be protected` : draft.trim() ? 'Nothing sensitive found yet' : ''}
          </span>
          {abort.current ? (
            <button type="button" className="ap-btn" onClick={() => abort.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="submit" className="ap-btn" disabled={busy || paused || (!draft.trim() && !files.length)}>
              Protect &amp; send
            </button>
          )}
        </div>
        </div>
        <p className="ap-foot">Every secret found gets a double before it leaves. Check "What left your device".</p>
      </form>
    </div>
  );
}
