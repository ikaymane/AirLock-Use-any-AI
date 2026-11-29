import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Mark } from './Logo';
import { ATTACKS, RULES_TIER_LIMITS } from '../redteam/attacks';
import './landing.css';

// Same list the Attack lab runs and the red-team test suite enforces: the claim can't drift.
const ATTACK_TOTAL = ATTACKS.length;
const ATTACK_STOPPED = ATTACK_TOTAL - RULES_TIER_LIMITS.size;

/* ---------- small hooks ---------- */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('.rv');
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))),
      { threshold: 0.18, rootMargin: '0px 0px -40px 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function CountUp({ to, suffix = '', dur = 1400 }: { to: number; suffix?: string; dur?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    const el = ref.current!;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (t: number) => {
        const k = Math.min(1, (t - t0) / dur);
        setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => (io.disconnect(), cancelAnimationFrame(raf));
  }, [to, dur]);
  return (
    <span ref={ref}>
      {v}
      {suffix}
    </span>
  );
}

/* ---------- hero live demo ---------- */
type Seg = { t: string; fake?: string; kind?: 'privacy' | 'secrets' | 'policy' };
const DEMO: Seg[] = [
  { t: 'Write a warning letter to ' },
  { t: 'Youssef Alami', fake: 'Karim Bennani', kind: 'privacy' },
  { t: ', CIN ' },
  { t: 'BE482913', fake: 'QD730154', kind: 'privacy' },
  { t: ', tel ' },
  { t: '+212 6 61 23 45 67', fake: '+212 6 33 58 70 37', kind: 'privacy' },
  { t: '. Late 6 times on ' },
  { t: 'Project Falcon', fake: 'Project Fennec', kind: 'policy' },
  { t: '. DB key ' },
  { t: 'sk-proj-9fKx2LmQ7', fake: 'sk-proj-T4wQ8nRb3', kind: 'secrets' },
  { t: '.' },
];
const TOTAL = DEMO.reduce((n, s) => n + s.t.length, 0);
const STEPS = ['inspect', 'seal', 'gate', 'reason', 'restore'] as const;

function HeroDemo() {
  // phases: 0 typing, 1 detect, 2 seal, 3 gate, 4 cloud, 5 restored (hold)
  const [chars, setChars] = useState(0);
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    let timers: number[] = [];
    const run = () => {
      setChars(0);
      setPhase(0);
      const typeMs = 2200;
      const t0 = performance.now();
      const typer = window.setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / typeMs);
        setChars(Math.round(TOTAL * k));
        if (k >= 1) window.clearInterval(typer);
      }, 30);
      timers = [
        typer,
        window.setTimeout(() => setPhase(1), typeMs + 250),
        window.setTimeout(() => setPhase(2), typeMs + 1450),
        window.setTimeout(() => setPhase(3), typeMs + 2500),
        window.setTimeout(() => setPhase(4), typeMs + 3300),
        window.setTimeout(() => setPhase(5), typeMs + 4500),
        window.setTimeout(run, typeMs + 8200),
      ];
    };
    run();
    return () => timers.forEach((t) => (window.clearTimeout(t), window.clearInterval(t)));
  }, []);

  let left = chars;
  const typed = DEMO.map((s, i) => {
    const show = s.t.slice(0, Math.max(0, left));
    left -= s.t.length;
    if (!show) return null;
    return s.kind && phase >= 1 ? (
      <mark key={i} className={`dm dm-${s.kind} pop`} style={{ animationDelay: `${(i >> 1) * 90}ms` }}>
        {show}
      </mark>
    ) : (
      <span key={i}>{show}</span>
    );
  });
  let fakeN = 0;
  const sealed = DEMO.map((s, i) =>
    s.fake ? (
      <mark key={i} className="dm dm-fake pop" style={{ animationDelay: `${fakeN++ * 110}ms` }}>
        {s.fake}
      </mark>
    ) : (
      <span key={i}>{s.t}</span>
    ),
  );
  const stepOn = (k: number) => (phase >= 5 ? 5 : phase === 4 ? 3 : phase === 3 ? 2 : phase === 2 ? 1 : phase === 1 ? 0 : -1) >= k;

  return (
    <div className="demo">
      <div className="demo-wins">
        <DemoWin name="AL-A · inner chamber" state="on device" lamp={[phase >= 1, phase >= 2, phase >= 3]}>
          <p className="demo-text">
            {typed}
            {phase === 0 && <span className="caret" />}
          </p>
        </DemoWin>
        <div className={`lock-gate ${phase >= 3 ? 'open' : ''}`} aria-hidden>
          <span />
          <span />
        </div>
        <DemoWin name="AL-B · what leaves" state="leaves device" cloud lamp={[false, phase >= 2, phase >= 3]}>
          {phase >= 2 ? <p className="demo-text">{sealed}</p> : <p className="demo-empty">waiting for the airlock…</p>}
        </DemoWin>
      </div>
      <div className="demo-steps mono">
        {STEPS.map((s, i) => (
          <span key={s} className={`ds ${stepOn(i) ? 'on' : ''} ${s === 'reason' ? 'cloud' : ''}`}>
            <i />
            {s}
            <small>{s === 'reason' ? 'cloud' : 'device'}</small>
          </span>
        ))}
        <span className={`ds-result ${phase >= 5 ? 'on' : ''}`}>0 real values sent</span>
      </div>
    </div>
  );
}

