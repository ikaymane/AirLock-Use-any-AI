// Adapter registry: hostname -> site adapter.
import { chatgptAdapter } from './chatgpt';
import { claudeAdapter } from './claude';
import { geminiAdapter } from './gemini';
import { idAfter, type SiteAdapter } from './types';

export * from './types';
export { chatgptAdapter, claudeAdapter, geminiAdapter };

export const ADAPTERS: readonly SiteAdapter[] = [chatgptAdapter, claudeAdapter, geminiAdapter];

/** The local mock chat page used by the end-to-end test (only ever matched in test builds). */
export const mockAdapter: SiteAdapter = {
  ...chatgptAdapter,
  id: 'mock',
  label: 'Mock chat',
  hosts: ['127.0.0.1', 'localhost'],
  conversationId: (p) => idAfter(p, 'c'),
};

/** Exact host or subdomain, case-insensitive. Ports ignored. */
export function resolveSite(hostname: string, extra: readonly SiteAdapter[] = []): SiteAdapter | undefined {
  const host = hostname.split(':')[0].trim().toLowerCase();
  if (!host) return undefined;
  return [...ADAPTERS, ...extra].find((a) => a.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
}
