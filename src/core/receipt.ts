// Privacy receipt: an integrity record of exactly what left the device.
// Each receipt includes the hash of the previous one, so edits to the local log show up.
// A security team can compare `outboundSha256` against their proxy/network logs.
import type { Receipt } from '../types';

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sealReceipt(r: Omit<Receipt, 'hash'>): Promise<Receipt> {
  const hash = await sha256(JSON.stringify({ ...r, hash: undefined }));
  return { ...r, hash };
}

export async function verifyChain(receipts: Receipt[]): Promise<boolean> {
  let prev = 'genesis';
  for (const r of receipts) {
    if (r.prevHash !== prev) return false;
    const { hash, ...rest } = r;
    if ((await sha256(JSON.stringify({ ...rest, hash: undefined }))) !== hash) return false;
    if ((await sha256(r.outboundPayload)) !== r.outboundSha256) return false;
    prev = hash;
  }
  return true;
}
