// Self-host the on-device readers, so files are read with no third-party CDN and the CSP can stay 'self':
//   public/ocr/  tesseract.js worker, WebAssembly cores and language models (images, scanned pages)
//   public/pdf/  pdf.js data: character maps, standard fonts, image decoders (no script engine: never copied)
// Runs before dev and build.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = 'public/ocr';
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ...['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm'].map((c) => [`node_modules/tesseract.js-core/${c}.wasm.js`, `core/${c}.wasm.js`]),
  // "best_int" models: small and accurate enough for documents (eng 2.9 MB, fra 0.7 MB, ara 1.7 MB)
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
  ['node_modules/@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz', 'lang/fra.traineddata.gz'],
  ['node_modules/@tesseract.js-data/ara/4.0.0_best_int/ara.traineddata.gz', 'lang/ara.traineddata.gz'],
];
for (const [from, to] of files) {
  const dest = join(OUT, to);
  if (!existsSync(from)) throw new Error(`OCR asset missing: ${from} (run npm install)`);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(from, dest);
}
console.log(`[ocr] ${files.length} files in ${OUT}`);

const PDF = 'node_modules/pdfjs-dist';
let n = 0;
for (const [dir, keep] of [['cmaps', /\.bcmap$/], ['standard_fonts', /\.(?:pfb|ttf)$/], ['wasm', /^(?:openjpeg|jbig2|qcms_bg)\.wasm$/], ['iccs', /\.icc$/]]) {
  if (!existsSync(join(PDF, dir))) throw new Error(`PDF asset missing: ${dir} (run npm install)`);
  mkdirSync(join('public/pdf', dir), { recursive: true });
  for (const f of readdirSync(join(PDF, dir)).filter((x) => keep.test(x))) {
    copyFileSync(join(PDF, dir, f), join('public/pdf', dir, f));
    n++;
  }
}
console.log(`[pdf] ${n} files in public/pdf`);
