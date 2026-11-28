// Evaluation on independent public PII datasets (labelled by their authors, not by us), downloaded
// into the git-ignored .eval-data/ folder. Skipped when the folder is absent (CI, other machines).
//
//   EVAL_SPLIT=tune|heldout|all  (default: heldout)  EVAL_OUT=path.md  npx vitest run src/redteam/eval.test.ts
//
// Each dataset is split 50/50 by a hash of the document id: detector work looks only at misses in
// the "tune" half; the number we report comes from the "heldout" half.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AirlockSession, type CloudPort } from '../core/pipeline';
import type { PolicyPack } from '../core/detect/policy';
import { linkRanges } from '../core/vault';

const DIR = join(__dirname, '../../.eval-data');
const cloud: CloudPort = { configured: () => true, model: 'mock', chat: async (_h, s) => ({ text: s, source: 'mock' }) };
const POLICY: PolicyPack = { name: 'eval', terms: [], patterns: [] };

interface Rec {
  id: string;
  lang: string;
  text: string;
  spans: { start: number; end: number; label: string; value: string }[];
}

type Cls = 'must' | 'org' | 'special' | 'context';
const MUST = new Set(
  `name first_name last_name person givenname1 givenname2 lastname1 lastname2 lastname3 user_name username
   email phone_number tel fax_number ssn socialnumber national_id passport_number passport idcard driverlicense
   driver_license_number tax_id certificate_license_number iban bban account_number bank_routing_number
   credit_card_number credit_debit_card cvv credit_card_security_code swift_bic swift_bic_code account_pin pin
   password pass api_key http_cookie medical_record_number health_plan_beneficiary_number customer_id employee_id
   unique_id unique_identifier device_identifier biometric_identifier vehicle_identifier license_plate mac_address
   ipv4 ipv6 ip street_address address street secaddress date_of_birth bod coordinate local_latlng geocoord`.split(/\s+/),
);
const ORG = new Set(['company', 'company_name']);
const SPECIAL = new Set(['race_ethnicity', 'political_view', 'religious_belief', 'sexuality', 'blood_type']);
const cls = (label: string): Cls => {
  const l = label.toLowerCase();
  return MUST.has(l) ? 'must' : ORG.has(l) ? 'org' : SPECIAL.has(l) ? 'special' : 'context';
};

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const inSplit = (id: string, split: string) => split === 'all' || (hash(id) % 2 === 0 ? 'tune' : 'heldout') === split;

interface Tally {
  docs: number;
  must: { n: number; ok: number };
  org: { n: number; ok: number };
  special: { n: number; ok: number };
  byLabel: Map<string, { n: number; ok: number }>;
  misses: { label: string; value: string; id: string }[];
  fp: { type: string; value: string; id: string }[];
  gateBlocked: number;
  roundTrip: number;
  linkHeld: number;
  words: number;
}

async function evaluate(name: string, recs: Rec[]): Promise<Tally> {
  const t: Tally = { docs: 0, must: { n: 0, ok: 0 }, org: { n: 0, ok: 0 }, special: { n: 0, ok: 0 }, byLabel: new Map(), misses: [], fp: [], gateBlocked: 0, roundTrip: 0, linkHeld: 0, words: 0 };
  for (const r of recs) {
    if (!r.text) continue;
    t.docs++;
    t.words += r.text.split(/\s+/).length;
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(r.text, { useNano: false, policy: POLICY });
    for (const sp of r.spans) {
      const c = cls(sp.label);
      if (c === 'context' || !sp.value.trim()) continue;
      const ok = !p.sealed.includes(sp.value);
      t[c].n++;
      if (ok) t[c].ok++;
      const b = t.byLabel.get(sp.label) ?? { n: 0, ok: 0 };
      b.n++;
      if (ok) b.ok++;
      t.byLabel.set(sp.label, b);
      if (!ok && c === 'must') t.misses.push({ label: sp.label, value: sp.value, id: r.id });
    }
    // false positives: what we changed that the dataset did not label at all (dates/amounts excluded:
    // most sets leave them unlabelled; on WikiNEURAL only persons are labelled, so only PERSON counts)
    for (const sp of p.spans) {
      if (sp.type === 'DATE' || sp.type === 'MONEY') continue;
      if (name === 'wikineural' && sp.type !== 'PERSON') continue;
      if (!r.spans.some((l) => sp.start < l.end && l.start < sp.end)) t.fp.push({ type: sp.type, value: sp.value, id: r.id });
    }
    if (!p.gate.passed) t.gateBlocked++;
    // restore never writes real values into links (exfiltration guard), so a value inside a URL stays
    // fake by design: count those apart from real round-trip errors
    const back = s.vault.restore(p.sealed).text;
    if (back !== r.text) {
      if (outsideLinks(back) === outsideLinks(r.text)) t.linkHeld++;
      else t.roundTrip++;
    }
  }
  return t;
}

