// Streaming send: the gate still decides, only sealed text is streamed, the user never sees a
// placeholder, and a broken stream leaves the conversation clean.
import { describe, expect, it, vi } from 'vitest';
import { AirlockSession, type CloudPort } from './pipeline';

const TEXT = 'Draft a reply to Julien Moreau (julien.moreau@example.net) about his arrêt maladie until 15 mars 2026.';

function streamingCloud(opts: { failAfter?: number } = {}) {
  const calls: string[] = [];
  const cloud: CloudPort = {
    configured: () => true,
    model: 'mock',
    chat: async () => {
      throw new Error('non-streaming path must not be used');
    },
    stream: async (_h, sealed, onText, signal) => {
      calls.push(sealed);
      const answer = `Bonjour, voici une réponse. ${sealed} Cordialement.`;
      let soFar = '';
      for (let i = 0; i < answer.length; i += 5) {
        if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        if (opts.failAfter !== undefined && i >= opts.failAfter) throw new Error('network down');
        soFar = answer.slice(0, i + 5);
        onText(soFar);
      }
      return { text: answer, source: 'in_cloud' };
    },
  };
  return { cloud, calls };
}

describe('AirlockSession.send with streaming', () => {
  it('streams sealed text only and never shows a fake', async () => {
    const { cloud, calls } = streamingCloud();
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(TEXT, { useNano: false, policy: null });
    const shown: string[] = [];
    const r = await s.send(p, { onText: (sealedSoFar) => shown.push(s.vault.restoreStreaming(sealedSoFar, false)) });
    expect(r.status).toBe('done');
    expect(calls).toEqual([p.sealed]);
    for (const real of ['Julien Moreau', 'julien.moreau@example.net', 'arrêt maladie', '15 mars 2026']) expect(calls[0]).not.toContain(real);
    const fakes = s.vault.allFakes();
    for (const t of shown) for (const f of fakes) expect(t).not.toContain(f);
    if (r.status === 'done') {
      for (const t of shown) expect(r.answer.startsWith(t)).toBe(true);
      expect(r.answer).toContain('Julien Moreau');
      expect(r.receipt.outboundPayload).toBe(p.sealed);
    }
    expect(s.history).toHaveLength(2);
  });

  it('a blocked gate never reaches the cloud', async () => {
    const { cloud, calls } = streamingCloud();
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(TEXT, { useNano: false, policy: null });
    const r = await s.send({ ...p, gate: { ...p.gate, passed: false } }, { onText: vi.fn() });
    expect(r.status).toBe('blocked');
    expect(calls).toEqual([]);
  });

  it('a stream that breaks mid-answer rejects, keeps history clean, but still records what left', async () => {
    const { cloud } = streamingCloud({ failAfter: 20 });
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(TEXT, { useNano: false, policy: null });
    await expect(s.send(p, { onText: () => {} })).rejects.toThrow('network down');
    expect(s.history).toHaveLength(0);
    expect(s.receipts).toHaveLength(1);
    expect(s.receipts[0].status).toBe('failed');
    expect(s.receipts[0].outboundPayload).toBe(p.sealed);
  });

  it('Stop keeps the partial answer (restored), records the turn and a "stopped" receipt', async () => {
    const { cloud } = streamingCloud();
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(TEXT, { useNano: false, policy: null });
    const ac = new AbortController();
    let n = 0;
    const r = await s.send(p, { onText: () => void (++n === 8 && ac.abort()), signal: ac.signal });
    expect(r.status).toBe('stopped');
    if (r.status === 'stopped') {
      expect(r.answer.length).toBeGreaterThan(0);
      for (const f of s.vault.allFakes()) expect(r.answer).not.toContain(f);
    }
    expect(s.history).toHaveLength(2);
    expect(s.receipts.map((x) => x.status)).toEqual(['stopped']);
  });

  it('a disposed session never writes again', async () => {
    const { cloud } = streamingCloud();
    const s = new AirlockSession(cloud, false);
    s.dispose();
    s.saveNow(); // no throw, no-op
    expect(s.history).toHaveLength(0);
  });
});
