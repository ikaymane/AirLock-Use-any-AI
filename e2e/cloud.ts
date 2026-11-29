// The cloud, answered here. Every body the page tries to send is kept, and anything that is not the mocked Gemini
// call is refused and reported: a test fails if the page talks to anyone else.
import { expect, test as base, type Page } from '@playwright/test';

export interface Cloud {
  /** Raw body of every request to Gemini, oldest first. */
  bodies: string[];
  /** The sealed text of the last message sent. */
  last(): string;
  /** What Gemini answers, from the sealed text (default: repeats it). Pieces arrive as separate stream events. */
  reply: (sealed: string) => string | string[];
  /** Milliseconds before the answer. */
  delay: number;
  /** HTTP status of the answer. */
  status: number;
  /** Requests to anyone else, refused. */
  others: string[];
}

const event = (text: string, last: boolean) =>
  `data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text }] }, ...(last ? { finishReason: 'STOP' } : {}) }] })}\r\n\r\n`;

/** The text of the last message in a Gemini request, decoded: JSON escapes cannot hide a value from the checks. */
const textOf = (body: string): string => {
  const { contents } = JSON.parse(body) as { contents: { parts: { text?: string }[] }[] };
  return (contents.at(-1)?.parts ?? []).map((p) => p.text ?? '').join('\n');
};

export const test = base.extend<{ cloud: Cloud; problems: string[] }>({
  cloud: async ({ context }, use) => {
    const cloud: Cloud = { bodies: [], last: () => textOf(cloud.bodies.at(-1) ?? '{"contents":[]}'), reply: (s) => s, delay: 0, status: 200, others: [] };
    await context.route(
      (u) => u.hostname !== 'localhost',
      async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.hostname !== 'firebasevertexai.googleapis.com' || !/:(?:streamGenerateContent|generateContent)$/.test(url.pathname)) {
          cloud.others.push(req.url());
          return route.abort();
        }
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        const body = req.postData() ?? '';
        cloud.bodies.push(body);
        if (cloud.delay) await new Promise((r) => setTimeout(r, cloud.delay));
        if (cloud.status !== 200) return route.fulfill({ status: cloud.status, headers, json: { error: { code: cloud.status, message: 'mock' } } }).catch(() => {});
        const pieces = [cloud.reply(textOf(body))].flat();
        // the page may have gone away or stopped meanwhile
        await route.fulfill({ status: 200, headers: { ...headers, 'content-type': 'text/event-stream' }, body: pieces.map((t, i) => event(t, i === pieces.length - 1)).join('') }).catch(() => {});
      },
    );
    await use(cloud);
    expect(cloud.others, 'requests to anyone but Gemini').toEqual([]);
  },
  /** Errors in the page: none is allowed. */
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(String(e)));
      await use(problems);
      expect(problems, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const openChat = async (page: Page) => {
  await page.goto('/#/chat');
  await expect(box(page)).toBeEnabled();
};
export const box = (page: Page) => page.getByRole('textbox', { name: 'Message' });
export const send = async (page: Page, text: string) => {
  await box(page).fill(text);
  await box(page).press('Enter');
};
/** The last answer, once it is complete. */
export const answer = async (page: Page, n = 1) => {
  await expect(page.locator('.cl-ai')).toHaveCount(n);
  await expect(page.locator('.cl-ai').last().getByRole('button', { name: 'Copy answer' })).toBeVisible();
  return page.locator('.cl-ai').last();
};
/** No part of the page is wider than the screen. */
export const fits = async (page: Page) => {
  const over = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w) return `page ${document.documentElement.scrollWidth} > ${w}`;
    const shows = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    // what a finger must reach: buttons and fields, unless a parent scrolls or hides them
    for (const e of document.querySelectorAll('button, textarea, input:not([type=file])')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !shows(e) || e.closest('[inert]')) continue;
      let p: Element | null = e.parentElement;
      while (p && getComputedStyle(p).overflowX === 'visible') p = p.parentElement;
      if ((!p || p === document.body || p === document.documentElement) && r.right > w + 1) return `${e.outerHTML.slice(0, 120)} ends at ${r.right}`;
    }
    return '';
  });
  expect(over).toBe('');
};
