// Measures the Gemini Nano tier on the public datasets of docs/EVAL.md. Dev only, never shipped: Nano exists
// only in Chrome, so this runs in the console of the dev server's page, with .eval-data/ downloaded:
//   const m = await import('/scripts/nano-eval.js');
//   await m.collect('heldout'); console.table((await m.score('heldout', 'new')).rows);
// Nano is asked once per document (cached in localStorage), then any version of the span code is scored
// on the same answers. 'old' = span placement before 724520a. On 'heldout', read only `rows`.
const MUST = new Set(`name first_name last_name person givenname1 givenname2 lastname1 lastname2 lastname3 user_name username
   email phone_number tel fax_number ssn socialnumber national_id passport_number passport idcard driverlicense
   driver_license_number tax_id certificate_license_number iban bban account_number bank_routing_number
   credit_card_number credit_debit_card cvv credit_card_security_code swift_bic swift_bic_code account_pin pin
   password pass api_key http_cookie medical_record_number health_plan_beneficiary_number customer_id employee_id
   unique_id unique_identifier device_identifier biometric_identifier vehicle_identifier license_plate mac_address
   ipv4 ipv6 ip street_address address street secaddress date_of_birth bod coordinate local_latlng geocoord`.split(/\s+/));
const NAMES = new Set('name first_name last_name person givenname1 givenname2 lastname1 lastname2 lastname3'.split(' '));
const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
export const PLAN = { wikineural: 100, nemotron: 20, gretel_en: 20, ai4privacy: 20, gretel_finance: 20 };
const CHUNK = 4000;
export async function docs(split, plan = PLAN) {
  const out = {};
  for (const [n, k] of Object.entries(plan)) {
    const recs = (await (await fetch(`/.eval-data/${n}.jsonl`)).text()).trim().split('\n').map(JSON.parse).filter((r) => r.text && (hash(r.id) % 2 === 0 ? 'tune' : 'heldout') === split);
    const step = Math.max(1, Math.floor(recs.length / k)); // evenly spread, fixed sample
    out[n] = recs.filter((_, i) => i % step === 0).slice(0, k);
  }
  return out;
}
const key = (n, r) => `nano2:${n}:${r.id}`;
export async function collect(split, plan) {
  const { askNano } = await import('/src/core/detect/nano.ts');
  const st = (window.__col = { split, done: false, n: 0, total: 0, fail: 0, ms: [], err: {} });
  const all = Object.entries(await docs(split, plan)).flatMap(([n, rs]) => rs.map((r) => [n, r]));
  st.total = all.length;
  for (const [n, r] of all) {
    if (window.__stop) break;
    if (localStorage.getItem(key(n, r))) { st.n++; continue; }
    const t = performance.now();
    let res = null;
    try {
      res = [];
      for (let o = 0; o < r.text.length; o += CHUNK) { const a = await askNano(r.text.slice(o, o + CHUNK)); res.push(a.entities); if (!a.complete) st.cut = (st.cut ?? 0) + 1; }
    } catch (e) { res = null; st.fail++; st.err[e.message.slice(0, 50)] = (st.err[e.message.slice(0, 50)] ?? 0) + 1; }
    const ms = Math.round(performance.now() - t);
    st.ms.push(ms);
    localStorage.setItem(key(n, r), JSON.stringify({ res, ms }));
    st.n++;
  }
  st.done = true;
}
// how spans were placed before this work
const TYPES = ['PERSON', 'ORG', 'ADDRESS', 'NATIONAL_ID', 'EMAIL', 'PHONE', 'IBAN', 'SECRET'];
function oldSpans(chunk, ents, { offset }) {
  const out = [];
  for (const e of ents) {
    const t = String(e?.text ?? '').trim();
    if (t.length < 2) continue;
    const type = TYPES.includes(e.type) ? e.type : 'ORG';
    const h = chunk.toLowerCase(), n = t.toLowerCase();
    for (let p = h.indexOf(n); p !== -1; p = h.indexOf(n, p + 1)) out.push({ start: offset + p, end: offset + p + t.length, type, value: chunk.substr(p, t.length), source: 'nano', confidence: 0.75 });
  }
  return out;
}
export async function score(split, which, plan) {
  const D = await import('/src/core/detect/index.ts'), { Vault, linkRanges } = await import('/src/core/vault.ts'), N = await import('/src/core/detect/nano.ts');
  const out = (text) => { let o = '', pos = 0; for (const [a, b] of linkRanges(text)) { if (a < pos) continue; o += text.slice(pos, a) + '<link>'; pos = b; } return o + text.slice(pos); };
  const place = which === 'old' ? oldSpans : N.nanoSpans;
  const opts = { policy: { name: 'eval', terms: [], patterns: [] } };
  const rows = {}, fps = [], lost = [], misses = [], rts = [];
  for (const [n, rs] of Object.entries(await docs(split, plan))) {
    const row = (rows[n] = { docs: 0, n: 0, rules: 0, nano: 0, names: 0, namesRules: 0, namesNano: 0, words: 0, fpRules: 0, fpNano: 0, rt: 0, fail: 0, ms: 0 });
    for (const r of rs) {
      const c = JSON.parse(localStorage.getItem(key(n, r)) ?? 'null');
      if (!c) continue;
      row.docs++; row.ms += c.ms; row.words += r.text.split(/\s+/).length;
      if (!c.res) row.fail++;
      const base = D.detectSync(r.text, opts);
      const nano = (c.res ?? []).flatMap((e, i) => place(r.text.slice(i * CHUNK, (i + 1) * CHUNK), e, { offset: i * CHUNK }));
      const full = c.res ? D.widenToWords(r.text, D.mergeSpans([...base, ...nano])) : base;
      const v = new Vault();
      const a = new Vault().seal(r.text, base).sealed, b = v.seal(r.text, full).sealed;
      const va = new Vault(); const ra = va.restore(va.seal(r.text, base).sealed).text;
      const back = v.restore(b).text;
      if (out(ra) !== out(r.text)) row.rtRules = (row.rtRules ?? 0) + 1;
      if (back !== r.text && out(back) === out(r.text)) row.link = (row.link ?? 0) + 1;
      else if (back !== r.text) { row.rt++; let i = 0; while (back[i] === r.text[i]) i++; rts.push([n, r.text.slice(Math.max(0, i - 40), i + 40), back.slice(Math.max(0, i - 40), i + 40)]); }
      for (const sp of r.spans) {
        const l = sp.label.toLowerCase();
        if (!MUST.has(l) || !sp.value.trim()) continue;
        const okA = !a.includes(sp.value), okB = !b.includes(sp.value);
        row.n++; row.rules += okA; row.nano += okB;
        if (NAMES.has(l)) { row.names++; row.namesRules += okA; row.namesNano += okB; }
        if (okA && !okB) lost.push([n, l]);
        if (!okB) misses.push([n, l, sp.value, r.text.slice(Math.max(0, sp.start - 25), sp.end + 25)]);
      }
      const isFp = (s) => s.type !== 'DATE' && s.type !== 'MONEY' && !(n === 'wikineural' && s.type !== 'PERSON') && !r.spans.some((l) => s.start < l.end && l.start < s.end);
      row.fpRules += base.filter(isFp).length;
      for (const s of full.filter(isFp)) { row.fpNano++; if (s.source === 'nano') fps.push([n, s.type, s.value, r.text.slice(Math.max(0, s.start - 30), s.end + 20)]); }
    }
  }
  return { rows, fps, lost, misses, rts };
}
