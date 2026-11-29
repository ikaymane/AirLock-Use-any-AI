// One message, end to end, fail closed:
//   prepare (detect + seal + gate, on this device) -> blocked? stop -> send SEALED text -> answer.
// Any error before the site gets the text means nothing was sent, and the user is told so.
import type { AirlockSession, Settings } from '../../../src/core/pipeline';
import type { AnswerFlag, EntityType, Prepared } from '../../../src/types';

export type Manual = { start: number; end: number; type: EntityType };
export type Fake = { real: string; fake: string; type: EntityType };

export type FlowResult =
  | { status: 'error'; error: string; sent: boolean }
  | { status: 'blocked'; reason: string; hits: { value: string; type: EntityType }[]; manual: Manual[]; fixable: boolean }
  | { status: 'done' | 'stopped'; sealed: string; answerSealed: string; flags: AnswerFlag[]; fakes: Fake[] };

export const STOPPED_UNSENT = 'Stopped. Nothing was sent.';
export const STOPPED_SENT = 'Stopped. The site had already received the protected message (fakes only).';
export const CHECK_FAILED ='Airlock could not check this message on this device, so nothing was sent.';

/** Every place a gate hit appears in the input, as manual spans: "Protect & send" seals them. */
export function hitSpans(input: string, hits: { value: string; type: EntityType }[]): Manual[] {
  const out: Manual[] = [];
  const low = input.toLowerCase();
  for (const h of hits) {
    const v = h.value.toLowerCase();
    if (v.length < 2) continue;
    for (let i = low.indexOf(v); i !== -1; i = low.indexOf(v, i + v.length)) out.push({ start: i, end: i + v.length, type: h.type });
  }
  return out;
}

export function fakesOf(p: Prepared, s: AirlockSession): Fake[] {
  const seen = new Map<string, Fake>();
  for (const sp of p.spans) {
    const e = s.vault.lookup(sp.value, sp.type);
    if (e && !seen.has(e.fake)) seen.set(e.fake, { real: e.real, fake: e.fake, type: e.type });
  }
  return [...seen.values()];
}

export async function sendProtected(
  s: AirlockSession,
  prompt: string,
  settings: Settings,
  manual: Manual[],
  hooks: { onSealed?: (sealed: string, fakes: Fake[]) => void; onText?: (sealedSoFar: string) => void; signal?: AbortSignal } = {},
): Promise<FlowResult> {
  let p: Prepared;
  try {
    p = await s.prepare(prompt, settings, manual);
  } catch {
    return { status: 'error', error: CHECK_FAILED, sent: false };
  }
  if (!p.gate.passed) {
    const failed = p.gate.checks.find((c) => !c.passed);
    const hits = (p.gate.hits ?? []).map((h) => ({ value: h.value, type: h.type }));
    const extra = hitSpans(prompt, hits);
    return { status: 'blocked', reason: failed ? `${failed.name}: ${failed.detail}` : 'Something sensitive would leave.', hits, manual: [...manual, ...extra], fixable: extra.length > 0 };
  }
  // Stop pressed while checking: nothing leaves, and no receipt claims it did
  if (hooks.signal?.aborted) return { status: 'error', error: STOPPED_UNSENT, sent: false };
  const fakes = fakesOf(p, s);
  hooks.onSealed?.(p.sealed, fakes);
  let sent = false;
  try {
    const r = await s.send(p, {
      signal: hooks.signal,
      onText: (soFar) => {
        sent = true;
        hooks.onText?.(soFar);
      },
    });
    if (r.status === 'done' || r.status === 'stopped') return { status: r.status, sealed: p.sealed, answerSealed: r.answerSealed, flags: r.flags, fakes };
    return { status: 'error', error: r.status === 'blocked' ? 'Blocked before sending: nothing left this device.' : "You're offline. Nothing was sent.", sent: false };
  } catch (e) {
    const msg = (e as Error)?.message || 'Something went wrong.';
    const left = sent || (e as { sent?: boolean })?.sent === true;
    if ((e as Error)?.name === 'AbortError') return left ? { status: 'error', error: STOPPED_SENT, sent: true } : { status: 'error', error: STOPPED_UNSENT, sent: false };
    if (left) return { status: 'error', error: `The answer could not be read: ${msg}`, sent: true };
    return { status: 'error', error: /nothing was sent/i.test(msg) ? msg : `${msg} Nothing was sent.`, sent: false };
  }
}
