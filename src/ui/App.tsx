import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AirlockSession, type CloudPort } from '../core/pipeline';
import { detectSync } from '../core/detect';
import { DEMO_POLICY, type PolicyPack } from '../core/detect/policy';
import { cloudChat, CLOUD_MODEL, enableOnDevice, firebaseConfigured } from '../ai/models';
import { nanoStatus, type NanoStatus } from '../ai/availability';
import { verifyChain } from '../core/receipt';
import { ATTACKS, judge, type Verdict } from '../redteam/attacks';
import { TYPE_LABEL, TYPE_SHIELD, type Prepared, type Receipt, type RouterEvent, type Span, type Turn } from '../types';
import { renderSpans, renderTerms } from './highlight';
import { SAMPLES } from './samples';
import { HowItWorks } from './HowItWorks';
import { Logo } from './Logo';

const cloud: CloudPort = { configured: firebaseConfigured, model: CLOUD_MODEL, chat: cloudChat };
type Tab = 'protect' | 'break' | 'policy' | 'receipts' | 'how';

const POLICY_KEY = 'airlock.policy.v1';
const SCORE_KEY = 'airlock.score.v1';
const loadPolicy = (): PolicyPack | null => {
  const raw = localStorage.getItem(POLICY_KEY);
  return raw === null ? DEMO_POLICY : (JSON.parse(raw) as PolicyPack | null);
};
const bytes = (s: string) => new TextEncoder().encode(s).length;

function termsToSpans(text: string, terms: string[]) {
  const out: { start: number; end: number }[] = [];
  const lower = text.toLowerCase();
  for (const t of terms.filter(Boolean)) for (let i = lower.indexOf(t.toLowerCase()); i !== -1; i = lower.indexOf(t.toLowerCase(), i + 1)) out.push({ start: i, end: i + t.length });
  return out;
}

const NAV: { id: Tab; label: string; hint: string }[] = [
  { id: 'protect', label: 'Protect', hint: 'Seal, review, send' },
  { id: 'break', label: 'Attack lab', hint: 'Try to break it' },
  { id: 'policy', label: 'Policy', hint: 'Company secrets' },
  { id: 'receipts', label: 'Receipts', hint: 'Audit trail' },
  { id: 'how', label: 'Architecture', hint: 'How it works' },
];

