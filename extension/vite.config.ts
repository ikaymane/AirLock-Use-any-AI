// Extension pages build: panel (iframe), options and the service worker. The content script is a
// classic script, built on its own (vite.content.config.ts). Both share src/core by import.
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const e2e = process.env.AIRLOCK_E2E === '1';
export const OUT = e2e ? 'dist-e2e' : 'dist';

/** The shipped manifest; the e2e build also runs on the local mock chat page (127.0.0.1). */
export function buildManifest(src = JSON.parse(readFileSync(resolve(here, 'manifest.json'), 'utf8')), forE2e = e2e) {
  if (!forE2e) return src;
  const m = structuredClone(src);
  const mock = 'http://127.0.0.1/*';
  m.name += ' [e2e]';
  m.host_permissions.push(mock);
  m.content_scripts[0].matches.push(mock);
  m.web_accessible_resources[0].matches.push(mock);
  m.content_security_policy.extension_pages = m.content_security_policy.extension_pages.replace('frame-ancestors ', 'frame-ancestors http://127.0.0.1:* ');
  return m;
}

const assets = (): Plugin => ({
  name: 'airlock-ext-assets',
  apply: 'build',
  closeBundle() {
    const out = resolve(here, OUT);
    writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(buildManifest(), null, 2));
    // the on-device readers (OCR, pdf.js data), self-hosted: no CDN
    for (const d of ['ocr', 'pdf']) if (existsSync(resolve(repo, 'public', d))) cpSync(resolve(repo, 'public', d), resolve(out, d), { recursive: true });
  },
});

export default defineConfig({
  root: here,
  base: '/',
  // Only the public Firebase web config (identifiers, not secrets) may reach the bundle. No App Check
  // and no debug token: the extension never calls our cloud model.
  envDir: repo,
  envPrefix: 'VITE_FIREBASE_',
  plugins: [react(), assets()],
  define: { __APPCHECK_DEBUG_TOKEN__: '""', __AIRLOCK_E2E__: JSON.stringify(e2e) },
  worker: { format: 'es' },
  build: {
    outDir: OUT,
    emptyOutDir: true,
    sourcemap: false,
    target: 'chrome116',
    rollupOptions: {
      input: { panel: resolve(here, 'panel.html'), options: resolve(here, 'options.html'), background: resolve(here, 'src/background.ts') },
      output: { entryFileNames: (c) => (c.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js') },
    },
  },
});
