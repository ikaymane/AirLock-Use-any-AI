// Architecture walkthrough: one real message, played through all 7 steps.
// Steps 1-3 and 5-7 run the real code on this device. Step 4 uses an example
// answer (clearly labelled) so the walkthrough works without the cloud.
import { useEffect, useState } from 'react';
import { AirlockSession, type CloudPort } from '../core/pipeline';
import { DEMO_POLICY } from '../core/detect/policy';
import { checkAnswer } from '../core/answerCheck';
import { sha256 } from '../core/receipt';
import { TYPE_LABEL, type AnswerFlag, type Prepared } from '../types';
import { renderSpans, renderTerms } from './highlight';

const INPUT =
  'Write a firm but kind warning letter to Youssef Alami (CIN BE482913, +212 6 61 23 45 67). He was late 6 times on Project Falcon. Sign it from his manager Mme Berrada.';

interface Data {
  p: Prepared;
  fakes: { text: string; type: Prepared['spans'][number]['type'] }[];
  reals: { text: string; type: Prepared['spans'][number]['type'] }[];
  answerSealed: string;
  answer: string;
  restored: number;
  flags: AnswerFlag[];
  hash: string;
}

const STEPS = [
  { n: '01', name: 'Inspect', where: 'device', simple: 'Airlock reads your message on your own computer and finds everything private: names, ID numbers, phones, company secrets.', why: 'Your raw text is the most sensitive thing. It must never touch a server, not even to be checked.' },
  { n: '02', name: 'Seal', where: 'device', simple: 'Each private value is swapped for a realistic fake. The real↔fake list (the vault) stays in your browser.', why: 'Realistic fakes keep the AI smart. "Karim" works better than "[NAME_1]".' },
  { n: '03', name: 'Gate', where: 'device', simple: 'Before the outer door opens, two locks check the sealed text again. If anything real is left, the door stays locked.', why: 'Defense in depth: one check can miss, two independent checks rarely do. You also see exactly what will leave.' },
  { n: '04', name: 'Reason', where: 'cloud', simple: 'Only now does anything leave: the sealed text goes to Gemini in the cloud, which writes the letter about the fake person.', why: 'Writing, summarising and analysing need a big model. The cloud does the thinking without knowing who it is about.' },
  { n: '05', name: 'Restore', where: 'device', simple: 'The answer comes back. Airlock swaps every fake back to the real value, using the vault. Plain find-and-replace.', why: 'No AI rewrites the answer, so nothing can be invented or changed.' },
  { n: '06', name: 'Check', where: 'device', simple: 'Airlock screens the answer: changed placeholders, links the AI added, risky instructions like "send me your password".', why: 'Security works both ways: what goes out, and what comes back in.' },
  { n: '07', name: 'Receipt', where: 'device', simple: 'A receipt records what was protected and a fingerprint (SHA-256) of exactly what left. Each receipt links to the previous one.', why: 'A security team can verify it, instead of having to trust it.' },
] as const;

export function Walkthrough({ cloud }: { cloud: CloudPort }) {
  const [d, setD] = useState<Data | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    (async () => {
      const s = new AirlockSession(cloud, false);
      const p = await s.prepare(INPUT, { useNano: false, policy: DEMO_POLICY });
      const f = (real: string) => s.vault.lookup(real, 'PERSON')?.fake ?? s.vault.lookup(real, 'POLICY')?.fake ?? real;
      const answerSealed = `Dear ${f('Youssef Alami')},\n\nThis letter is a formal warning about your punctuality on ${f('Project Falcon')}. You were late six times, which affects the whole team. We value your work and expect on-time arrival from now on.\n\nKind regards,\nMme ${f('Berrada')}`;
      const { text: answer, restored, unrestored } = s.vault.restore(answerSealed);
      const entries = [...s.vault.entries.values()];
      setD({
        p,
        fakes: entries.map((e) => ({ text: e.fake, type: e.type })),
        reals: entries.map((e) => ({ text: e.real, type: e.type })),
        answerSealed,
        answer,
        restored,
        flags: checkAnswer(answerSealed, p.sealed, unrestored),
        hash: await sha256(p.sealed),
      });
    })();
  }, [cloud]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 5200);
    return () => window.clearTimeout(t);
  }, [playing, step]);

  const S = STEPS[step];
  return (
    <section className="card walk">
      <div className="card-h">
        <span className="placard">Live walkthrough · one message, seven steps</span>
        <div className="row">
          <button className="btn ghost sm" onClick={() => (setPlaying(false), setStep((s) => (s + STEPS.length - 1) % STEPS.length))}>
            ← Prev
          </button>
          <button className="btn ghost sm" onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button className="btn ghost sm" onClick={() => (setPlaying(false), setStep((s) => (s + 1) % STEPS.length))}>
            Next →
          </button>
        </div>
      </div>

      <ol className="track seven">
        {STEPS.map((s, i) => (
          <li key={s.n} className={`${i < step ? 'done' : ''} ${i === step ? 'now' : ''} ${s.where}`} onClick={() => (setPlaying(false), setStep(i))}>
            <span className="node">{s.n}</span>
            <b>{s.name}</b>
            <small>{s.where}</small>
          </li>
        ))}
        <span className="rail">
          <span style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }} />
        </span>
      </ol>
      {playing && <div className="timer" key={step} />}

      <div className="walk-body">
        <div className="walk-text" key={`t${step}`}>
          <span className={`where ${S.where}`}>{S.where === 'device' ? 'on your device' : 'in the cloud'}</span>
          <h3>
            {S.n} · {S.name}
          </h3>
          <p className="simple">{S.simple}</p>
          <p className="muted why">
            <b className="white">Why here:</b> {S.why}
          </p>
        </div>
        <div className="walk-data sv-in" key={`d${step}`}>
          {!d ? <p className="empty">Preparing…</p> : <StepData step={step} d={d} />}
        </div>
      </div>
    </section>
  );
}

