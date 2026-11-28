const STEPS = [
  { n: 1, name: 'Inspect', where: 'device', what: 'Gemini Nano + rules + your company policy find names, IDs, bank details, secrets and confidential terms.', why: 'The raw text is the most sensitive thing. It must never touch a server, not even to be scanned.' },
  { n: 2, name: 'Seal', where: 'device', what: 'Each sensitive value is swapped for a realistic fake (Youssef → Karim, a card → a test card). Same person, same fake, every time.', why: 'Realistic fakes keep the AI smart. "[NAME_1]" makes answers worse; "Karim" does not.' },
  { n: 3, name: 'Gate', where: 'device', what: 'Double lock on the sealed text: no real value may remain, and a full rules re-scan must be clean. Nano gives a second opinion. You review exactly what leaves.', why: 'Defense in depth. If anything slips, the send is blocked, not "probably fine".' },
  { n: 4, name: 'Reason', where: 'cloud', what: 'Only the sealed text goes to Gemini in the cloud through Firebase AI Logic (App Check protected).', why: 'Big reasoning needs a big model. The cloud does the thinking without ever seeing who it is about.' },
  { n: 5, name: 'Restore', where: 'device', what: 'Fakes in the answer are swapped back to the real values with a deterministic map. No AI rewrites the answer.', why: 'Exact, explainable, and it cannot invent anything.' },
  { n: 6, name: 'Check answer', where: 'device', what: 'Flags placeholders the AI altered, links it added, and risky instructions (e.g. "send me your password").', why: 'Security works both ways: what goes out and what comes back in.' },
  { n: 7, name: 'Receipt', where: 'device', what: 'A receipt per request: what was protected, the exact outbound text, its SHA-256, chained to the previous receipt.', why: 'Compliance teams (GDPR, Moroccan law 09-08 / CNDP) can audit, not just trust.' },
];

const SHIELDS = [
  ['Personal data', 'Names (Latin, Arabic, Darija), emails, phones, CIN, IBAN/RIB, cards, dates.'],
  ['Secrets', 'API keys, passwords, tokens, private keys, internal IPs, signed URLs.'],
  ['Company policy', 'Client names, project codenames, internal hostnames. Pushed by IT.'],
  ['Answer check', 'Altered placeholders, injected links, risky instructions.'],
  ['Audit', 'Integrity receipts for every request, verifiable chain.'],
];

export function HowItWorks() {
  return (
    <>
      <section className="card">
        <h2 className="display">Private where it matters.<br />Powerful where it counts.</h2>
        <p className="muted" style={{ maxWidth: 760 }}>
          Hybrid by design: everything that touches your real data runs <b className="white">on your device</b>; only the heavy thinking runs <b className="white">in the cloud</b>, on sealed text. If you go offline, steps 1–3 still run
          and the sealed message waits in a queue. If Gemini Nano is not available, the rules tier still protects you on device: detection <b>never</b> falls back to the cloud.
        </p>
        <div className="flow">
          {STEPS.map((s) => (
            <div key={s.n} className={`step ${s.where}`}>
              <div className="step-h">
                <span className="mono muted">0{s.n}</span>
                <span className={`where ${s.where}`}>{s.where}</span>
              </div>
              <b className="step-name">{s.name}</b>
              <p className="small">{s.what}</p>
              <p className="small muted">
                <i>Why here:</i> {s.why}
              </p>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>Five shields, one layer</h2>
        <div className="shields">
          {SHIELDS.map(([t, d]) => (
            <div key={t} className="shield">
              <b>{t}</b>
              <p className="small muted">{d}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>Honest limits</h2>
        <ul className="small">
          <li>The gate can only stop what some detector sees. That's why you review "What Google sees" before sending, can seal any selection in one click, and why we publish our "Try to break it" score.</li>
          <li>If the AI rewrites a placeholder (for example, translates a name), Airlock cannot swap it back, and it tells you.</li>
          <li>The receipt chain is an integrity record kept on your device. For proof against your own network logs, compare the SHA-256 with your proxy.</li>
        </ul>
      </section>
    </>
  );
}
