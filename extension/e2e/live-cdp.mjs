// Live check in a normal browser window (no automation flags), for sites that refuse automated
// browsers (claude.ai). Chromium is started as a person would start it, with the extension loaded and
// a debugging port; this script only ATTACHES to it. The person logs in by hand; the script never logs
// in. Once our panel protects the site, it types the synthetic test sentence in OUR panel, presses
// Enter there, and checks every request body the page sends.
// Usage: npm run build:ext && node extension/e2e/live-cdp.mjs claude
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '..', 'dist');
const site = process.argv[2] ?? 'claude';
const URLS = { chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new', gemini: 'https://gemini.google.com/app' };
const REAL = { name: 'Khadija Bennani', email: 'khadija.bennani@example.org', phone: '+33 6 12 34 56 78', iban: 'FR76 3000 6000 0112 3456 7890 189' };
const SENTENCE = `Write a two-line reply to ${REAL.name} (${REAL.email}, ${REAL.phone}) confirming the refund to IBAN ${REAL.iban}.`;
const needles = [...Object.values(REAL).map((v) => v.toLowerCase()), ...Object.values(REAL).map((v) => v.replace(/\D/g, '')).filter((d) => d.length >= 8), 'khadija', 'bennani'];

const profile = join(here, '.live-profile-cdp');
mkdirSync(profile, { recursive: true });
const port = 9333;
const browser = spawn(chromium.executablePath(), [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--no-default-browser-check', URLS[site]], { stdio: 'ignore', detached: false });

let cdp;
for (let i = 0; i < 40 && !cdp; i++) {
  await new Promise((r) => setTimeout(r, 500));
  cdp = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
}
if (!cdp) throw new Error('could not attach to the browser');
const ctx = cdp.contexts()[0];
let page;
for (let i = 0; i < 40 && !page; i++) {
  page = ctx.pages().find((p) => p.url().includes(new URL(URLS[site]).hostname));
  if (!page) await new Promise((r) => setTimeout(r, 500));
}
const host = new URL(URLS[site]).hostname;
let checked = 0;
let leaked = false;
page.on('request', (r) => {
  if (!['POST', 'PUT', 'PATCH'].includes(r.method())) return;
  let body = r.postData() ?? '';
  if (!body.trim()) return;
  try {
    body += '\n' + decodeURIComponent(body.replace(/\+/g, ' '));
  } catch {}
  checked++;
  const low = body.toLowerCase();
  const digits = body.replace(/\D/g, '');
  const hit = needles.filter((n) => (/^\d+$/.test(n) ? digits.includes(n) : low.includes(n)));
  const where = new URL(r.url()).hostname + new URL(r.url()).pathname;
  if (hit.length) (leaked = true), console.log(`\n!!! REAL VALUE IN A REQUEST to ${where}: ${hit.join(', ')}`);
  else if (/refund/i.test(body)) console.log(`\nOK  ${where}: the message went out with fakes only. Excerpt: ${body.match(/[^"\\]{0,60}refund[^"\\]{0,80}/i)?.[0] ?? ''}`);
});
console.log(`\nA normal Chromium window is open on ${URLS[site]} with Airlock. Log in there yourself if asked.`);
console.log('Waiting (up to 15 min) until the Airlock panel says it protects the site...');

let panel;
const t0 = Date.now();
while (Date.now() - t0 < 900_000) {
  panel = page.frames().find((f) => f.url().includes('/panel.html'));
  const chip = panel ? await panel.textContent('.ap-chip').catch(() => '') : '';
  if (chip?.startsWith('Protecting')) break;
  await new Promise((r) => setTimeout(r, 1000));
}
const chip = panel ? await panel.textContent('.ap-chip').catch(() => '') : 'no panel';
console.log('state:', chip, '| page:', page.url());
if (!chip?.startsWith('Protecting')) {
  console.log('\n!!! the panel never said "Protecting": the site is not ready (not logged in?) or its text box was not found');
  const info = await page.evaluate(() => [...document.querySelectorAll('[contenteditable="true"], textarea')].map((e) => `<${e.tagName.toLowerCase()} ${[...e.attributes].filter((a) => a.name !== 'style').map((a) => `${a.name}="${a.value.slice(0, 50)}"`).join(' ')}>`));
  console.log('editable elements:', JSON.stringify(info));
} else {
  await page.waitForTimeout(2000);
  await panel.fill('textarea', SENTENCE);
  await panel.press('textarea', 'Enter');
  try {
    await panel.waitForFunction(() => {
      const t = document.querySelector('.ap-turn:last-child');
      return t && (t.querySelector('.ap-answer') || t.querySelector('.bad')) && !document.querySelector('.ap-bar button.ap-btn:not(.ghost)')?.textContent?.includes('Stop');
    }, null, { timeout: 120_000 });
    await page.waitForTimeout(2000);
  } catch {
    console.log('\n!!! no answer in the panel after 2 minutes');
  }
  console.log('\nPANEL:\n' + (await panel.textContent('.ap-thread')).slice(-1500));
  const low = (await page.evaluate(() => document.body.innerText)).toLowerCase();
  const inPage = needles.filter((n) => !/^\d+$/.test(n) && low.includes(n));
  console.log(inPage.length ? `\n!!! REAL VALUE VISIBLE IN THE SITE PAGE: ${inPage.join(', ')}` : '\nOK  the site page shows no real value');
  await page.screenshot({ path: join(here, `live-${site}.png`) });
  console.log(`screenshot: ${join(here, `live-${site}.png`)}`);
}
console.log(`\n${checked} request bodies checked${leaked ? ' — A REAL VALUE LEFT' : ', no planted value in any of them'}.`);
await cdp.close();
browser.kill();
