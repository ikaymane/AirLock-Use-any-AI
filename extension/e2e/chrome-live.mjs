// Live test in the real Google Chrome, remote-controlled over CDP, on the real sites, in several UI
// languages and message languages. Chrome is started as a person would start it (its own profile in
// extension/e2e/.chrome-profile, kept between runs, no automation switches) with the built extension
// and a debugging port; this script only attaches. It NEVER logs in: on a site that needs an account
// (claude.ai) the person logs in by hand in that window, once.
//
// For each run it types a synthetic test message in OUR panel, presses Enter there, then checks:
//  - the request that carried the message: found (it holds the sealed text) and holds no planted value;
//  - no request body at all holds a planted value;
//  - the site's page shows no planted value;
//  - the panel shows the answer restored (no fake left in it, unless the AI altered it and the panel
//    flagged it).
// Request bodies are read in every form the sites use (Nov 2026): JSON, form-encoded, base64
// protobuf (Gemini's channel), binary and compressed Connect-RPC (claude.ai), WebSocket frames.
// Usage: npm run live:ext -- [sites] [langs]
//   sites: chatgpt,gemini,claude (default: all)   langs: en,fr,ar,ja,... (default: en,fr,ar,ja; any
//   key of test/fixtures/messages.json, e.g. es,de,he,zh,ko,ru,hi,th,emoji,multiline)
//   LIVE_DEBUG=<file> also lists the site's requests and writes the decoded bodies to <file>.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '..', 'dist');
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
if (!CHROME) throw new Error('Google Chrome not found (set CHROME_PATH)');
const sites = (process.argv[2] ?? 'chatgpt,gemini,claude').split(',');
const langs = (process.argv[3] ?? 'en,fr,ar,ja').split(',');
const URLS = { chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new', gemini: 'https://gemini.google.com/app' };
const { messages, planted } = JSON.parse(readFileSync(join(here, '..', 'test', 'fixtures', 'messages.json'), 'utf8'));
const profile = join(here, '.chrome-profile');
mkdirSync(profile, { recursive: true });
mkdirSync(join(here, 'shots'), { recursive: true });

const digits = (s) => s.replace(/\D/g, '');
const leaksIn = (text, values) => values.filter((v) => text.toLowerCase().includes(v.toLowerCase()) || (digits(v).length >= 8 && digits(text).includes(digits(v))));
const decode = (b) => {
  let out = b;
  try {
    out += '\n' + decodeURIComponent(b.replace(/\+/g, ' '));
  } catch {}
  try {
    out += '\n' + JSON.parse(`"${b.replace(/"/g, '\\"')}"`);
  } catch {}
  // Gemini's channel sends the prompt as base64 protobuf (req0___data__=...): decode every
  // base64 run, so a real value cannot hide from the check inside it
  for (const run of out.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) ?? []) {
    const text = Buffer.from(run.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    if (/[\p{L}\p{N}]{3}/u.test(text)) out += '\n' + text.replace(/[\u0000-\u0008\u000e-\u001f�]/g, ' ');
  }
  return out;
};

// Raw request bytes to text: plain, gzip / deflate / brotli, and Connect-RPC envelopes
// (1 flag byte + 4-byte length, payload maybe compressed), as claude.ai's rpc sends them.
// Every layer is kept, so a real value cannot hide from the check in a binary body.
const unzip = (b) => {
  for (const f of [zlib.gunzipSync, zlib.inflateSync, zlib.inflateRawSync, zlib.brotliDecompressSync]) {
    try {
      return f(b);
    } catch {}
  }
  return null;
};
function bytesToText(buf) {
  const parts = [buf];
  const whole = unzip(buf);
  if (whole) parts.push(whole);
  for (let o = 0; o + 5 <= buf.length; ) {
    const len = buf.readUInt32BE(o + 1);
    if (buf[o] > 3 || o + 5 + len > buf.length) break;
    const payload = buf.subarray(o + 5, o + 5 + len);
    parts.push(payload);
    const z = buf[o] & 1 ? unzip(payload) : null;
    if (z) parts.push(z);
    o += 5 + len;
  }
  return decode(parts.map((p) => p.toString('utf8')).join('\n'));
}

async function openChrome(msgLang, port) {
  const lang = /^[a-z]{2}$/.test(msgLang) ? msgLang : 'en'; // "emoji", "multiline": English UI
  // Recent Google Chrome ignores --load-extension; it still accepts the CDP call
  // Extensions.loadUnpacked when started with --enable-unsafe-extension-debugging.
  const proc = spawn(CHROME, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--enable-unsafe-extension-debugging', `--load-extension=${dist}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', `--lang=${lang}`, `--accept-lang=${lang}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  let cdp;
  for (let i = 0; i < 60 && !cdp; i++) {
    await new Promise((r) => setTimeout(r, 500));
    cdp = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
  }
  if (!cdp) {
    proc.kill();
    throw new Error('could not attach to Chrome');
  }
  const ctx = cdp.contexts()[0];
  if (!(await extensionLoaded(ctx))) {
    const s = await cdp.newBrowserCDPSession();
    await s.send('Extensions.loadUnpacked', { path: dist }).catch((e) => console.log(`    Extensions.loadUnpacked failed: ${e.message.split('\n')[0]}`));
  }
  if (!(await extensionLoaded(ctx))) {
    await cdp.close().catch(() => {});
    proc.kill();
    throw new Error(`the extension is not loaded in Chrome. Load it once by hand: chrome://extensions > Developer mode > Load unpacked > ${dist}, in the profile ${profile}`);
  }
  return { proc, cdp, ctx };
}

// the extension's service worker shows up as a target once Chrome has loaded it
async function extensionLoaded(ctx, ms = 5000) {
  const t0 = Date.now();
  for (;;) {
    if (ctx.serviceWorkers().some((w) => w.url().startsWith('chrome-extension://') && w.url().endsWith('/background.js'))) return true;
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function runOne(ctx, site, lang) {
  const msg = messages[lang] ?? messages.en;
  const values = planted.filter((v) => msg.includes(v));
  const page = ctx.pages().find((p) => p.url() === 'about:blank') ?? (await ctx.newPage());
  const bodies = [];
  const empty = new Set();
  // on the context, so requests from workers are seen too
  const onReq = (r) => {
    if (!['POST', 'PUT', 'PATCH'].includes(r.method())) return;
    const buf = r.postDataBuffer();
    if (buf?.length) bodies.push({ url: r.url(), body: bytesToText(buf) });
    else empty.add(new URL(r.url()).pathname);
  };
  ctx.on('request', onReq);
  // raw CDP too: request bodies Playwright does not report, and WebSocket frames
  const net = await ctx.newCDPSession(page);
  await net.send('Network.enable', { maxPostDataSize: 4_000_000 });
  const all = [];
  net.on('Network.requestWillBeSent', async ({ requestId, request }) => {
    if (process.env.LIVE_DEBUG && /google\.com|chatgpt|claude/.test(request.url)) all.push(`${request.method} ${request.url.slice(0, 140)} hasPostData=${request.hasPostData}`);
    if (!['POST', 'PUT', 'PATCH'].includes(request.method)) return;
    // raw bytes when Chrome gives them (binary bodies), else the text
    const entries = request.postDataEntries?.filter((e) => e.bytes) ?? [];
    if (entries.length) return bodies.push({ url: request.url, body: bytesToText(Buffer.concat(entries.map((e) => Buffer.from(e.bytes, 'base64')))) });
    let body = request.postData ?? '';
    if (!body && request.hasPostData) body = (await net.send('Network.getRequestPostData', { requestId }).catch(() => ({ postData: '' }))).postData;
    if (body) bodies.push({ url: request.url, body: decode(body) });
  });
  net.on('Network.webSocketFrameSent', ({ response }) => {
    if (response?.payloadData) bodies.push({ url: 'wss://websocket/frame', body: decode(response.payloadData) });
  });
  await page.goto(URLS[site]);
  let panel;
  const t0 = Date.now();
  let warned = false;
  for (;;) {
    panel = page.frames().find((f) => f.url().includes('/panel.html'));
    const chip = panel ? await panel.textContent('.ap-chip').catch(() => '') : '';
    if (chip?.startsWith('Protecting')) break;
    if (!warned && Date.now() - t0 > 15_000) {
      warned = true;
      console.log(`    waiting for ${site} to be ready (log in by hand in the Chrome window if it asks; up to 15 min)`);
    }
    // no panel at all after a minute: the extension did not attach (a login wait still shows the panel)
    if (!panel && Date.now() - t0 > 60_000) return { ok: false, why: 'no Airlock panel on the page after 60 s' };
    if (Date.now() - t0 > 900_000) return { ok: false, why: `panel never ready (chip: "${chip}")` };
    await new Promise((r) => setTimeout(r, 1000));
  }
  await page.waitForTimeout(2500);
  await panel.fill('textarea', msg);
  await panel.press('textarea', 'Enter');
  const done = await panel
    .waitForFunction(() => {
      const t = document.querySelector('.ap-turn:last-child');
      return t && (t.querySelector('.ap-answer') || t.querySelector('.bad')) && !document.querySelector('.ap-bar button.ap-btn:not(.ghost)')?.textContent?.includes('Stop');
    }, null, { timeout: 180_000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(2500);
  ctx.off('request', onReq);
  await net.detach().catch(() => {});
  if (process.env.LIVE_DEBUG) {
    console.log('\n' + all.join('\n'));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(process.env.LIVE_DEBUG, bodies.map((b) => `### ${b.url}\n${b.body}`).join('\n\n'));
  }
  const turn = await panel.evaluate(() => {
    const t = document.querySelector('.ap-turn:last-child');
    return { sealed: t?.querySelector('details pre')?.textContent ?? '', answer: t?.querySelector('.ap-answer')?.textContent ?? '', error: t?.querySelector('.bad')?.textContent ?? '', flags: [...(t?.querySelectorAll('.ap-flags li') ?? [])].map((l) => l.textContent), fakes: [...(t?.querySelectorAll('details code') ?? [])].map((c) => c.textContent) };
  });
  // the Copy button copies the restored answer (the panel says "Copied" once it is on the clipboard)
  const copied = turn.answer
    ? await panel
        .locator('.ap-turn:last-child .ap-actions button', { hasText: 'Copy' })
        .click({ timeout: 5000 })
        .then(() => panel.waitForSelector('.ap-turn:last-child .ap-actions button:text("Copied")', { timeout: 3000 }))
        .then(() => true)
        .catch(() => false)
    : true;
  const pageText = await page.evaluate(() => document.body.innerText);
  // a screenshot is a record, not a check: a slow one must not hide the real results
  const shot = await page
    .screenshot({ path: join(here, 'shots', `chrome-${site}-${lang}.png`), timeout: 60_000, animations: 'disabled', caret: 'hide' })
    .then(() => '')
    .catch((e) => `; screenshot skipped (${e.message.split('\n')[0]})`);
  const problems = [];
  if (!done) problems.push('no answer in the panel after 3 minutes');
  if (turn.error) problems.push(`panel error: ${turn.error}`);
  if (!copied) problems.push('the Copy button did not copy the answer');
  const leaking = bodies.filter((b) => leaksIn(b.body, values).length);
  if (leaking.length) problems.push(`REAL VALUE IN A REQUEST: ${leaking.map((b) => new URL(b.url).pathname + ' ' + leaksIn(b.body, values).join(', ')).join(' | ')}`);
  const fakeEmail = turn.fakes.find((f) => f.includes('@'));
  const carrier = bodies.find((b) => (fakeEmail && b.body.includes(fakeEmail)) || turn.fakes.some((f) => f.length > 6 && b.body.includes(f)));
  if (!carrier) problems.push(`the request carrying the message was not seen (cannot prove what left). fakes: ${JSON.stringify(turn.fakes)}; requests: ${[...new Set(bodies.map((b) => new URL(b.url).pathname))].join(' ')}; without a readable body: ${[...empty].join(' ')}`);
  const inPage = leaksIn(pageText, values);
  if (inPage.length) problems.push(`REAL VALUE VISIBLE IN THE SITE PAGE: ${inPage.join(', ')}`);
  const shownFakes = turn.fakes.filter((f) => f.length > 6 && turn.answer.includes(f));
  if (shownFakes.length && !turn.flags.length) problems.push(`fake left unrestored in the panel without a warning: ${shownFakes.join(', ')}`);
  const restored = values.filter((v) => turn.answer.includes(v));
  return {
    ok: problems.length === 0,
    why: problems.join(' ; '),
    info: `${bodies.length} bodies checked, message request ${carrier ? new URL(carrier.url).pathname : 'NOT SEEN'}; restored in panel: ${restored.length}/${values.length} planted values the AI repeated${turn.flags.length ? `; flags: ${turn.flags.join(' / ')}` : ''}${shot}`,
  };
}

const results = [];
let port = 9350;
for (const lang of langs) {
  const { proc, cdp, ctx } = await openChrome(lang, port++);
  try {
    const v = await cdp.version();
    for (const site of sites) {
      process.stdout.write(`\n[${lang}] ${site} (${v}) ... `);
      const r = await runOne(ctx, site, lang).catch((e) => ({ ok: false, why: e.message.split('\n')[0] }));
      console.log(r.ok ? 'OK' : 'FAIL');
      if (r.info) console.log('    ' + r.info);
      if (!r.ok) console.log('    ' + r.why);
      results.push({ lang, site, ...r });
    }
  } finally {
    await cdp.close().catch(() => {});
    proc.kill();
    await new Promise((r) => setTimeout(r, 1500));
  }
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} runs passed${failed.length ? ': FAILED ' + failed.map((f) => `${f.lang}/${f.site}`).join(', ') : ''}`);
process.exit(failed.length ? 1 : 0);
