// Options: which sites are protected, the company terms to protect, and "Forget everything".
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import { POLICY_KEY, loadPolicy } from '../../../src/ui/policyStore';
import { ADAPTERS } from '../sites';
import { getSwitches, isOn, setSwitch, type SiteSwitches } from '../settings';
import { wipeStorage } from '../panel/sessions';
import '../panel/panel.css';
import './options.css';

function Options() {
  const [sw, setSw] = useState<SiteSwitches>({});
  const [terms, setTerms] = useState(() => (loadPolicy()?.terms ?? []).join('\n'));
  const [saved, setSaved] = useState('');
  const [confirm, setConfirm] = useState(false);

  useEffect(() => void getSwitches().then(setSw), []);
  const flash = (t: string) => (setSaved(t), setTimeout(() => setSaved(''), 3000));

  const saveTerms = () => {
    const list = [...new Set(terms.split('\n').map((t) => t.trim()).filter((t) => t.length >= 2))].slice(0, 500);
    const prev = loadPolicy();
    localStorage.setItem(POLICY_KEY, JSON.stringify({ ...(prev ?? { patterns: [] }), name: prev?.name ?? 'My terms', terms: list, patterns: prev?.patterns ?? [] }));
    flash('Terms saved. Reload the chat tab to use them.');
  };

  const forget = async () => {
    await wipeStorage(localStorage);
    new BroadcastChannel('airlock-ext-forget').postMessage('forget');
    setConfirm(false);
    flash('Everything was forgotten on this device: every vault, its key and its history.');
  };

  return (
    <main className="op">
      <h1>Airlock settings</h1>
      <p className="dim">Preview: protection for ChatGPT, Claude and Gemini, next to the Airlock web app. Everything here stays on this device.</p>

      <section>
        <h2>Protected sites</h2>
        {ADAPTERS.map((a) => (
          <label key={a.id} className="op-row">
            <input
              type="checkbox"
              checked={isOn(sw, a.id)}
              onChange={async (e) => {
                await setSwitch(a.id, e.target.checked);
                setSw(await getSwitches());
              }}
            />
            {a.label}
          </label>
        ))}
        <p className="dim">When a site is off, Airlock does nothing on it and your text goes to the site as you type it.</p>
      </section>

      <section>
        <h2>Company terms</h2>
        <label htmlFor="terms" className="dim">
          One per line: project names, clients, code names. They are protected like names.
        </label>
        <textarea id="terms" rows={6} value={terms} onChange={(e) => setTerms(e.target.value)} />
        <button type="button" className="ap-btn" onClick={saveTerms}>
          Save terms
        </button>
      </section>

      <section>
        <h2>Forget everything</h2>
        <p className="dim">Deletes every conversation's vault (real ↔ fake), its history and the encryption key, on this device.</p>
        {confirm ? (
          <div className="ap-row">
            <button type="button" className="ap-btn" onClick={() => void forget()}>
              Yes, forget everything
            </button>
            <button type="button" className="ap-btn ghost" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" className="ap-btn ghost" onClick={() => setConfirm(true)}>
            Forget everything
          </button>
        )}
      </section>
      <p role="status" className="op-saved">
        {saved}
      </p>
    </main>
  );
}

const theme = matchMedia('(prefers-color-scheme: light)');
document.documentElement.dataset.theme = theme.matches ? 'light' : 'dark';
createRoot(document.getElementById('root')!).render(<Options />);
