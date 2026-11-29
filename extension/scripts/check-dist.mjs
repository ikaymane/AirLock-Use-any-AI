// Build check for extension/dist. Fails (exit 1) when:
//  - an App Check debug token (from .env / .env.local) or any VITE_APPCHECK_* value is in the bundle;
//  - the manifest asks for more than the three sites + storage, or loosens the CSP;
//  - the content script (which runs in the host page) contains any network API.
// Also imported by extension/test/dist.test.ts.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DIST = resolve(here, '..', process.env.AIRLOCK_E2E === '1' ? 'dist-e2e' : 'dist');
const repo = resolve(here, '..', '..');

export const SITES = ['https://chatgpt.com/*', 'https://claude.ai/*', 'https://gemini.google.com/*'];
const NETWORK = /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|EventSource|RTCPeerConnection|importScripts/;

function envSecrets() {
  const out = [];
  for (const f of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    const p = join(repo, f);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:VITE_)?APPCHECK_DEBUG_TOKEN\s*=\s*["']?([^"'\s#]+)/);
      if (m && m[1].length >= 8) out.push(m[1]);
    }
  }
  return out;
}

const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

export function checkDist(dist = DIST, { e2e = false } = {}) {
  const problems = [];
  if (!existsSync(join(dist, 'manifest.json'))) return ['dist/manifest.json missing: run npm run build:ext'];
  const m = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
  const extra = e2e ? ['http://127.0.0.1/*'] : [];
  const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...b].sort());
  if (!same(m.permissions, ['storage'])) problems.push(`permissions must be ["storage"], got ${JSON.stringify(m.permissions)}`);
  if (!same(m.host_permissions, [...SITES, ...extra])) problems.push(`host_permissions must be the three sites only, got ${JSON.stringify(m.host_permissions)}`);
  if (m.optional_permissions || m.optional_host_permissions || m.externally_connectable) problems.push('no optional permissions and no externally_connectable');
  for (const cs of m.content_scripts ?? []) if (!same(cs.matches, [...SITES, ...extra])) problems.push(`content script matches: ${JSON.stringify(cs.matches)}`);
  const csp = m.content_security_policy?.extension_pages ?? '';
  if (!/script-src 'self' 'wasm-unsafe-eval';/.test(csp) || !/object-src 'none'/.test(csp)) problems.push(`CSP too loose: ${csp}`);
  if (/https?:|\*|unsafe-eval'|unsafe-inline/.test(csp.replace(/frame-ancestors[^;]*/, '').replace("'wasm-unsafe-eval'", ''))) problems.push(`CSP allows a remote origin or eval: ${csp}`);

  const secrets = envSecrets();
  for (const f of files(dist)) {
    if (!/\.(js|html|json|css|mjs)$/.test(f)) continue;
    const code = readFileSync(f, 'utf8');
    for (const s of secrets) if (code.includes(s)) problems.push(`App Check debug token found in ${f}`);
    if (/VITE_APPCHECK_DEBUG_TOKEN|VITE_RECAPTCHA/.test(code)) problems.push(`App Check setting found in ${f}`);
    if (/<script[^>]+src=["']https?:/i.test(code)) problems.push(`remote script in ${f}`);
  }
  const content = join(dist, 'content.js');
  if (!existsSync(content)) problems.push('content.js missing');
  else {
    const code = readFileSync(content, 'utf8');
    if (NETWORK.test(code)) problems.push(`content.js contains a network API: ${code.match(NETWORK)[0]}`);
    if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(code)) problems.push('content.js contains an HTML sink');
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkDist(DIST, { e2e: process.env.AIRLOCK_E2E === '1' });
  if (problems.length) {
    console.error('[airlock] extension build check FAILED:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  console.log('[airlock] extension build check passed: no secret, least privilege, strict CSP, no network in content.js');
}
