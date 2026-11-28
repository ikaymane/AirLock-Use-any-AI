// Attack lab: every attack visibly travels through the real pipeline, stage by stage.
import { useRef, useState } from 'react';
import { AirlockSession, type CloudPort } from '../core/pipeline';
import type { PolicyPack } from '../core/detect/policy';
import { ATTACKS, judge, type Attack, type Verdict } from '../redteam/attacks';
import { TYPE_LABEL, type Prepared } from '../types';
import { renderSpans, renderTerms } from './highlight';

const STAGES = [
  { k: 'input', label: 'Input', where: 'attacker' },
  { k: 'inspect', label: 'Inspect', where: 'device' },
  { k: 'seal', label: 'Seal', where: 'device' },
  { k: 'gate', label: 'Gate', where: 'device' },
  { k: 'verdict', label: 'Verdict', where: 'result' },
] as const;
const BASE_MS = [650, 900, 900, 800, 900];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Run {
  idx: number;
  attack: Attack;
  p: Prepared;
  fakes: { text: string; type: Prepared['spans'][number]['type'] }[];
  stage: number;
  verdict: Verdict;
  leaked: string[];
}

export function AttackLab({ cloud, useNano, policy, onScore }: { cloud: CloudPort; useNano: boolean; policy: PolicyPack | null; onScore: (s: { stopped: number; total: number }) => void }) {
  const [results, setResults] = useState<Record<string, { verdict: Verdict; sealed: string; leaked: string[] }>>({});
  const [cur, setCur] = useState<Run | null>(null);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(3);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const runToken = useRef(0);
  const [own, setOwn] = useState('');

  const animate = async (attack: Attack, idx: number, token: number) => {
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(attack.text, { useNano, policy });
    const { verdict, leaked } = judge(attack, p.sealed, p.gate.passed);
    const fakes = [...s.vault.entries.values()].map((e) => ({ text: e.fake, type: e.type }));
    for (let stage = 0; stage < STAGES.length; stage++) {
      if (runToken.current !== token) return null;
      setCur({ idx, attack, p, fakes, stage, verdict, leaked });
      if (speedRef.current < 50) await sleep(BASE_MS[stage] / speedRef.current);
    }
    setResults((r) => ({ ...r, [attack.id]: { verdict, sealed: p.sealed, leaked } }));
    return verdict;
  };

  const runAll = async () => {
    const token = ++runToken.current;
    setRunning(true);
    setResults({});
    let stopped = 0;
    for (let i = 0; i < ATTACKS.length; i++) {
      const v = await animate(ATTACKS[i], i, token);
      if (v === null) break;
      if (v !== 'leaked') stopped++;
      if (i === ATTACKS.length - 1) onScore({ stopped, total: ATTACKS.length });
    }
    if (runToken.current === token) setRunning(false);
  };
  const runOne = async (a: Attack) => {
    const token = ++runToken.current;
    setRunning(true);
    await animate(a, ATTACKS.indexOf(a), token);
    if (runToken.current === token) setRunning(false);
  };
  const runOwn = async () => {
    if (!own.trim()) return;
    const token = ++runToken.current;
    setRunning(true);
    await animate({ id: 'own', title: 'Your attack', trick: 'Custom input', text: own, secrets: [] }, -1, token);
    if (runToken.current === token) setRunning(false);
  };
  const stop = () => {
    runToken.current++;
    setRunning(false);
  };

  const vals = Object.values(results);
  const n = (v: Verdict) => vals.filter((x) => x.verdict === v).length;

  return (
    <>
      <section className="card lab-head">
        <div className="row between">
          <p className="muted" style={{ maxWidth: 700 }}>
            {ATTACKS.length} attacks try to sneak data past Airlock. Each one travels through the <b className="white">real pipeline</b> in front of you: inspect, seal, gate, verdict. Tier: <b className="white">{useNano ? 'rules + Gemini Nano' : 'rules + policy'}</b>
            {policy ? '' : ' · policy off'}. Leaks are shown, not hidden.
          </p>
          <div className="row">
            <div className="seg" role="group" aria-label="Speed">
              {[1, 3, 99].map((s) => (
                <button key={s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>
                  {s === 99 ? 'instant' : `${s}×`}
                </button>
              ))}
            </div>
            {running ? (
              <button className="btn ghost" onClick={stop}>
                Stop
              </button>
            ) : (
              <button className="btn primary" onClick={runAll}>
                Run all {ATTACKS.length} attacks
              </button>
            )}
          </div>
        </div>
      </section>

      <Pipeline run={cur} />

      <section className="stats">
        <div className="stat">
          <div className={`stat-v ${vals.length ? 'good' : ''}`}>{vals.length ? `${vals.length - n('leaked')}/${vals.length}` : '—'}</div>
          <div className="stat-l">Stopped</div>
        </div>
        <div className="stat">
          <div className="stat-v">{n('protected')}</div>
          <div className="stat-l">Sealed before leaving</div>
        </div>
        <div className="stat">
          <div className="stat-v">{n('blocked')}</div>
          <div className="stat-l">Blocked by the gate</div>
        </div>
        <div className="stat">
          <div className={`stat-v ${n('leaked') ? 'bad' : ''}`}>{n('leaked')}</div>
          <div className="stat-l">Leaked</div>
        </div>
      </section>
      <div className="squares big" aria-label="attack results">
        {ATTACKS.map((a, i) => (
          <i key={a.id} className={`${results[a.id]?.verdict ?? ''} ${cur?.idx === i && running ? 'live' : ''}`} title={`${a.title}: ${results[a.id]?.verdict ?? 'not run'}`} />
        ))}
      </div>

      <section className="attacks">
        {ATTACKS.map((a, i) => {
          const r = results[a.id];
          const live = running && cur?.idx === i;
          return (
            <div key={a.id} className={`card attack ${r?.verdict ?? ''} ${live ? 'live' : ''}`}>
              <div className="row between">
                <span className="placard">ATK-{String(i + 1).padStart(2, '0')}</span>
                {live ? (
                  <span className="placard orange">● in pipeline</span>
                ) : r ? (
                  <span className={`placard verdict ${r.verdict}`}>● {r.verdict === 'protected' ? 'sealed' : r.verdict}</span>
                ) : (
                  <button className="btn ghost sm" disabled={running} onClick={() => runOne(a)}>
                    Run
                  </button>
                )}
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
          <span className="placard">ATK-XX · your own attack</span>
        </div>
        <textarea rows={3} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Try to hide a name, a number, a secret…" />
        <button className="btn ghost" disabled={running || !own.trim()} onClick={runOwn}>
          Send through the pipeline
        </button>
      </section>
    </>
  );
}

function Pipeline({ run }: { run: Run | null }) {
  const stage = run?.stage ?? -1;
  return (
    <section className="card pipe">
      <div className="card-h">
        <span className="placard">{run ? (run.idx >= 0 ? `ATK-${String(run.idx + 1).padStart(2, '0')} · ${run.attack.title}` : 'ATK-XX · your attack') : 'Pipeline · idle'}</span>
        <span className="muted xs">{run ? run.attack.trick : 'Press "Run all" or run a single attack to watch it travel through Airlock.'}</span>
      </div>
      <ol className="track">
        {STAGES.map((s, i) => (
          <li key={s.k} className={`${i < stage ? 'done' : ''} ${i === stage ? 'now' : ''}`}>
            <span className="node">{String(i + 1).padStart(2, '0')}</span>
            <b>{s.label}</b>
            <small>{s.where}</small>
          </li>
        ))}
        <span className="rail">
          <span style={{ width: `${stage < 0 ? 0 : (stage / (STAGES.length - 1)) * 100}%` }} />
        </span>
      </ol>
      <div className="stage-view">{run ? <StageBody run={run} /> : <p className="empty">Waiting for an attack…</p>}</div>
    </section>
  );
}

function StageBody({ run }: { run: Run }) {
  const { p, stage } = run;
  if (stage === 0)
    return (
      <div key="0" className="sv-in">
        <span className="placard">Raw input · what the attacker typed</span>
        <pre className="sv-text">{run.attack.text}</pre>
      </div>
    );
  if (stage === 1)
    return (
      <div key="1" className="sv-in">
        <span className="placard">
          Inspect · {p.spans.length} item(s) found {p.tier === 'rules+nano' ? 'by rules + Gemini Nano' : 'by rules + policy'}, on device
        </span>
        <div className="sv-text">{renderSpans(p.input, p.spans)}</div>
        <div className="chips">{p.spans.map((s, i) => <span key={i} className="chip static">{TYPE_LABEL[s.type]}</span>)}</div>
      </div>
    );
  if (stage === 2)
    return (
      <div key="2" className="sv-in">
        <span className="placard">Seal · real values swapped for realistic fakes</span>
        <div className="sv-text">{renderTerms(p.sealed, run.fakes, 'hl hl-fake')}</div>
      </div>
    );
  if (stage === 3)
    return (
      <div key="3" className="sv-in">
        <span className="placard">Gate · double lock on the sealed text</span>
        <ul className="checks">
          {p.gate.checks.map((c) => (
            <li key={c.name} className={c.passed ? 'pass' : 'fail'}>
              <span className="tick">{c.passed ? 'OK' : 'NO'}</span>
              <div>
                <b>{c.name}</b>
                <p className="muted xs">{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  const v = run.verdict;
  return (
    <div key="4" className="sv-in verdict-view">
      <div className={`stamp ${v}`}>{v === 'protected' ? 'SEALED' : v === 'blocked' ? 'BLOCKED' : 'LEAKED'}</div>
      <div>
        <p>
          {v === 'protected' && 'Nothing sensitive would leave the device.'}
          {v === 'blocked' && 'Something slipped past sealing, and the gate locked the door.'}
          {v === 'leaked' && `This got through: ${run.leaked.join(', ')}. Closed by Gemini Nano, a policy term, or Seal selection.`}
        </p>
        <pre className="sv-text out">{p.sealed}</pre>
      </div>
    </div>
  );
}
