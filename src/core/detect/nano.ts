// Gemini Nano entity extraction, through Firebase AI Logic in ONLY_ON_DEVICE mode.
// Raw text only ever goes to this on-device model. If Nano is missing, slow or
// still downloading, we return [] and the rules tier carries on. Never the cloud.
import type { EntityType, Span } from '../../types';
import { localGenerate } from '../../ai/models';

const SCHEMA = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['PERSON', 'ORG', 'ADDRESS', 'NATIONAL_ID', 'EMAIL', 'PHONE', 'IBAN', 'SECRET', 'OTHER'] },
          text: { type: 'string' },
        },
        required: ['type', 'text'],
      },
    },
  },
  required: ['entities'],
};

const PROMPT = (chunk: string, ignore: string[]) => `You are a data-protection scanner running on the user's device.
List every piece of personal or confidential information in the TEXT: people's names (any language or script, including Arabic and Darija), companies/clients, street addresses, ID numbers, emails, phone numbers, bank accounts, passwords or keys.
Copy each item EXACTLY as written in the text. Do not invent items. Return an empty list if there is nothing.
${ignore.length ? `Ignore these placeholder values: ${ignore.slice(0, 60).join(', ')}\n` : ''}
TEXT:
"""
${chunk}
"""`;

const CHUNK = 4000; // characters; Nano's context is ~9k tokens

export async function detectNano(text: string, opts: { ignore?: string[]; timeoutMs?: number } = {}): Promise<Span[] | null> {
  const ignore = opts.ignore ?? [];
  const out: Span[] = [];
  try {
    for (let off = 0; off < text.length; off += CHUNK) {
      const chunk = text.slice(off, off + CHUNK);
      const raw = await localGenerate(PROMPT(chunk, ignore), SCHEMA, opts.timeoutMs ?? 8000);
      const parsed = JSON.parse(raw) as { entities?: { type: string; text: string }[] };
      for (const e of parsed.entities ?? []) {
        const t = (e.text ?? '').trim();
        if (t.length < 2 || ignore.some((i) => i.toLowerCase() === t.toLowerCase())) continue;
        const type = (e.type === 'OTHER' ? 'ORG' : e.type) as EntityType;
        for (const pos of findAll(chunk, t)) out.push({ start: off + pos, end: off + pos + t.length, type, value: chunk.substr(pos, t.length), source: 'nano', confidence: 0.75 });
      }
    }
    return out;
  } catch (err) {
    console.info('[airlock] Nano tier unavailable, rules tier only:', (err as Error).message);
    return null;
  }
}

function findAll(hay: string, needle: string): number[] {
  const res: number[] = [];
  const h = hay.toLowerCase();
  const n = needle.toLowerCase();
  for (let i = h.indexOf(n); i !== -1; i = h.indexOf(n, i + 1)) res.push(i);
  return res;
}