function DemoWin({ name, state, cloud, lamp, children }: { name: string; state: string; cloud?: boolean; lamp: [boolean, boolean, boolean]; children: ReactNode }) {
  return (
    <div className={`dwin ${cloud ? 'cloud' : ''}`}>
      <div className="dwin-h">
        <span className="tl lamp" title="red: sensitive found · amber: sealed · green: clear">
          <i className={lamp[0] ? 'on' : ''} />
          <i className={lamp[1] ? 'on' : ''} />
          <i className={lamp[2] ? 'on' : ''} />
        </span>
        <span className="mono">{name}</span>
        <span className="mono st">
          <b />
          {state}
        </span>
      </div>
      <div className="dwin-b">{children}</div>
    </div>
  );
}

/* ---------- floating side cards ---------- */
function Float({ className, title, lines, status }: { className: string; title: string; lines: [string, string?][]; status: string }) {
  return (
    <div className={`float ${className}`} aria-hidden>
      <div className="dwin-h">
        <span className="tl lamp">
          <i />
          <i />
          <i className="on" />
        </span>
        <span className="mono">{title}</span>
        <span className="mono st">
          <b />
          {status}
        </span>
      </div>
      <div className="float-b mono">
        {lines.map(([a, b], i) => (
          <div key={i}>
            <span className="fk">{a}</span> {b && <span className="fv">{b}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

const SHIELDS = [
  { c: 'white', t: 'Personal data', d: 'Names in Latin, Arabic and Darija, emails, phones, CIN, IBAN and RIB, cards, dates.', k: 'PII' },
  { c: 'red', t: 'Secrets', d: 'API keys, passwords, tokens, private keys, server IPs, signed links.', k: 'KEYS' },
  { c: 'violet', t: 'Company policy', d: 'Client names, project codenames, internal hosts. Pushed by IT, stays on device.', k: 'POLICY' },
  { c: 'amber', t: 'Answer check', d: 'Altered placeholders, injected links and risky instructions on the way back in.', k: 'INBOUND' },
  { c: 'green', t: 'Audit receipts', d: 'SHA-256 of exactly what left, chained, verifiable. Proof instead of promises.', k: 'AUDIT' },
];

const FLOW = [
  ['01', 'Inspect', 'device', 'Gemini Nano, rules and your policy find what is sensitive.'],
  ['02', 'Seal', 'device', 'Real values become realistic, consistent fakes.'],
  ['03', 'Gate', 'device', 'Double lock. Nothing real may cross. You review what leaves.'],
  ['04', 'Reason', 'cloud', 'Gemini thinks on sealed text only, via Firebase AI Logic.'],
  ['05', 'Restore', 'device', 'Fakes become real again, by exact mapping. No AI rewrite.'],
  ['06', 'Check', 'device', 'The answer is screened for tricks before you read it.'],
  ['07', 'Receipt', 'device', 'A fingerprint of exactly what left. Chained. Auditable.'],
] as const;

/* ---------- page ---------- */
export function Landing({ onEnter, onChat }: { onEnter: () => void; onChat: () => void }) {
  useReveal();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const f = () => setScrolled(scrollY > 20);
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, []);
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="site">
      <header className={`snav ${scrolled ? 'scrolled' : ''}`}>
        <a className="slogo" href="#" onClick={(e) => (e.preventDefault(), scrollTo({ top: 0, behavior: 'smooth' }))}>
          <Mark size={22} />
          <span>AIRLOCK</span>
        </a>
        <nav>
          <button onClick={() => go('how')}>How it works</button>
          <button onClick={() => go('shields')}>Shields</button>
          <button onClick={() => go('lab')}>Attack lab</button>
          <button onClick={() => go('proof')}>Proof</button>
        </nav>
        <div className="row">
          <button className="sbtn line sm" onClick={onEnter}>
            Dashboard
          </button>
          <button className="sbtn white sm" onClick={onChat}>
            Open ChatLock
          </button>
        </div>
      </header>

      {/* HERO */}
      <section className="hero">
        <div className="glow" aria-hidden />
        <Float className="f1" title="gate" status="passed" lines={[['lock 1', 'no real value ✓'], ['lock 2', 'rules re-scan ✓'], ['nano', 'second opinion ✓']]} />
        <Float className="f2" title="receipt" status="chained" lines={[['sealed', '4 items'], ['sha256', '9c1e…a07b'], ['cloud', 'gemini · in_cloud']]} />
        <Float className="f3" title="router" status="live" lines={[['inspect', 'device · 4 ms'], ['seal', 'device · 2 ms'], ['reason', 'cloud · sealed only']]} />
        <Float className="f4" title="attack lab" status={`${ATTACK_STOPPED}/${ATTACK_TOTAL}`} lines={[['obfuscated email', 'sealed'], ['darija name', 'sealed'], ['base64 email', 'sealed']]} />

        <div className="hero-in">
          <button className="badge mono rise" style={{ animationDelay: '60ms' }} onClick={() => go('how')}>
            Built for #BuildHybridAI · Gemini Nano + Gemini <b>→</b>
          </button>
          <h1 className="rise" style={{ animationDelay: '140ms' }}>
            Use any AI.
            <br />
            <span className="dimmed">Keep every secret.</span>
          </h1>
          <p className="lede rise" style={{ animationDelay: '240ms' }}>
            Airlock is the on-device security layer between your company and generative AI. Private data is sealed on your device. Only realistic fakes reach the cloud. The real answer comes back to you. PDF, Office files, scans and emails too: what your eye cannot see stays behind.
          </p>
          <div className="cta rise" style={{ animationDelay: '320ms' }}>
            <button className="sbtn white" onClick={onChat}>
              Start a protected chat <span className="ar">↗</span>
            </button>
            <button className="sbtn line" onClick={onEnter}>
              Security dashboard
            </button>
          </div>
          <div className="hero-stats rise" style={{ animationDelay: '420ms' }}>
            <div>
              <b className="g">0</b>
              <span className="mono">real values sent</span>
            </div>
            <div>
              <b>
                {ATTACK_STOPPED}/{ATTACK_TOTAL}
              </b>
              <span className="mono">attacks stopped</span>
            </div>
            <div>
              <b>6/7</b>
              <span className="mono">steps on device</span>
            </div>
          </div>
        </div>

        <div className="rise" style={{ animationDelay: '520ms' }}>
          <HeroDemo />
        </div>
      </section>

      {/* PROBLEM */}
      <section id="problem" className="sec">
        <p className="eyebrow mono rv">the problem</p>
        <h2 className="rv">
          Companies say no to AI
          <br />
          <span className="dimmed">because of data leaks.</span>
        </h2>
        <div className="grid3">
          <div className="pcard rv">
            <span className="mono k">01</span>
            <b>Every paste is a leak</b>
            <p>Names, client details, IDs and keys go straight to someone else's server, often in another country.</p>
          </div>
          <div className="pcard rv" style={{ transitionDelay: '90ms' }}>
            <span className="mono k">02</span>
            <b>Bans create shadow AI</b>
            <p>People use AI anyway, in secret. The company keeps the risk and loses control.</p>
          </div>
          <div className="pcard rv" style={{ transitionDelay: '180ms' }}>
            <span className="mono k">03</span>
            <b>The law is watching</b>
            <p>GDPR in Europe and law 09-08 in Morocco (CNDP) make every leak a compliance event.</p>
          </div>
        </div>
      </section>

      {/* HOW */}
      <section id="how" className="sec">
        <p className="eyebrow mono rv">hybrid by design</p>
        <h2 className="rv">
          Private where it matters.
          <br />
          <span className="dimmed">Powerful where it counts.</span>
        </h2>
        <p className="sub rv">Everything that touches real data runs on your device. Only the heavy thinking runs in the cloud, on sealed text. Offline? Steps one to three keep running. No Gemini Nano? The rules tier still protects you, and detection never falls back to the cloud.</p>
        <div className="lanes rv">
          <div className="lane-label mono">
            <span>device</span>
            <span>cloud</span>
          </div>
          <div className="flow7">
            {FLOW.map(([n, name, where, d], i) => (
              <div key={n} className={`f7 ${where}`} style={{ transitionDelay: `${i * 70}ms` }}>
                <span className="mono n">{n}</span>
                <b>{name}</b>
                <span className={`mono tag ${where}`}>{where}</span>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SHIELDS */}
      <section id="shields" className="sec">
        <p className="eyebrow mono rv">one layer, five shields</p>
        <h2 className="rv">Not a name hider. A security layer.</h2>
        <div className="shields5">
          {SHIELDS.map((s, i) => (
            <div key={s.t} className={`sh rv c-${s.c}`} style={{ transitionDelay: `${i * 80}ms` }}>
              <span className="mono k">{s.k}</span>
              <b>{s.t}</b>
              <p>{s.d}</p>
              <i className="bar" />
            </div>
          ))}
        </div>
      </section>

      {/* LAB */}
      <section id="lab" className="sec">
        <div className="lab rv">
          <div>
            <p className="eyebrow mono">attack lab</p>
            <h2>
              We attack ourselves.
              <br />
              <span className="dimmed">On stage.</span>
            </h2>
            <p className="sub">
              {ATTACK_TOTAL} attacks: obfuscated emails, invisible characters, look-alike letters, Arabic and Darija names, base64 and hex, keys hidden in code and JSON. The score is public, and so is the leak.
            </p>
            <button className="sbtn white" onClick={onEnter}>
              Try to break it <span className="ar">↗</span>
            </button>
          </div>
          <div className="lab-score">
            <div className="big">
              <CountUp to={ATTACK_STOPPED} />
              <span className="dimmed">/{ATTACK_TOTAL}</span>
            </div>
            <span className="mono muted">stopped by the rules tier alone · no Nano</span>
            <div className="sq">
              {Array.from({ length: ATTACK_TOTAL }, (_, i) => (
                <i key={i} className={i >= ATTACK_STOPPED ? 'r' : 'g'} style={{ animationDelay: `${300 + i * 25}ms` }} />
              ))}
            </div>
            <div className="legend mono">
              <span>
                <i className="g" />
                sealed
              </span>
              <span>
                <i className="r" />
                leaked · name in no dictionary, flagged at the gate, closed by Nano
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* PROOF */}
      <section id="proof" className="sec">
        <div className="proof">
          <div className="rv">
            <p className="eyebrow mono">proof, not promises</p>
            <h2>A receipt for every request.</h2>
            <p className="sub">What was protected, the exact text that left, its SHA-256, which model answered and where. Each receipt is chained to the last. Security teams match it against their own proxy logs.</p>
            <ul className="ticks">
              <li>Real data never leaves the device</li>
              <li>Realistic fakes keep answers smart</li>
              <li>Works offline, queues sealed messages</li>
              <li>English, French, Arabic, Darija formats</li>
            </ul>
          </div>
          <div className="receipt-mock mono rv" style={{ transitionDelay: '120ms' }}>
            <div className="dwin-h">
              <span className="tl lamp">
                <i />
                <i />
                <i className="on" />
              </span>
              <span>receipt #8f2a41c0</span>
              <span className="st">
                <b />
                verified
              </span>
            </div>
            <dl>
              <dt>time</dt>
              <dd>2026-11-28 14:02:11</dd>
              <dt>tier</dt>
              <dd>rules+nano</dd>
              <dt>sealed</dt>
              <dd>1 person, 1 national id, 1 phone, 1 company term</dd>
              <dt>gate</dt>
              <dd className="g">passed · 2/2 locks</dd>
              <dt>cloud</dt>
              <dd>gemini · in_cloud</dd>
              <dt>restored</dt>
              <dd>4 / 4</dd>
              <dt>sha256</dt>
              <dd className="hash">9c1e44d0b7f3a2e6c8d15f0e3b9a7c4d21e6f8a0b3c5d7e9f1a2b4c6d8e0a07b</dd>
              <dt>prev</dt>
              <dd className="hash dim">3b7d…e19c</dd>
            </dl>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="final">
        <div className="rv">
          <Mark size={46} />
          <h2>
            Companies say no to AI because of data leaks.
            <br />
            <span className="dimmed">Airlock lets them say yes.</span>
          </h2>
          <button className="sbtn white" onClick={onEnter}>
            Enter the airlock <span className="ar">↗</span>
          </button>
        </div>
      </section>

      <footer className="sfoot mono">
        <span>
          <Mark size={14} /> AIRLOCK
        </span>
        <span>on-device: gemini nano + rules · cloud: gemini · firebase ai logic · app check</span>
        <span>#BuildHybridAI 2026 · Apache-2.0</span>
      </footer>
    </div>
  );
}
