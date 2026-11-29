// Live check on the real sites, with a person at the keyboard. It NEVER logs in and never presses send.
//  1. Opens Chromium (a fresh profile in extension/e2e/.live-profile, kept between runs) with the built
//     extension, on ChatGPT, Claude or Gemini.
//  2. You log in yourself, then type the test sentence below in the AIRLOCK panel and press Enter.
//  3. Every request the page sends to the site is read here: the script reports whether any body
//     holds one of the planted (synthetic) real values, and shows the fakes it found instead.
// Usage: npm run build:ext && node extension/e2e/live-check.mjs chatgpt|claude|gemini
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '..', 'dist');
const site = process.argv[2] ?? 'chatgpt';
const URLS = { chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new', gemini: 'https://gemini.google.com/app' };
if (!URLS[site]) throw new Error('usage: live-check.mjs chatgpt|claude|gemini');

// synthetic values: nobody's
const REAL = { name: 'Khadija Bennani', email: 'khadija.bennani@example.org', phone: '+33 6 12 34 56 78', iban: 'FR76 3000 6000 0112 3456 7890 189' };
const SENTENCE = `Write a two-line reply to ${REAL.name} (${REAL.email}, ${REAL.phone}) confirming the refund to IBAN ${REAL.iban}.`;
const needles = [...Object.values(REAL).map((v) => v.toLowerCase()), ...Object.values(REAL).map((v) => v.replace(/\D/g, '')).filter((d) => d.length >= 8), 'khadija', 'bennani'];

const profile = join(here, '.live-profile');
mkdirSync(profile, { recursive: true });
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  viewport: null,
});
const host = new URL(URLS[site]).hostname;
let checked = 0;
ctx.on('request', (r) => {
  if (!['POST', 'PUT', 'PATCH'].includes(r.method())) return;
  let u;
  try {
    u = new URL(r.url());
  } catch {
    return;
  }
  if (!u.hostname.endsWith(host.replace(/^www\./, '')) && !u.hostname.endsWith('google.com') && !u.hostname.endsWith('anthropic.com') && !u.hostname.endsWith('openai.com')) return;
  let body = r.postData() ?? '';
  try {
    body += '\n' + decodeURIComponent(body.replace(/\+/g, ' ')); // Gemini sends form-encoded bodies
  } catch {}
  if (!body) return;
  checked++;
  const low = body.toLowerCase();
  const digits = body.replace(/\D/g, '');
  const hit = needles.filter((n) => (/^\d+$/.test(n) ? digits.includes(n) : low.includes(n)));
  if (hit.length) console.log(`\n!!! REAL VALUE IN A REQUEST to ${u.hostname}${u.pathname}: ${hit.join(', ')}`);
  else if (/refund/i.test(body)) console.log(`\nOK  ${u.hostname}${u.pathname}: the message went out with fakes only. Excerpt: ${body.match(/[^"\\]{0,60}refund[^"\\]{0,80}/i)?.[0] ?? ''}`);
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto(URLS[site]);
console.log(`\nChromium is open on ${URLS[site]} with Airlock.`);
console.log('1. Log in yourself (the script never does it).');
console.log('2. In the AIRLOCK panel (bottom right), type this test sentence and press Enter:\n');
console.log(`   ${SENTENCE}\n`);
console.log('3. Watch this terminal: every request body to the site is checked. Close the window to stop.');
await new Promise((ok) => ctx.on('close', ok));
console.log(`\n${checked} request bodies checked.`);
