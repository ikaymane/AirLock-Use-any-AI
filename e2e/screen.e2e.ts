import { answer, box, expect, fits, openChat, send, test } from './cloud';

test.describe('on a 375 px phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  for (const path of ['/', '/#/app', '/#/chat'])
    test(`${path} fits`, async ({ page, cloud }) => {
      await page.goto(path);
      await expect(page.getByRole('button').first()).toBeVisible();
      await page.waitForTimeout(600);
      await fits(page);
      expect(cloud.bodies).toEqual([]);
    });

  test('a conversation, the illness notice, the stop and the menu fit', async ({ page, cloud }) => {
    await openChat(page);
    await box(page).fill('What should Salma Ouazzani eat with type 2 diabetes?');
    await expect(page.locator('.cl-health')).toBeVisible();
    await fits(page);
    await box(page).press('Enter');
    await answer(page);
    await fits(page);
    await send(page, 'Meeting with Nadia Binith tomorrow.');
    await answer(page, 2);
    await send(page, 'Then Ulbett Binith will call back.');
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await fits(page);
    await page.getByRole('button', { name: 'Protect & send' }).tap();
    await answer(page, 3);
    expect(cloud.last()).not.toMatch(/Ulbett|Binith/);
    await page.getByRole('button', { name: 'Open chats' }).tap();
    await expect(page.locator('.cl-side.open')).toBeVisible();
    await page.locator('.cl-foot-btn.danger').tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await fits(page);
  });

  test('the policy editor with a refused pattern fits', async ({ page }) => {
    await page.goto('/#/app');
    await page.locator('.nav').getByRole('button', { name: /policy/i }).tap();
    await page.locator('textarea').last().fill(`(?=${'x'.repeat(80)})`);
    await expect(page.getByRole('alert')).toBeVisible();
    await fits(page);
  });
});

test.describe('with the keyboard alone', () => {
  test('write, keep an illness, send, answer the stop', async ({ page, cloud }) => {
    await openChat(page);
    await box(page).focus();
    await page.keyboard.type('What to eat with type 2 diabetes?');
    const keep = page.getByRole('button', { name: 'Keep it' });
    await expect(keep).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(keep).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(box(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await answer(page);
    expect(cloud.last()).toContain('type 2 diabetes');
    await page.keyboard.type('Meeting with Nadia Binith tomorrow.');
    await page.keyboard.press('Enter');
    await answer(page, 2);
    await page.keyboard.type('Then Ulbett Binith will call back.');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Protect & send' })).toBeFocused();
    await page.keyboard.press('Enter');
    await answer(page, 3);
    expect(cloud.last()).not.toMatch(/Ulbett|Binith/);
  });

  test('Shift+Enter is a new line, Escape stops an answer, Ctrl+Shift+O opens a new chat', async ({ page, cloud }) => {
    cloud.delay = 4000;
    await openChat(page);
    await box(page).focus();
    await page.keyboard.type('Hello');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('there');
    await expect(box(page)).toHaveValue('Hello\nthere');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Stop generating' })).toHaveCount(0);
    await page.keyboard.press('Control+Shift+O');
    await expect(page.locator('.cl-empty')).toBeVisible();
    await expect(box(page)).toBeFocused();
  });

  test('"Forget everything" opens on Cancel and Escape closes it', async ({ page }) => {
    await openChat(page);
    await page.locator('.cl-foot-btn.danger').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
