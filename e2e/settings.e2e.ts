import type { Page } from '@playwright/test';
import { answer, box, expect, openChat, send, test } from './cloud';

const openPolicy = async (page: Page) => {
  await page.goto('/#/app');
  await page.locator('.nav').getByRole('button', { name: /policy/i }).click();
  await expect(page.getByRole('button', { name: /Save policy/ })).toBeVisible();
};
const forget = async (page: Page) => {
  await page.locator('.cl-foot-btn.danger').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Forget everything' }).click();
  await expect(page.getByText('Everything was forgotten')).toBeVisible();
};

test('ChatLock uses no policy until one is saved, then uses it', async ({ page, cloud }) => {
  await openChat(page);
  await send(page, 'Plan the week for Project Falcon.');
  await answer(page);
  expect(cloud.last()).toContain('Project Falcon');

  await openPolicy(page);
  await page.getByRole('button', { name: /Save policy/ }).click(); // the demo pack, now chosen
  await openChat(page);
  await send(page, 'Plan the week for Project Falcon.');
  await answer(page);
  expect(cloud.last()).not.toContain('Falcon');
});

test('the policy editor says which pattern cannot run and does not save it; a slow one runs fast', async ({ page, cloud }) => {
  await openPolicy(page);
  const patterns = page.locator('textarea').last();
  await patterns.fill('(?=secret)x');
  await expect(page.getByRole('alert')).toContainText('look-ahead');
  await expect(page.getByRole('button', { name: /Save policy/ })).toBeDisabled();
  await patterns.fill('(a+)+$\nAC-\\d{4}');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: /Save policy/ }).click();

  await openChat(page);
  const t = Date.now();
  await send(page, `${'a'.repeat(60)}! and AC-4821.`);
  await answer(page);
  expect(Date.now() - t).toBeLessThan(8000); // the browser's own engine does not finish on this
  expect(cloud.last()).not.toContain('AC-4821');
});

test('"Forget everything" takes the chats, the dashboard session and the policy', async ({ page, cloud }) => {
  await openPolicy(page);
  await page.locator('textarea').first().fill('Client Zedoran');
  await page.getByRole('button', { name: /Save policy/ }).click();
  await openChat(page);
  await send(page, 'Write to Salma Ouazzani about Client Zedoran.');
  await answer(page);
  expect(cloud.last()).not.toMatch(/Zedoran|Salma/);

  await forget(page);
  await expect(page.locator('.cl-chat-title')).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toMatch(/Zedoran|Salma|Ouazzani|airlock\.session|airlock\.policy|airlock\.chat\./);
  await page.reload();
  await expect(box(page)).toBeEnabled();
  await expect(page.locator('.cl-chat-title')).toHaveCount(0);
});

test('"Forget everything" reaches the dashboard open in another tab', async ({ page, context, cloud }) => {
  await openPolicy(page);
  await page.locator('textarea').first().fill('Client Zedoran');
  await page.getByRole('button', { name: /Save policy/ }).click();
  await page.locator('.nav button').first().click();
  await page.locator('textarea').first().fill('Salma Ouazzani works for Client Zedoran.');

  const chat = await context.newPage();
  await openChat(chat);
  await send(chat, 'Hello to Salma Ouazzani.');
  await answer(chat);
  await forget(chat);

  await expect(page.locator('textarea').first()).not.toHaveValue(/Salma/);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(/Zedoran/);
  expect(cloud.bodies).toHaveLength(1);
});