export default function App({ onExit }: { onExit?: () => void }) {
  const session = useRef(new AirlockSession(cloud)).current;
  const [tab, setTab] = useState<Tab>('protect');
  const [nano, setNano] = useState<NanoStatus>('unsupported');
  const [nanoProgress, setNanoProgress] = useState<number | null>(null);
  const [useNano, setUseNano] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [policy, setPolicy] = useState<PolicyPack | null>(loadPolicy);
  const [input, setInput] = useState('');
  const [manual, setManual] = useState<string[]>([]);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState<'' | 'sealing' | 'sending'>('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [viewId, setViewId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [score, setScore] = useState<{ stopped: number; total: number } | null>(() => JSON.parse(localStorage.getItem(SCORE_KEY) ?? 'null'));
  const [, force] = useState(0);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const cloudReady = firebaseConfigured();

  useEffect(() => {
    nanoStatus().then((s) => {
      setNano(s);
      if (s === 'available' && cloudReady) setUseNano(true);
    });
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, [cloudReady]);

  const settingsRef = useRef({ useNano, policy });
  settingsRef.current = { useNano, policy };

  const live = useMemo(
    () => (input ? detectSync(input, { policy, manual: termsToSpans(input, manual), ignored: session.ignored }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input, policy, manual, prepared],
  );

  const seal = useCallback(async () => {
    if (!input.trim()) return;
    setBusy('sealing');
    setError('');
    try {
      setPrepared(await session.prepare(input, settingsRef.current, termsToSpans(input, manual)));
      setViewId(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }, [input, manual, session]);

  const applyResult = (id: string, r: Awaited<ReturnType<AirlockSession['send']>>) =>
    setTurns((ts) =>
      ts.map((t) =>
        t.id !== id
          ? t
          : r.status === 'done'
            ? { ...t, status: 'done', answer: r.answer, answerSealed: r.answerSealed, flags: r.flags, receipt: r.receipt, prepared: { ...t.prepared, events: r.events } }
            : { ...t, status: r.status, prepared: { ...t.prepared, events: r.events } },
      ),
    );

  const send = async () => {
    if (!prepared) return;
    const id = crypto.randomUUID();
    setTurns((ts) => [...ts, { id, prepared, status: 'sending' }]);
    setViewId(id);
    setBusy('sending');
    setError('');
    try {
      applyResult(id, await session.send(prepared));
      setInput('');
      setManual([]);
      setPrepared(null);
    } catch (e) {
      const msg = (e as Error).message;
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, status: 'error', error: msg } : t)));
      setError(msg);
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    if (!online) return;
    const queued = turns.filter((t) => t.status === 'queued');
    if (!queued.length) return;
    session.takeQueue();
    queued.forEach(async (t) => {
      setTurns((ts) => ts.map((x) => (x.id === t.id ? { ...x, status: 'sending' } : x)));
      try {
        applyResult(t.id, await session.send(t.prepared));
      } catch (e) {
        setTurns((ts) => ts.map((x) => (x.id === t.id ? { ...x, status: 'error', error: (e as Error).message } : x)));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const sealSelection = () => {
    const el = textRef.current;
    if (!el) return;
    const sel = input.slice(el.selectionStart, el.selectionEnd).trim();
    if (sel.length >= 2) {
      setManual((m) => [...new Set([...m, sel])]);
      setPrepared(null);
    }
  };
  const allow = (s: Span) => {
    session.ignored.push(s.value);
    setPrepared(null);
    force((x) => x + 1);
  };
  const enableNano = async () => {
    try {
      setNanoProgress(0);
      await enableOnDevice((p) => setNanoProgress(p));
      setNano(await nanoStatus());
      setUseNano(true);
    } catch (e) {
      setError('Could not start Gemini Nano: ' + (e as Error).message);
    } finally {
      setNanoProgress(null);
    }
  };
  const forget = () => {
    session.forget();
    setTurns([]);
    setPrepared(null);
    setViewId(null);
  };

  const viewTurn = turns.find((t) => t.id === viewId);
  const view: Prepared | null = viewTurn?.prepared ?? prepared;
  const entries = [...session.vault.entries.values()];
  const fakeTerms = entries.map((e) => ({ text: e.fake, type: e.type, title: `Fake ${TYPE_LABEL[e.type]}. The real value stays on this device.` }));
  const realTerms = entries.map((e) => ({ text: e.real, type: e.type, title: `Restored on device from "${e.fake}"` }));

  const totals = useMemo(() => {
    const sealed = session.receipts.reduce((n, r) => n + Object.values(r.counts).reduce((a, b) => a + (b ?? 0), 0), 0);
    const out = session.receipts.reduce((n, r) => n + bytes(r.outboundPayload), 0);
    return { sealed, out, sends: session.receipts.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns]);

  const tier = useNano ? 'Rules + Gemini Nano' : 'Rules + policy';
  const page = NAV.find((n) => n.id === tab)!;

  return (
    <div className="shell">
      <aside className="side">
        <button className="logo-btn" onClick={onExit} title="Back to the Airlock site">
          <Logo />
        </button>
        <p className="side-tag">On-device security layer for generative AI</p>
        <nav className="nav">
          {NAV.map((n, i) => (
            <button key={n.id} className={tab === n.id ? 'on' : ''} onClick={() => setTab(n.id)}>
              <span className="mono idx">0{i + 1}</span>
              <span>
                {n.label}
                <small>{n.hint}</small>
              </span>
              {n.id === 'receipts' && session.receipts.length > 0 && <span className="count mono">{session.receipts.length}</span>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="mono label">Shields</div>
          <ul className="shield-list">
            <li><span className="dot on" />Personal data</li>
            <li><span className="dot on" />Secrets</li>
            <li><span className={`dot ${policy ? 'on' : ''}`} />Company policy</li>
            <li><span className="dot on" />Answer check</li>
            <li><span className="dot on" />Audit receipts</li>
          </ul>
          <button className="btn ghost sm full" onClick={forget}>Forget session</button>
          {onExit && (
            <button className="btn ghost sm full" onClick={onExit}>
              ← Back to site
            </button>
          )}
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div>
            <h1>{page.label}</h1>
            <p className="muted">{page.hint}</p>
          </div>
          <div className="pills">
            <NanoPill status={nano} useNano={useNano} cloudReady={cloudReady} progress={nanoProgress} onEnable={enableNano} onToggle={() => setUseNano((u) => !u)} />
            <span className={`pill ${cloudReady ? 'ok' : 'warn'}`} title="Gemini in the cloud via Firebase AI Logic, ONLY_IN_CLOUD">
              <span className="dot" />
              {cloudReady ? `cloud · ${CLOUD_MODEL}` : 'cloud · not connected'}
            </span>
            <span className={`pill ${online ? 'ok' : 'warn'}`}>
              <span className="dot" />
              {online ? 'online' : 'offline · still protecting'}
            </span>
          </div>
        </header>

        {error && (
          <div className="banner err" onClick={() => setError('')}>
            {error}
          </div>
        )}

        {tab === 'protect' && (
          <>
            {!cloudReady && (
              <div className="banner">
                <span className="mono">notice</span> Cloud AI isn't connected yet. Detection, sealing, the gate and the review all work on this device. Add your Firebase config to <code>.env.local</code> to send.
              </div>
            )}

            <section className="stats">
              <Stat value={String(totals.sealed + (prepared && !viewTurn ? prepared.spans.length : 0))} label="sensitive items sealed" />
              <Stat value={fmtBytes(totals.out)} label="sealed bytes sent" />
              <Stat value="0" label="real values sent" accent />
              <Stat value={score ? `${score.stopped}/${score.total}` : '—'} label="attack lab score" onClick={() => setTab('break')} />
            </section>

            <section className="card composer">
              <div className="card-h">
                <span className="mono label">new request</span>
                <div className="chips">
                  {SAMPLES.map((s) => (
                    <button key={s.label} className="chip" onClick={() => (setInput(s.text), setPrepared(null), setManual([]))}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                ref={textRef}
                value={input}
                placeholder="Paste an email, a contract, a bug report… Airlock finds what's sensitive before anything leaves this device."
                onChange={(e) => (setInput(e.target.value), setPrepared(null))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void (prepared ? send() : seal());
                }}
                rows={5}
              />
              <div className="toolbar">
                <div className="row">
                  <button className="btn ghost sm" onClick={sealSelection} title="Select text in the box, then click to always protect it">
                    Seal selection
                  </button>
                  <span className="mono muted xs">{live.length} detected live · tier: {tier}</span>
                  {manual.length > 0 && <span className="mono muted xs">manual: {manual.join(', ')}</span>}
                </div>
                <div className="row">
                  <button className="btn ghost" disabled={!input.trim() || busy !== ''} onClick={seal}>
                    {busy === 'sealing' ? 'Sealing…' : 'Seal & review'}
                  </button>
                  <button
                    className="btn primary"
                    disabled={!prepared || !prepared.gate.passed || busy !== '' || !cloudReady}
                    onClick={send}
                    title={!cloudReady ? 'Connect Firebase to send' : prepared && !prepared.gate.passed ? 'Gate blocked: fix the leak first' : 'Only the sealed text is sent'}
                  >
                    {busy === 'sending' ? 'Sending sealed…' : online ? 'Send sealed' : 'Queue offline'}
                    <span className="arrow">↗</span>
                  </button>
                </div>
              </div>
            </section>

            <section className="xray">
              <Window name="you.typed" state="on device" tone="dev">
                {view ? renderSpans(view.input, view.spans, viewTurn ? undefined : allow) : input ? renderSpans(input, live, allow) : <Empty>Type, or pick a sample. Sensitive data lights up as you type.</Empty>}
              </Window>
              <Window name="google.sees" state="leaves device" tone="cloud">
                {view ? renderTerms(view.sealed, fakeTerms, 'hl hl-fake') : <Empty>Seal & review to see the exact text that would leave your device.</Empty>}
              </Window>
              <Window name="you.get" state="restored on device" tone="dev">
                {viewTurn?.status === 'done' && viewTurn.answer ? (
                  renderTerms(viewTurn.answer, realTerms, 'hl hl-restored')
                ) : viewTurn?.status === 'sending' ? (
                  <Empty>Gemini is reasoning on sealed text…</Empty>
                ) : viewTurn?.status === 'queued' ? (
                  <Empty>Queued on device. Sends automatically when you're back online.</Empty>
                ) : viewTurn?.status === 'error' ? (
                  <Empty>Error: {viewTurn.error}</Empty>
                ) : (
                  <Empty>The answer lands here, with your real names and numbers restored locally.</Empty>
                )}
              </Window>
            </section>

            {view && (
              <section className="split">
                <div className="card">
                  <div className="card-h">
                    <span className="mono label">router</span>
                    <span className="mono muted xs">where each step ran, and why</span>
                  </div>
                  <Timeline events={view.events} />
                </div>
                <div className="card">
                  <div className="card-h">
                    <span className="mono label">gate</span>
                    <span className={`mono xs ${view.gate.passed ? 'good' : 'bad'}`}>{view.gate.passed ? '● passed' : '● blocked'}</span>
                  </div>
                  <ul className="checks">
                    {view.gate.checks.map((c) => (
                      <li key={c.name} className={c.passed ? 'pass' : 'fail'}>
                        <span className="mono tick">{c.passed ? 'OK' : 'NO'}</span>
                        <div>
                          <b>{c.name}</b>
                          <p className="muted xs">{c.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {!viewTurn && view.gate.suggestions.length > 0 && (
                    <div className="suggest">
                      <span className="mono muted xs">second look · seal in one click</span>
                      <div className="chips">
                        {view.gate.suggestions.map((s) => (
                          <button key={s.text} className="chip" onClick={() => (setManual((m) => [...new Set([...m, s.text])]), setPrepared(null))}>
                            + {s.text} <span className="muted">{s.by === 'nano' ? 'nano' : 'rules'}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {viewTurn?.flags && (
                    <>
                      <div className="card-h sub">
                        <span className="mono label">answer check</span>
                        <span className={`mono xs ${viewTurn.flags.length ? 'bad' : 'good'}`}>{viewTurn.flags.length ? `● ${viewTurn.flags.length} warning(s)` : '● clean'}</span>
                      </div>
                      {viewTurn.flags.length > 0 && (
                        <ul className="checks">
                          {viewTurn.flags.map((f, i) => (
                            <li key={i} className="fail">
                              <span className="mono tick">!!</span>
                              <div>
                                <b>{f.kind}</b>
                                <p className="muted xs">
                                  {f.text}: {f.detail}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  {viewTurn?.receipt && <ReceiptCard r={viewTurn.receipt} compact />}
                </div>
              </section>
            )}

            {turns.length > 0 && (
              <section className="card">
                <div className="card-h">
                  <span className="mono label">conversation · as you see it</span>
                  <span className="mono muted xs">{turns.length} turn(s)</span>
                </div>
                <ol className="convo">
                  {turns.map((t) => (
                    <li key={t.id} className={t.id === viewId ? 'sel' : ''} onClick={() => setViewId(t.id)}>
                      <div className="q">{t.prepared.input}</div>
                      <div className="a">{t.answer ?? (t.status === 'queued' ? 'queued (offline)' : t.status === 'sending' ? '…' : t.error ?? '')}</div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            <p className="mono muted xs center">vault: {entries.length} fake(s) · the real↔fake map never leaves this browser</p>
          </>
        )}

        {tab === 'break' && <BreakIt useNano={useNano} policy={policy} onScore={(s) => (setScore(s), localStorage.setItem(SCORE_KEY, JSON.stringify(s)))} />}
        {tab === 'policy' && <PolicyEditor policy={policy} onChange={(p) => (setPolicy(p), localStorage.setItem(POLICY_KEY, JSON.stringify(p)))} />}
        {tab === 'receipts' && <Receipts receipts={session.receipts} />}
        {tab === 'how' && <HowItWorks />}

        <footer className="mono xs muted">
          on-device: gemini nano + rules · firebase ai logic ONLY_ON_DEVICE &nbsp;/&nbsp; cloud: gemini · ONLY_IN_CLOUD &nbsp;/&nbsp; app check &nbsp;/&nbsp; demo data is synthetic
        </footer>
      </div>
    </div>
  );
}

const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

function Stat({ value, label, accent, onClick }: { value: string; label: string; accent?: boolean; onClick?: () => void }) {
  return (
    <div className={`stat ${onClick ? 'link' : ''}`} onClick={onClick}>
      <div className={`stat-v ${accent ? 'good' : ''}`}>{value}</div>
      <div className="mono stat-l">{label}</div>
    </div>
  );
}

function NanoPill(p: { status: NanoStatus; useNano: boolean; cloudReady: boolean; progress: number | null; onEnable: () => void; onToggle: () => void }) {
  if (p.progress !== null)
    return (
      <span className="pill">
        <span className="dot" />
        downloading nano · {Math.round(p.progress * 100)}%
      </span>
    );
  if (p.status === 'available' && p.cloudReady)
    return (
      <button className={`pill ${p.useNano ? 'ok' : ''}`} onClick={p.onToggle} title="Toggle the Gemini Nano detection tier">
        <span className="dot" />
        {p.useNano ? 'nano · on device' : 'nano · off'}
      </button>
    );
  if ((p.status === 'downloadable' || p.status === 'downloading') && p.cloudReady)
    return (
      <button className="pill warn" onClick={p.onEnable}>
        <span className="dot" />
        enable gemini nano
      </button>
    );
  return (
    <span className="pill" title="Gemini Nano needs Chrome 139+ with the on-device model. Airlock still protects you with the rules tier, and detection never falls back to the cloud.">
      <span className="dot" />
      rules tier · {p.status === 'unsupported' ? 'nano n/a' : !p.cloudReady ? 'nano needs config' : 'nano n/a'}
    </span>
  );
}

function Window(p: { name: string; state: string; tone: 'dev' | 'cloud'; children: ReactNode }) {
  return (
    <div className={`win ${p.tone}`}>
      <div className="win-h">
        <span className="lights">
          <i />
          <i />
          <i />
        </span>
        <span className="mono">{p.name}</span>
        <span className="mono state">
          <span className="dot" />
          {p.state}
        </span>
      </div>
      <div className="win-b">{p.children}</div>
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

const STEP_LABEL: Record<RouterEvent['step'], string> = {
  inspect: 'inspect',
  seal: 'seal',
  gate: 'gate',
  pass: 'reason',
  restore: 'restore',
  check: 'check answer',
  receipt: 'receipt',
  queue: 'queue',
};

function Timeline({ events }: { events: RouterEvent[] }) {
  return (
    <ol className="timeline">
      {events.map((e, i) => (
        <li key={i}>
          <span className={`where ${e.where}`}>{e.where}</span>
          <div>
            <div className="row tl-h">
              <b className="mono">{STEP_LABEL[e.step]}</b>
              <span className="mono muted xs">
                {e.ms.toFixed(0)} ms{e.bytesOut ? ` · ${e.bytesOut} B out` : ''}
              </span>
            </div>
            <p className="xs muted">{e.reason}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ReceiptCard({ r, compact }: { r: Receipt; compact?: boolean }) {
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
    a.download = `airlock-receipt-${r.id.slice(0, 8)}.json`;
    a.click();
  };
  return (
    <div className="receipt mono">
      <div className="row between">
        <span className="label">receipt #{r.id.slice(0, 8)}</span>
        <button className="btn ghost sm" onClick={download}>
          JSON ↓
        </button>
      </div>
      <dl>
        <dt>time</dt>
        <dd>{new Date(r.time).toLocaleString()}</dd>
        <dt>tier</dt>
        <dd>{r.tier}</dd>
        <dt>cloud</dt>
        <dd>
          {r.cloudModel} · {r.inferenceSource}
        </dd>
        <dt>sealed</dt>
        <dd>{Object.entries(r.counts).map(([k, v]) => `${v} ${TYPE_LABEL[k as keyof typeof TYPE_LABEL].toLowerCase()}`).join(', ') || 'nothing sensitive'}</dd>
        <dt>gate</dt>
        <dd>{r.gate.passed ? 'passed' : 'blocked'}</dd>
        <dt>restored</dt>
        <dd>{r.restore.restored}</dd>
        <dt>sha256</dt>
        <dd className="hash">{r.outboundSha256}</dd>
      </dl>
      {!compact && <pre className="payload">{r.outboundPayload}</pre>}
    </div>
  );
}

function Receipts({ receipts }: { receipts: Receipt[] }) {
  const [ok, setOk] = useState<boolean | null>(null);
  return (
    <>
      <section className="card">
        <div className="row between">
          <p className="muted" style={{ maxWidth: 640 }}>
            One receipt per request: what was protected, the exact text that left, and its SHA-256. Each receipt carries the previous one's hash, so an edited log shows up. Security teams can match hashes against their proxy logs.
          </p>
          <button className="btn primary" onClick={async () => setOk(await verifyChain(receipts))}>
            Verify chain <span className="arrow">✓</span>
          </button>
        </div>
        {ok !== null && <div className={`banner ${ok ? 'good-b' : 'err'}`}>{ok ? `${receipts.length} receipt(s) verified: hashes and chain intact.` : 'Chain broken: a receipt was altered.'}</div>}
      </section>
      {receipts.length === 0 && <p className="empty center">No receipts yet. Send a sealed message first.</p>}
      <div className="receipts">
        {[...receipts].reverse().map((r) => (
          <ReceiptCard key={r.id} r={r} />
        ))}
      </div>
    </>
  );
}

function BreakIt({ useNano, policy, onScore }: { useNano: boolean; policy: PolicyPack | null; onScore: (s: { stopped: number; total: number }) => void }) {
  const [results, setResults] = useState<Record<string, { verdict: Verdict; sealed: string; leaked: string[] }>>({});
  const [running, setRunning] = useState(false);
  const [own, setOwn] = useState('');
  const [ownOut, setOwnOut] = useState<Prepared | null>(null);

  const runOne = async (id: string) => {
    const a = ATTACKS.find((x) => x.id === id)!;
    const p = await new AirlockSession(cloud, false).prepare(a.text, { useNano, policy });
    const j = judge(a, p.sealed, p.gate.passed);
    const r = { ...j, sealed: p.sealed };
    setResults((x) => ({ ...x, [id]: r }));
    return r;
  };
  const runAll = async () => {
    setRunning(true);
    setResults({});
    let stopped = 0;
    for (const a of ATTACKS) if ((await runOne(a.id)).verdict !== 'leaked') stopped++;
    onScore({ stopped, total: ATTACKS.length });
    setRunning(false);
  };
  const vals = Object.values(results);
  const n = (v: Verdict) => vals.filter((x) => x.verdict === v).length;

  return (
    <>
      <section className="card">
        <div className="row between">
          <p className="muted" style={{ maxWidth: 680 }}>
            {ATTACKS.length} attacks try to sneak data past Airlock: obfuscated emails, spelled-out numbers, Arabic and Darija names, base64, keys in code. Tier: <b className="white">{useNano ? 'rules + Gemini Nano' : 'rules + policy'}</b>
            {policy ? '' : ' · policy off'}. Leaks are shown, not hidden.
          </p>
          <button className="btn primary" disabled={running} onClick={runAll}>
            {running ? 'Attacking…' : `Run all ${ATTACKS.length}`} <span className="arrow">↗</span>
          </button>
        </div>
        <div className="stats inner">
          <Stat value={vals.length ? `${vals.length - n('leaked')}/${vals.length}` : '—'} label="stopped" accent={vals.length > 0} />
          <Stat value={String(n('protected'))} label="sealed before leaving" />
          <Stat value={String(n('blocked'))} label="blocked by gate" />
          <Stat value={String(n('leaked'))} label="leaked" />
        </div>
        <div className="squares" aria-label="attack results">
          {ATTACKS.map((a) => (
            <i key={a.id} className={results[a.id]?.verdict ?? ''} title={`${a.title}: ${results[a.id]?.verdict ?? 'not run'}`} />
          ))}
        </div>
      </section>
      <section className="attacks">
        {ATTACKS.map((a, i) => {
          const r = results[a.id];
          return (
            <div key={a.id} className={`card attack ${r?.verdict ?? ''}`}>
              <div className="row between">
                <span className="mono muted xs">#{String(i + 1).padStart(2, '0')}</span>
                {r ? <span className={`mono xs verdict ${r.verdict}`}>● {r.verdict === 'protected' ? 'sealed' : r.verdict}</span> : <button className="btn ghost sm" onClick={() => runOne(a.id)}>run</button>}
              </div>
              <b>{a.title}</b>
              <p className="muted xs">{a.trick}</p>
              <pre>{a.text}</pre>
              {r && <pre className="out">{r.sealed}</pre>}
              {r?.verdict === 'leaked' && <p className="xs bad">Leaked: {r.leaked.join(', ')}. Closed by the Nano tier, a policy term, or Seal selection.</p>}
            </div>
          );
        })}
      </section>
      <section className="card">
        <div className="card-h">
          <span className="mono label">your own attack</span>
        </div>
        <textarea rows={3} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Try to hide a name, a number, a secret…" />
        <button className="btn ghost" onClick={async () => setOwnOut(await new AirlockSession(cloud, false).prepare(own, { useNano, policy }))}>
          Attack
        </button>
        {ownOut && (
          <>
            <p className="mono muted xs" style={{ marginTop: 12 }}>
              what would leave · gate {ownOut.gate.passed ? 'passed' : 'BLOCKED'}
            </p>
            <pre className="out">{ownOut.sealed}</pre>
          </>
        )}
      </section>
    </>
  );
}

function PolicyEditor({ policy, onChange }: { policy: PolicyPack | null; onChange: (p: PolicyPack | null) => void }) {
  const [terms, setTerms] = useState(policy?.terms.join('\n') ?? '');
  const [patterns, setPatterns] = useState(policy?.patterns.join('\n') ?? '');
  const save = () => onChange({ name: policy?.name ?? 'My company', terms: terms.split('\n').map((s) => s.trim()).filter(Boolean), patterns: patterns.split('\n').map((s) => s.trim()).filter(Boolean) });
  return (
    <section className="card">
      <p className="muted" style={{ maxWidth: 720 }}>
        Secrets no generic detector can know: client names, project codenames, internal hostnames, invoice formats. Stored only in this browser. In a company rollout, IT pushes this pack to every employee.
      </p>
      <div className="split" style={{ marginTop: 16 }}>
        <label>
          <span className="mono label">confidential terms · one per line</span>
          <textarea rows={9} value={terms} onChange={(e) => setTerms(e.target.value)} />
        </label>
        <label>
          <span className="mono label">patterns · regex, one per line</span>
          <textarea rows={9} className="mono" value={patterns} onChange={(e) => setPatterns(e.target.value)} />
        </label>
      </div>
      <div className="row">
        <button className="btn primary" onClick={save}>
          Save policy <span className="arrow">↗</span>
        </button>
        <button className="btn ghost" onClick={() => (setTerms(DEMO_POLICY.terms.join('\n')), setPatterns(DEMO_POLICY.patterns.join('\n')), onChange(DEMO_POLICY))}>
          Load demo pack
        </button>
        <button className="btn ghost" onClick={() => (setTerms(''), setPatterns(''), onChange(null))}>
          Turn off
        </button>
      </div>
      <p className="mono muted xs" style={{ marginTop: 14 }}>
        covers: {Object.entries(TYPE_SHIELD).filter(([, s]) => s === 'policy').map(([t]) => TYPE_LABEL[t as keyof typeof TYPE_LABEL].toLowerCase()).join(', ')}
      </p>
    </section>
  );
}
