// Privacy receipt: an integrity record of exactly what left the device.
// - Each receipt includes the hash of the previous one (a chain), so a deleted or reordered
//   receipt shows up.
// - Each receipt is SIGNED (ECDSA P-256) with a non-extractable device key. Recomputing the
//   SHA-256 chain after editing a receipt is easy; forging the signature without the key is not.
// - A security team pins the signer fingerprint (keyId) and compares `outboundSha256` with
//   their proxy/network logs. Shipping receipt hashes to an external log closes the last gap
//   (an attacker who fully controls the device itself).
import type { Receipt } from '../types';
import { verifySignature, type Signer } from './secureStore';

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const digestOf = (r: Omit<Receipt, 'hash' | 'sig'>) => sha256(JSON.stringify({ ...r, hash: undefined }));

export async function sealReceipt(r: Omit<Receipt, 'hash' | 'sig' | 'keyId'>, signer?: Signer): Promise<Receipt> {
  const base = { ...r, keyId: signer?.keyId };
  const hash = await digestOf(base);
  const sig = signer ? await signer.sign(hash) : undefined;
  return { ...base, hash, sig };
}

export type ChainCheck = { ok: true; signed: number } | { ok: false; index: number; reason: string };

/**
 * Verify order, hashes, payload digests and (when a trusted public key is given) signatures.
 * With a trusted key, an unsigned or foreign-signed receipt fails: stripping signatures is not a bypass.
 */
export async function checkChain(receipts: Receipt[], trusted?: { keyId: string; publicJwk: JsonWebKey }): Promise<ChainCheck> {
  let prev = 'genesis';
  let signed = 0;
  for (const [i, r] of receipts.entries()) {
    if (r.prevHash !== prev) return { ok: false, index: i, reason: 'chain broken (a receipt was removed or reordered)' };
    const { hash, sig, ...rest } = r;
    if ((await digestOf(rest)) !== hash) return { ok: false, index: i, reason: 'receipt content was edited' };
    if ((await sha256(r.outboundPayload)) !== r.outboundSha256) return { ok: false, index: i, reason: 'outbound text does not match its SHA-256' };
    if (trusted) {
      if (!sig || r.keyId !== trusted.keyId) return { ok: false, index: i, reason: 'not signed by this device' };
      if (!(await verifySignature(trusted.publicJwk, hash, sig))) return { ok: false, index: i, reason: 'signature invalid (forged or edited)' };
      signed++;
    }
    prev = hash;
  }
  return { ok: true, signed };
}

/** Back-compatible boolean form. */
export async function verifyChain(receipts: Receipt[], trusted?: { keyId: string; publicJwk: JsonWebKey }): Promise<boolean> {
  return (await checkChain(receipts, trusted)).ok;
}
