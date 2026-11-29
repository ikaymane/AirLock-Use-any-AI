// Screenshots of the panel on the mock page (dark, light, narrow), after one protected message.
// Usage: node extension/e2e/shots.mjs   (needs a previous e2e build in extension/dist-e2e)
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '..', 'dist-e2e');
const out = resolve(here, 'shots');
mkdirSync(out, { recursive: true });
const MESSAGE = 'Write a short reply to Khadija Bennani (khadija.bennani@example.org, +33 6 12 34 56 78) confirming the refund to IBAN FR76 3000 6000 0112 3456 7890 189.';

const server = createServer((req, res) => {
  const js = req.url === '/mock-chat.js';
  res.writeHead(200, { 'content-type': js ? 'application/javascript' : 'text/html' });
  res.end(readFileSync(join(here, js ? 'mock-chat.js' : 'mock-chat.html')));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

for (const [name, scheme, width] of [['dark', 'dark', 1200], ['light', 'light', 1200], ['narrow', 'dark', 360]]) {
  const profile = mkdtempSync(join(tmpdir(), 'airlock-shot-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--headless=new'],
    viewport: { width, height: 780 },
    colorScheme: scheme,
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(`${base}/c/mock-conversation-1`);
  let panel;
  for (let i = 0; i < 100 && !panel; i++) {
    panel = page.frames().find((f) => f.url().includes('/panel.html'));
    if (!panel) await page.waitForTimeout(100);
  }
  await panel.waitForSelector('textarea');
  await panel.fill('textarea', MESSAGE);
  await panel.press('textarea', 'Enter');
  await panel.waitForFunction(() => document.querySelector('.ap-answer')?.textContent?.includes('today'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await panel.click('summary');
  await panel.fill('textarea', 'Also add my card 4111 1111 1111 1111 please');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, `${name}.png`) });
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
server.close();
console.log('shots in', out);
