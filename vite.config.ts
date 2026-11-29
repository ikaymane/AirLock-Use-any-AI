import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Content-Security-Policy for production builds. The vault key is non-extractable, but script
// running inside this page could still ASK the browser to decrypt, so we make injected script
// as hard as possible: only our own bundle + Google's reCAPTCHA (App Check) may run, and data
// may only be sent to Google APIs. (The dev server needs inline scripts, so it is build-only.)
export const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets WebAssembly compile (the on-device OCR) and nothing else: no JS eval
  "script-src 'self' 'wasm-unsafe-eval' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
  // data: the Firebase SDK decodes an image for Gemini Nano with fetch('data:...'), which sends nothing
  "connect-src 'self' data: https://*.googleapis.com https://www.google.com https://www.gstatic.com",
  "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
  "img-src 'self' data: https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const csp = (): Plugin => ({
  name: 'airlock-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`),
});

/** Fails the build if a dev-only secret ended up in the shipped files. */
const noSecretsInBundle = (secrets: string[]): Plugin => ({
  name: 'airlock-no-secrets',
  apply: 'build',
  generateBundle(_opts, bundle) {
    for (const [file, out] of Object.entries(bundle)) {
      const code = out.type === 'chunk' ? out.code : String(out.source);
      for (const s of secrets) if (s && code.includes(s)) this.error(`Refusing to build: a dev-only secret (App Check debug token) is inside ${file}`);
    }
  },
});

export default defineConfig(({ command, mode }) => {
  // Read ALL env vars (not only VITE_*). The App Check debug token deliberately has NO "VITE_"
  // prefix, so Vite never exposes it to browser code; it is injected for the dev server only.
  const env = loadEnv(mode, process.cwd(), '');
  const debugToken = env.APPCHECK_DEBUG_TOKEN || env.VITE_APPCHECK_DEBUG_TOKEN || '';
  if (command === 'build' && env.VITE_APPCHECK_DEBUG_TOKEN)
    throw new Error('Rename VITE_APPCHECK_DEBUG_TOKEN to APPCHECK_DEBUG_TOKEN in .env.local: VITE_ variables are shipped to every visitor.');
  return {
    plugins: [react(), csp(), noSecretsInBundle([debugToken])],
    define: { __APPCHECK_DEBUG_TOKEN__: JSON.stringify(command === 'serve' ? debugToken : '') },
    worker: { format: 'es' }, // the pdf.js worker is a module
    optimizeDeps: { include: ['pdfjs-dist', 'tesseract.js'] }, // loaded on first use: no dev-server reload then
    build: { sourcemap: false }, // don't ship readable source maps (hunt-source-leak)
    test: { environment: 'node' },
  };
}) as any;
