// Self-host the on-device OCR (tesseract.js): worker, WebAssembly cores and language models are
// copied from node_modules into public/ocr/, so images are read with no third-party CDN and the
// CSP can stay 'self'. Runs before dev and build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = 'public/ocr';
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ...['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm'].map((c) => [`node_modules/tesseract.js-core/${c}.wasm.js`, `core/${c}.wasm.js`]),
  // "best_int" models: small and accurate enough for documents (eng 2.9 MB, fra 0.7 MB)
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
  ['node_modules/@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz', 'lang/fra.traineddata.gz'],
];
for (const [from, to] of files) {
  const dest = join(OUT, to);
  if (!existsSync(from)) throw new Error(`OCR asset missing: ${from} (run npm install)`);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(from, dest);
}
console.log(`[ocr] ${files.length} files in ${OUT}`);
