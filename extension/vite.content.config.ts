// Content script build: one classic IIFE file (content scripts cannot be ES modules). It carries
// the site adapters and the page guards only: no engine, no model, no vault, no network code.
import { defineConfig } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: here,
  envDir: false as unknown as string,
  envPrefix: 'AIRLOCK_NEVER_',
  define: { __AIRLOCK_E2E__: JSON.stringify(process.env.AIRLOCK_E2E === '1') },
  build: {
    outDir: process.env.AIRLOCK_E2E === '1' ? 'dist-e2e' : 'dist',
    emptyOutDir: false,
    sourcemap: false,
    target: 'chrome116',
    copyPublicDir: false,
    lib: { entry: resolve(here, 'src/content/main.ts'), formats: ['iife'], name: 'airlockContent', fileName: () => 'content.js' },
  },
});