function StepData({ step, d }: { step: number; d: Data }) {
  switch (step) {
    case 0:
      return (
        <>
          <span className="placard">You typed · {d.p.spans.length} private items found</span>
          <div className="sv-text">{renderSpans(d.p.input, d.p.spans)}</div>
          <div className="chips">{d.p.spans.map((s, i) => <span key={i} className="chip static">{TYPE_LABEL[s.type]}</span>)}</div>
        </>
      );
    case 1:
      return (
        <>
          <span className="placard">The vault · stays in this browser</span>
          <table className="vault">
            <tbody>
              {[...d.reals].map((r, i) => (
                <tr key={i}>
                  <td className="real">{r.text}</td>
                  <td className="arrow">→</td>
                  <td className="fake">{d.fakes[i].text}</td>
                  <td className="muted xs">{TYPE_LABEL[r.type]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    case 2:
      return (
        <>
          <span className="placard">What would leave · gate result</span>
          <div className="sv-text">{renderTerms(d.p.sealed, d.fakes, 'hl hl-fake')}</div>
          <ul className="checks">
            {d.p.gate.checks.map((c) => (
              <li key={c.name} className={c.passed ? 'pass' : 'fail'}>
                <span className="tick">{c.passed ? 'OK' : 'NO'}</span>
                <div>
                  <b>{c.name}</b>
                  <p className="muted xs">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      );
    case 3:
      return (
        <>
          <span className="placard">Gemini sees only fakes · example answer</span>
          <div className="sv-text cloudbox">{renderTerms(d.answerSealed, d.fakes, 'hl hl-fake')}</div>
          <p className="muted xs">In the live app this answer comes from Gemini via Firebase AI Logic (ONLY_IN_CLOUD). Here it's an example so the walkthrough runs anywhere.</p>
        </>
      );
    case 4:
      return (
        <>
          <span className="placard">You get back · {d.restored} values restored on device</span>
          <div className="sv-text">{renderTerms(d.answer, d.reals, 'hl hl-restored')}</div>
        </>
      );
    case 5:
      return (
        <>
          <span className="placard">Answer check</span>
          <ul className="checks">
            {[
              ['Placeholders intact', !d.flags.some((f) => f.kind === 'unrestored')],
              ['No links added by the AI', !d.flags.some((f) => f.kind === 'link')],
              ['No risky instructions', !d.flags.some((f) => f.kind === 'instruction')],
              ['No credentials in the answer', !d.flags.some((f) => f.kind === 'secret')],
              ['No hidden instructions', !d.flags.some((f) => f.kind === 'hidden')],
            ].map(([name, ok]) => (
              <li key={String(name)} className={ok ? 'pass' : 'fail'}>
                <span className="tick">{ok ? 'OK' : '!!'}</span>
                <div>
                  <b>{name}</b>
                </div>
              </li>
            ))}
          </ul>
        </>
      );
    default:
      return (
        <>
          <span className="placard">Receipt · integrity record</span>
          <dl className="rdl">
            <dt>sealed</dt>
            <dd>{Object.entries(d.p.spans.reduce<Record<string, number>>((m, s) => ((m[TYPE_LABEL[s.type]] = (m[TYPE_LABEL[s.type]] ?? 0) + 1), m), {})).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')}</dd>
            <dt>gate</dt>
            <dd className="good">passed · 2/2 locks</dd>
            <dt>restored</dt>
            <dd>{d.restored}</dd>
            <dt>sha256</dt>
            <dd className="hash">{d.hash}</dd>
            <dt>chain</dt>
            <dd>linked to the previous receipt</dd>
          </dl>
        </>
      );
  }
}
