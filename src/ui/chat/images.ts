// Image attachments in ChatLock: state per image, and how each one becomes part of the message.
import type { OutboundImage } from '../../types';
import { inertBlock } from '../../core/attachments';
import { blobToBase64, IMAGE_TYPES, MAX_IMAGE_BYTES, type RedactedImage } from '../../core/image';

export type ImageMode = 'image' | 'text';

export interface ImageAttachment {
  id: string;
  name: string;
  size: number;
  file: File;
  status: 'reading' | 'ready' | 'error';
  step?: string;
  error?: string;
  /** 'image': the painted-over copy is sent. 'text': the image stays here, only what was read is sent. */
  mode: ImageMode;
  red?: RedactedImage;
  /** What Gemini Nano read on this device (text + a short description), when Nano takes images. */
  nanoText?: string;
}

export const isImage = (f: File) => IMAGE_TYPES.includes(f.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name);

export function imageProblem(f: File, count: number): string | null {
  if (count >= 3) return 'Up to 3 images per message.';
  if (f.size > MAX_IMAGE_BYTES) return `Too large (${Math.round(f.size / 1048576)} MB). Images up to ${MAX_IMAGE_BYTES / 1048576} MB.`;
  return null;
}

/** Text-only images join the message as a block, like a file (sealed with everything else). */
export function imageTextBlocks(images: ImageAttachment[]): { ext: string; text: string; label: string }[] {
  return images
    .filter((i) => i.mode === 'text' && i.status === 'ready')
    .map((i, k) => ({ ext: '', label: `image-${k + 1} (read on this device${i.nanoText ? ' by Gemini Nano' : ''})`, text: (i.nanoText ?? i.red?.text ?? '').trim() || '[no text found in the image]' }));
}

/** The message plus what was read from each text-only image, in clearly marked blocks. */
export function withImageText(prompt: string, images: ImageAttachment[]): string {
  const blocks = imageTextBlocks(images).map((b) => `--- ${b.label} ---\n${inertBlock(b.text)}\n--- end of ${b.label.split(' ')[0]} ---`);
  return [prompt.trim(), ...blocks].filter(Boolean).join('\n\n');
}

async function sha256Bytes(b: Blob): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', await b.arrayBuffer());
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Redacted copies of the images sent as images (only these bytes may leave). */
export async function outboundImages(images: ImageAttachment[]): Promise<OutboundImage[]> {
  const out: OutboundImage[] = [];
  for (const i of images) {
    if (i.mode !== 'image' || !i.red) continue;
    out.push({ mime: i.red.mime, b64: await blobToBase64(i.red.blob), sha256: await sha256Bytes(i.red.blob), leftover: i.red.leftover });
  }
  return out;
}
