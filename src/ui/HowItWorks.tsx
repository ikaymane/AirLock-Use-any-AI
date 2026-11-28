import type { CloudPort } from '../core/pipeline';
import { Walkthrough } from './Walkthrough';

const SHIELDS = [
  ['Personal data', 'Names (Latin, Arabic, Darija), emails, phones, CIN, IBAN/RIB, cards, dates.'],
  ['Secrets', 'API keys, passwords, tokens, private keys, internal IPs, signed URLs.'],
  ['Company policy', 'Client names, project codenames, internal hostnames. Pushed by IT.'],
  ['Answer check', 'Altered placeholders, injected links, risky instructions.'],
  ['Audit', 'Integrity receipts for every request, verifiable chain.'],
];

export function HowItWorks({ cloud }: { cloud: CloudPort }) {
  return (
    <>
      <section className="card">
        <h2 className="display">Private where it matters.<br />Powerful where it counts.</h2>
        <p className="muted" style={{ maxWidth: 760 }}>
          Hybrid by design: everything that touches your real data runs <b className="white">on your device</b>; only the heavy thinking runs <b className="white">in the cloud</b>, on sealed text. If you go offline, steps 1–3 still run
          and the sealed message waits in a queue. If Gemini Nano is not available, the rules tier still protects you on device: detection <b>never</b> falls back to the cloud.
        </p>
      </section>
      <Walkthrough cloud={cloud} />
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
