// Real-Chrome end-to-end: builds the extension (e2e variant: also runs on 127.0.0.1), loads it
// unpacked in Chromium, opens the local mock chat page, and checks:
//  1. typing in the site's own box never reaches the page (keys go to our composer);
//  2. a message with planted real values is sealed, sent through the site, answered, and restored
//     in OUR panel (extension iframe);
//  3. the page, which records everything it can read, never saw a real value; the site got fakes;
//  4. the extension made no network request (every request is listed and checked).
// Usage: npm run e2e:ext            (add --headed to watch, --record to save a video)
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const ext = resolve(here, '..');
const repo = resolve(ext, '..');
const headed = process.argv.includes('--headed');
const record = process.argv.includes('--record');

const REAL = {
  name: 'Khadija Bennani',
  email: 'khadija.bennani@example.org',
  iban: 'FR76 3000 6000 0112 3456 7890 189',
  phone: '+33 6 12 34 56 78',
  key: 'sk-proj-Q8wErTy12UiOpAsDfGhJkLzXcVbNm34',
};
const MESSAGE = `Write a short reply to ${REAL.name} (${REAL.email}, ${REAL.phone}) confirming the refund to IBAN ${REAL.iban}. Our API key ${REAL.key} must not be shared.`;
const needles = [...Object.values(REAL).map((v) => v.toLowerCase()), ...Object.values(REAL).map((v) => v.replace(/\D/g, '')).filter((d) => d.length >= 8), 'khadija', 'bennani'];
const leaks = (texts) => {
  const all = texts.join('\n').toLowerCase();
  const digits = texts.join('\n').replace(/\D/g, '');
  return needles.filter((n) => (/^\d+$/.test(n) ? digits.includes(n) : all.includes(n)));
};