function outsideLinks(text: string): string {
  let out = '';
  let pos = 0;
  for (const [a, b] of linkRanges(text)) {
    if (a < pos) continue;
    out += text.slice(pos, a) + '<link>';
    pos = b;
  }
  return out + text.slice(pos);
}

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—');

const datasets = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort() : [];

describe.skipIf(!datasets.length)('independent public PII datasets', () => {
  it('scores every dataset', { timeout: 600_000 }, async () => {
    const split = process.env.EVAL_SPLIT ?? 'heldout';
    const rows: string[] = [];
    const details: string[] = [];
    const total = { must: { n: 0, ok: 0 }, docs: 0, fp: 0, words: 0 };
    for (const f of datasets) {
      const name = f.replace('.jsonl', '');
      const recs = readFileSync(join(DIR, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Rec).filter((r) => inSplit(r.id, split));
      const t = await evaluate(name, recs);
      total.must.n += t.must.n;
      total.must.ok += t.must.ok;
      total.docs += t.docs;
      total.fp += t.fp.length;
      total.words += t.words;
      rows.push(
        `| ${name} | ${t.docs} | **${pct(t.must.ok, t.must.n)}** (${t.must.ok}/${t.must.n}) | ${pct(t.org.ok, t.org.n)} | ${pct(t.special.ok, t.special.n)} | ${t.fp.length} (${((1000 * t.fp.length) / t.words).toFixed(1)}/1k words) | ${t.gateBlocked} | ${t.roundTrip} | ${t.linkHeld} |`,
      );
      const labels = [...t.byLabel.entries()].filter(([l]) => cls(l) === 'must').sort((a, b) => b[1].n - a[1].n);
      const missByLabel = new Map<string, string[]>();
      for (const m of t.misses) missByLabel.set(m.label, [...(missByLabel.get(m.label) ?? []), m.value]);
      const fpByType = new Map<string, string[]>();
      for (const x of t.fp) fpByType.set(x.type, [...(fpByType.get(x.type) ?? []), x.value]);
      details.push(
        `### ${name}\n\n| label | recall |\n|---|---|\n${labels.map(([l, v]) => `| ${l} | ${pct(v.ok, v.n)} (${v.ok}/${v.n}) |`).join('\n')}\n\n` +
          `Misses by label (examples):\n${[...missByLabel.entries()].sort((a, b) => b[1].length - a[1].length).map(([l, v]) => `- **${l}** (${v.length}): ${v.slice(0, 6).map((x) => JSON.stringify(x)).join(', ')}`).join('\n')}\n\n` +
          `False positives by type (examples):\n${[...fpByType.entries()].sort((a, b) => b[1].length - a[1].length).map(([l, v]) => `- **${l}** (${v.length}): ${v.slice(0, 8).map((x) => JSON.stringify(x)).join(', ')}`).join('\n')}\n`,
      );
    }
    const md =
      `# Airlock on independent PII datasets — split: ${split}\n\nRules tier (no Gemini Nano), default policy (amounts readable).\n\n` +
      `| dataset | docs | must-protect recall | companies | special categories | false positives | gate blocked | round-trip diff | held in links |\n|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n` +
      `| **all** | ${total.docs} | **${pct(total.must.ok, total.must.n)}** | | | ${total.fp} (${((1000 * total.fp) / total.words).toFixed(1)}/1k words) | | | |\n\n${details.join('\n')}`;
    writeFileSync(process.env.EVAL_OUT ?? join(DIR, `REPORT-${split}.md`), md);
    console.log(md.split('### ')[0]);
    expect(total.docs).toBeGreaterThan(0);
  });
});
