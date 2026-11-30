// Renders scene.html (film scene 18b, the extension) to MP4, frame by frame, deterministic.
// Usage (from the repo root): node docs/video/extension/render.mjs [out.mp4] [--captions] [--still=<seconds>]
// Needs ffmpeg on PATH and Playwright's Chromium (npx playwright install chromium).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const args = process.argv.slice(2);
const captions = args.includes('--captions');
const still = args.find((a) => a.startsWith('--still='))?.slice(8);
const out = resolve(args.find((a) => !a.startsWith('--')) ?? join(here, captions ? 'scene-18b-extension-captions.mp4' : 'scene-18b-extension.mp4'));
const FPS = 25;
const SECONDS = 16;

const TYPES = { '.html': 'text/html', '.png': 'image/png', '.woff2': 'font/woff2', '.js': 'text/javascript' };
const server = createServer(async (req, res) => {
  // only files under the repo root
  const p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(p);
    res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/docs/video/extension/scene.html${captions ? '?captions=1' : ''}`;

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(url);
await page.evaluate(() => window.ready);

if (still !== undefined) {
  await page.evaluate((t) => window.seek(t), Number(still));
  await page.screenshot({ path: out.replace(/\.mp4$/, '') + `-${still}s.png` });
} else {
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, ko) => ff.on('close', (c) => (c === 0 ? ok() : ko(new Error(`ffmpeg exited ${c}`)))));
  for (let f = 0; f < FPS * SECONDS; f++) {
    await page.evaluate((t) => window.seek(t), f / FPS);
    const png = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(png)) await new Promise((ok) => ff.stdin.once('drain', ok));
    if (f % 50 === 0) process.stdout.write(`frame ${f}/${FPS * SECONDS}\r`);
  }
  ff.stdin.end();
  await done;
  console.log(`\nwrote ${out}`);
}
await browser.close();
server.close();