function build() {
  const env = { ...process.env, AIRLOCK_E2E: '1' };
  for (const args of [['vite', 'build', '-c', 'extension/vite.config.ts'], ['vite', 'build', '-c', 'extension/vite.content.config.ts']]) {
    const r = spawnSync(process.execPath, [join(repo, 'node_modules', 'vite', 'bin', 'vite.js'), ...args.slice(1)], { cwd: repo, env, stdio: ['ignore', 'ignore', 'inherit'] });
    if (r.status !== 0) throw new Error('build failed');
  }
  const r = spawnSync(process.execPath, ['extension/scripts/check-dist.mjs'], { cwd: repo, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('build check failed');
}

function serve() {
  const files = { '/mock-chat.js': ['application/javascript', 'mock-chat.js'] };
  const server = createServer((req, res) => {
    const f = files[req.url] ?? ['text/html', 'mock-chat.html'];
    res.writeHead(200, { 'content-type': f[0] + '; charset=utf-8' });
    res.end(readFileSync(join(here, f[1])));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const step = (s) => console.log(`\n> ${s}`);
const pass = (s) => console.log(`  ok ${s}`);
const fail = (s) => {
  throw new Error(s);
};

async function main() {
  step('build (e2e variant)');
  build();
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = mkdtempSync(join(tmpdir(), 'airlock-e2e-'));
  const dist = join(ext, 'dist-e2e');
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: !headed,
    channel: 'chromium', // the full build: the headless shell cannot load extensions
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, ...(headed ? [] : ['--headless=new'])],
    viewport: { width: 1200, height: 800 },
    ...(record ? { recordVideo: { dir: join(ext, 'e2e', 'video'), size: { width: 1200, height: 800 } } } : {}),
  });
  const requests = [];
  ctx.on('request', (r) => requests.push({ url: r.url(), frame: (() => { try { return r.frame()?.url() ?? ''; } catch { return 'service-worker'; } })() }));
  try {
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    step('open the mock chat page');
    await page.goto(`${base}/c/mock-conversation-1`);
    const panelFrame = async () => {
      for (let i = 0; i < 100; i++) {
        const f = page.frames().find((fr) => fr.url().startsWith('chrome-extension://') && fr.url().includes('/panel.html'));
        if (f) return f;
        await page.waitForTimeout(100);
      }
      fail('the Airlock panel iframe did not appear');
    };
    const panel = await panelFrame();
    await panel.waitForSelector('textarea', { timeout: 10000 });
    await panel.waitForFunction(() => document.querySelector('.ap-chip')?.textContent?.startsWith('Protecting'), null, { timeout: 10000 });
    pass(`panel loaded from ${panel.url().split('/').slice(0, 3).join('/')} and connected ("${await panel.textContent('.ap-chip')}")`);

    step("typing into the site's own box");
    await page.click('#prompt-textarea');
    await page.keyboard.type('Khadija');
    await page.waitForTimeout(300);
    const siteBox = await page.textContent('#prompt-textarea');
    const composer = await panel.inputValue('textarea');
    if (siteBox.trim()) fail(`the site box got text: ${siteBox}`);
    if (!composer.startsWith('K')) fail(`our composer did not get the keys: "${composer}"`);
    const keyEvents = (await page.evaluate(() => window.__seen)).filter((s) => /^(keydown|keypress|keyup|input|beforeinput):/.test(s));
    if (keyEvents.length) fail(`the page saw ${keyEvents.length} key/input events: ${keyEvents.slice(0, 6).join(' ')}`);
    pass(`site box stays empty, the page saw no key event; our composer got "${composer}"`);

    step('send a message with planted real values');
    if (record) {
      await panel.fill('textarea', '');
      await panel.type('textarea', MESSAGE, { delay: 22 });
    } else await panel.fill('textarea', MESSAGE);
    await panel.waitForFunction(() => /\d+ will be protected/.test(document.querySelector('.ap-count')?.textContent ?? ''), null, { timeout: 5000 });
    pass(`live count: "${await panel.textContent('.ap-count')}"`);
    await panel.press('textarea', 'Enter');
    const dump = async () => console.log('  panel:', (await panel.textContent('.ap-thread'))?.slice(0, 600), '\n  site got:', JSON.stringify(await page.evaluate(() => window.__sent)));
    await panel.waitForFunction((name) => document.querySelector('.ap-answer')?.textContent?.includes(name) && document.querySelector('.ap-answer')?.textContent?.includes('today'), REAL.name, { timeout: 30000 }).catch(async (e) => (await dump(), Promise.reject(e)));
    await page.waitForTimeout(1500);
    const answer = await panel.textContent('.ap-answer');
    pass(`answer restored in our panel: "${answer.trim().slice(0, 90)}..."`);

    step('what the site received and what the page could read');
    const sent = await page.evaluate(() => window.__sent);
    const seen = await page.evaluate(() => window.__seen);
    if (sent.length !== 1) fail(`site got ${sent.length} messages`);
    console.log(`  site received: ${sent[0]}`);
    const l1 = leaks(sent);
    if (l1.length) fail(`REAL VALUE SENT TO THE SITE: ${l1.join(', ')}`);
    pass('the site received only fakes');
    const l2 = leaks(seen);
    if (l2.length) fail(`REAL VALUE READABLE BY THE PAGE: ${l2.join(', ')}`);
    pass(`the page recorded ${seen.length} observations: no real value in any of them`);
    const pageText = await page.evaluate(() => document.documentElement.innerText);
    if (leaks([pageText]).length) fail('real value in the page DOM');
    pass('page DOM holds no real value (the restored answer lives only in our iframe)');

    step('attachments: a file dropped on the site, and one picked in our panel');
    const fakeName = (sent[0].match(/reply to ([A-Z][a-z]+ [A-Z][a-z]+)/) ?? [])[1];
    const seenBefore = (await page.evaluate(() => window.__seen.length));
    await page.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'CV_Khadija_Bennani.txt', { type: 'text/plain' }));
      document.getElementById('prompt-textarea').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, `Candidate: ${REAL.name}\nEmail: ${REAL.email}\nPhone: ${REAL.phone}\n`);
    await panel.waitForSelector('text=Attach through Airlock', { timeout: 5000 });
    await panel.click('text=Attach through Airlock');
    await panel.setInputFiles('input[type=file]', { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Notes\nPay ${REAL.name} to ${REAL.iban}.\n`) });
    await panel.waitForFunction(() => document.querySelectorAll('.ap-files .ap-file').length === 2, null, { timeout: 10000 });
    pass('both files read on this device (2 attached in our composer)');
    await panel.fill('textarea', 'Summarize these two files in one line.');
    await panel.press('textarea', 'Enter');
    await page.waitForFunction(() => window.__sent.length === 2, null, { timeout: 15000 });
    await panel.waitForFunction(() => document.querySelectorAll('.ap-answer').length === 2, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const sent2 = (await page.evaluate(() => window.__sent))[1];
    console.log(`  site received: ${sent2.replace(/\n/g, ' | ')}`);
    if (!/--- file-1\.txt ---/.test(sent2) || !/--- file-2\.md ---/.test(sent2)) fail('the files were not in the message');
    if (/CV_|notes\.md/.test(sent2)) fail('a file name left the device');
    if (leaks([sent2]).length) fail(`REAL VALUE FROM A FILE SENT: ${leaks([sent2]).join(', ')}`);
    if (fakeName && !sent2.includes(fakeName)) fail(`same person, other fake: expected ${fakeName} again`);
    pass(`files sent sealed, names kept on the device; same conversation, same fake ("${fakeName}")`);
    const seen2 = await page.evaluate(() => window.__seen);
    if (leaks(seen2).length) fail(`REAL VALUE READABLE BY THE PAGE: ${leaks(seen2).join(', ')}`);
    if (seen2.slice(seenBefore).some((s) => s.startsWith('drop:'))) fail('the page saw the drop');
    pass(`the page never saw the drop, and still no real value in ${seen2.length} observations`);

    step('network');
    const foreign = requests.filter((r) => !r.url.startsWith(base) && !r.url.startsWith('chrome-extension://') && !r.url.startsWith('data:') && !r.url.startsWith('blob:'));
    if (foreign.length) fail(`unexpected requests: ${foreign.map((r) => r.url).join(', ')}`);
    pass(`${requests.length} requests, all to the local mock page or the extension's own files: no network request from the extension`);

    if (headed || record) {
      await panel.click('.ap-turn summary').catch(() => {});
      await page.waitForTimeout(4000);
    }
    console.log('\nE2E PASSED');
  } finally {
    await ctx.close();
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error('\nE2E FAILED:', e.message);
  process.exit(1);
});
