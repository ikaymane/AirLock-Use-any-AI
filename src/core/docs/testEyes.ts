// Test only: draws PDF pages in Node (pdf.js's own optional canvas), so the pixel check runs for real.
import { createCanvas } from '@napi-rs/canvas';
import type { Eyes, PdfDoc } from './pdf';

export async function openPdf(b: Uint8Array): Promise<PdfDoc> {
  const { getDocument } = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as any;
  return getDocument({ data: b.slice(), verbosity: 0, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/', cMapUrl: 'node_modules/pdfjs-dist/cmaps/', disableFontFace: true }).promise;
}

export const nodeEyes = (ocr: (page: any) => Promise<string> = async () => ''): Eyes => ({
  async draw(page, side) {
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, side / Math.max(base.width, base.height)) });
    const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    const g = canvas.getContext('2d');
    await page.render({ canvas, canvasContext: g, viewport, background: '#fff', intent: 'print' }).promise;
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    const ruler = createCanvas(10, 10).getContext('2d');
    ruler.font = '100px sans-serif';
    return {
      img,
      toPixel: (x, y) => viewport.convertToViewportPoint(x, y),
      widths: (s) => Array.from({ length: s.length }, (_, i) => ruler.measureText(s[i]).width || 50),
      free() {},
    };
  },
  ocr,
});
