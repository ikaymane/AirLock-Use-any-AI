import { answer, box, expect, openChat, send, test } from './cloud';

const REAL = /Salma|Ouazzani|salma\.o|661 ?23|2345 6789/i;
const MESSAGE = 'Write to Salma Ouazzani (salma.ouazzani@exemple.ma, +212 661 23 45 67) about account MA64 0115 1900 0001 2345 6789 0123.';

test('a message leaves sealed and comes back with the real values', async ({ page, cloud }) => {
  cloud.reply = (s) => ['Of course. ', 'Here it is: ', s];
  await openChat(page);
  await send(page, MESSAGE);
  const a = await answer(page);
  expect(cloud.bodies).toHaveLength(1);
  expect(cloud.bodies[0]).not.toMatch(REAL);
  await expect(a).toContainText('Salma Ouazzani');
  await expect(a).toContainText('salma.ouazzani@exemple.ma');
  await expect(a).toContainText('MA64 0115 1900 0001 2345 6789 0123');
  // "what left your device" shows the sealed text: none of the real values
  await page.getByRole('button', { name: /protected$/ }).click();
  const left = page.locator('.cl-sealed');
  await expect(left).toBeVisible();
  expect(await left.innerText()).not.toMatch(REAL);
});

test('nothing leaves while typing', async ({ page, cloud }) => {
  await openChat(page);
  await box(page).pressSequentially(MESSAGE, { delay: 5 });
  await expect(page.locator('.cl-live')).toContainText('will be protected');
  await page.waitForTimeout(800);
  expect(cloud.bodies).toEqual([]);
});

test('the history sent with a later message is sealed too', async ({ page, cloud }) => {
  await openChat(page);
  await send(page, MESSAGE);
  await answer(page);
  await send(page, 'Make it shorter for Salma Ouazzani.');
  await answer(page, 2);
  expect(JSON.parse(cloud.bodies[1]).contents.length).toBeGreaterThan(1);
  expect(cloud.bodies[1]).not.toMatch(REAL);
});

test('a twin cut by bold marks is put back', async ({ page, cloud }) => {
  cloud.reply = (s) => {
    // a fake name can have more than two words ("Mouna El Khatib"): bold all but the first
    const [first, ...rest] = /to (.+?) about/.exec(s)![1].split(' ');
    return `Dear ${first} **${rest.join(' ')}**, hello.`;
  };
  await openChat(page);
  await send(page, 'Write to Salma Ouazzani about lunch.');
  await expect(await answer(page)).toContainText('Dear Salma Ouazzani, hello.');
});

test('an emoji family stays one picture', async ({ page, cloud }) => {
  const family = '\u{1F468}‍\u{1F469}‍\u{1F467} and ❤️';
  cloud.reply = () => `Family: ${family}.`;
  await openChat(page);
  await send(page, 'Send me a family emoji.');
  await expect(await answer(page)).toContainText(family);
});

test('reloading the page keeps the chat, encrypted', async ({ page, cloud }) => {
  await openChat(page);
  await send(page, MESSAGE);
  await answer(page);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toMatch(REAL);
  await page.reload();
  await page.locator('.cl-chat-title').first().click();
  await expect(page.locator('.cl-bubble')).toContainText('Salma Ouazzani');
  expect(cloud.bodies).toHaveLength(1);
});

test.describe('the stop before sending', () => {
  const second = 'Then Ulbett Binith will call back.';

  test.beforeEach(async ({ page, cloud }) => {
    await openChat(page);
    await send(page, 'Meeting with Nadia Binith tomorrow.');
    await answer(page);
    await send(page, second);
    await expect(page.getByRole('alertdialog')).toContainText('Ulbett Binith');
    expect(cloud.bodies).toHaveLength(1);
  });

  test('sends nothing until the user decides', async ({ page, cloud }) => {
    await page.waitForTimeout(500);
    expect(cloud.bodies).toHaveLength(1);
    await expect(box(page)).toHaveValue(second);
  });

  test('"Protect & send" seals both halves', async ({ page, cloud }) => {
    await page.getByRole('button', { name: 'Protect & send' }).click();
    const a = await answer(page, 2);
    expect(cloud.last()).not.toMatch(/Ulbett|Binith/);
    await expect(a).toContainText('Ulbett Binith');
  });

  test('"Edit" goes back to the message', async ({ page, cloud }) => {
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(box(page)).toBeFocused();
    expect(cloud.bodies).toHaveLength(1);
  });

  test('"Send as is" sends the word the user accepted, and still seals the rest', async ({ page, cloud }) => {
    await page.getByRole('button', { name: 'Send as is' }).click();
    await answer(page, 2);
    expect(cloud.last()).toContain('Ulbett');
    expect(cloud.last()).not.toContain('Binith');
  });
});

test.describe('an illness', () => {
  const text = 'What should Salma Ouazzani eat with type 2 diabetes?';

  test('is announced before sending, and swapped', async ({ page, cloud }) => {
    await openChat(page);
    await box(page).fill(text);
    await expect(page.locator('.cl-health')).toContainText('type 2 diabetes');
    await box(page).press('Enter');
    await answer(page);
    expect(cloud.last()).not.toMatch(/diabetes|Salma|Ouazzani/);
  });

  test('"Keep it" sends it as written, in this chat only, after a reload too', async ({ page, cloud }) => {
    await openChat(page);
    await box(page).fill(text);
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(page.locator('.cl-health')).toContainText('will be sent as written');
    await expect(box(page)).toBeFocused();
    await box(page).press('Enter');
    await answer(page);
    expect(cloud.last()).toContain('type 2 diabetes');
    expect(cloud.last()).not.toMatch(/Salma|Ouazzani/);

    await page.reload();
    await page.locator('.cl-chat-title').first().click();
    await expect(page.locator('.cl-bubble')).toBeVisible(); // opening a chat empties the composer
    await box(page).fill('More about type 2 diabetes.');
    await expect(page.getByRole('button', { name: 'Swap again' })).toBeVisible();

    await page.locator('.cl-new').click();
    await box(page).fill(text);
    await expect(page.getByRole('button', { name: 'Keep it' })).toBeVisible();
  });

  test('"Swap again" takes the choice back', async ({ page, cloud }) => {
    await openChat(page);
    await box(page).fill(text);
    await page.getByRole('button', { name: 'Keep it' }).click();
    await page.getByRole('button', { name: 'Swap again' }).click();
    await expect(page.getByRole('button', { name: 'Keep it' })).toBeVisible();
    await box(page).press('Enter');
    await answer(page);
    expect(cloud.last()).not.toContain('diabetes');
  });

  test('a message without one says nothing', async ({ page }) => {
    await openChat(page);
    await box(page).fill('Write to Salma Ouazzani about lunch.');
    await expect(page.locator('.cl-live')).toContainText('will be protected');
    await expect(page.locator('.cl-health')).toHaveCount(0);
  });
});

test('an error from the cloud is shown, and trying again works', async ({ page, cloud }) => {
  cloud.status = 400;
  await openChat(page);
  await send(page, 'Hello to Salma Ouazzani.');
  await expect(page.locator('.cl-error')).toBeVisible();
  cloud.status = 200;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(await answer(page)).toContainText('Salma Ouazzani');
});
