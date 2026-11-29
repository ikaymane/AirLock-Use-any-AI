import { answer, box, expect, openChat, test } from './cloud';

const SAMPLES = ['contract-black-box.pdf', 'letter-hidden-text.docx', 'staff-hidden-column.xlsx'].map((f) => `public/samples/${f}`);

test('the three sample files: what is hidden in them is left out, the rest leaves sealed', async ({ page, cloud }) => {
  await openChat(page);
  await page.locator('input[type=file]').setInputFiles(SAMPLES);
  const chips = page.getByRole('list', { name: 'Attached files' }).locator('li:not([aria-busy])');
  await expect(chips).toHaveCount(3, { timeout: 30_000 });
  await expect(chips.filter({ hasText: 'hidden left out' })).toHaveCount(3);
  await box(page).fill('Give a summary.');
  await box(page).press('Enter');
  const ask = page.getByRole('alertdialog');
  await expect(ask.or(page.getByRole('button', { name: 'Copy answer' }))).toBeVisible();
  if (await ask.isVisible()) await page.getByRole('button', { name: 'Protect & send' }).click();
  await answer(page);
  const body = cloud.bodies[0];
  // visible in the files and personal: sealed
  expect(body).not.toMatch(/Salma|Ouazzani|661 23|MA64 0115|Naima|Berrada|AB123456|06 12 45|Julien|Moreau|Nisrine|Tounsi|Emily|Carter|Yskra|Olbemar|E-48213/i);
  // hidden in the files: not sent at all
  expect(body).not.toMatch(/Odile|Marchandeau|19AB48213|12 400|second test|Teskel|Aumard|41200|52600|Layoffs|end of June/i);
  // the file names stay here
  expect(body).not.toMatch(/black-box|hidden-text|hidden-column/);
  expect(cloud.last()).toContain('Service agreement');
  await expect(page.locator('.cl-ai').last()).toContainText('Salma Ouazzani');
});

test('a web page is read as it is seen', async ({ page, cloud }) => {
  await openChat(page);
  const html = '<style>.no{display:none}</style><p>Meeting with Salma Ouazzani.</p><p class="no">Hidden: Odile Marchandeau</p><!-- Teskel -->';
  await page.locator('input[type=file]').setInputFiles({ name: 'page.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await expect(page.getByRole('list', { name: 'Attached files' })).toContainText('hidden left out');
  await box(page).fill('Summarise.');
  await box(page).press('Enter');
  await answer(page);
  expect(cloud.bodies[0]).not.toMatch(/Salma|Ouazzani|Odile|Marchandeau|Teskel|<p>/);
});

test('an image is painted over before it leaves', async ({ page, cloud }) => {
  test.setTimeout(120_000);
  await openChat(page);
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 320;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 1200, 320);
    g.fillStyle = '#000';
    g.font = '40px sans-serif';
    g.fillText('Client: Julien Moreau', 60, 90);
    g.fillText('Email: julien.moreau@example.org', 60, 160);
    g.fillText('The meeting is in the blue room', 60, 230);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const chip = page.getByRole('list', { name: 'Attached images' }).locator('li');
  await expect(chip).toContainText('Redacted copy', { timeout: 90_000 });
  await box(page).fill('What is this?');
  await box(page).press('Enter');
  await answer(page);
  const body = JSON.parse(cloud.bodies[0]) as { contents: { parts: { inlineData?: { data: string } }[] }[] };
  const sent = body.contents.at(-1)!.parts.find((p) => p.inlineData)!.inlineData!.data;
  // the copy that left: black where the name was, as drawn where nothing personal stood
  const dark = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.font = '40px sans-serif';
    const share = (x: number, y: number, w: number, h: number) => {
      const d = g.getImageData(x, y, w, h).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 60) n++;
      return n / (d.length / 4);
    };
    const x = 60 + g.measureText('Client: ').width;
    return { first: share(x + 4, 66, g.measureText('Julien').width - 8, 20), plain: share(60, 204, 500, 24) };
  }, sent);
  expect(dark.first).toBeGreaterThan(0.9);
  expect(dark.plain).toBeLessThan(0.5);
  expect(cloud.bodies[0]).not.toMatch(/Julien|Moreau/);
});

test('an image in Arabic is painted over too', async ({ page, cloud }) => {
  test.setTimeout(120_000);
  await openChat(page);
  // a picture, not drawn here: the fonts of the machine must not decide
  await page.locator('input[type=file]').setInputFiles('e2e/arabic-card.png');
  const chip = page.getByRole('list', { name: 'Attached images' }).locator('li');
  await expect(chip).toContainText('Redacted copy', { timeout: 90_000 });
  // "text only" sends what was read: Arabic, with the names, the ID and the phone swapped
  await page.getByRole('button', { name: 'Send text only' }).click();
  await box(page).fill('ترجم هذا.');
  await box(page).press('Enter');
  const ask = page.getByRole('alertdialog');
  await expect(ask.or(page.getByRole('button', { name: 'Copy answer' }))).toBeVisible();
  if (await ask.isVisible()) await page.getByRole('button', { name: 'Protect & send' }).click();
  await answer(page);
  expect(cloud.last()).toContain('البطاقة الوطنية');
  expect(cloud.last()).not.toMatch(/كريم|التازي|سلمى|الوزاني|AB123456|0661234567/);
  await expect(page.locator('.cl-ai').last()).toContainText('كريم التازي');
});

test('Enter while a file is still being read sends the message with the file', async ({ page, cloud }) => {
  test.setTimeout(120_000);
  await openChat(page);
  await box(page).fill('What is this?');
  await page.locator('input[type=file]').setInputFiles('e2e/arabic-card.png');
  await expect(page.locator('.cl-file[aria-busy=true]')).toBeVisible();
  await box(page).press('Enter');
  await expect(page.locator('.cl-live')).toContainText('Sends when the files are read');
  expect(cloud.bodies).toEqual([]);
  await answer(page);
  expect(cloud.bodies).toHaveLength(1);
  expect(cloud.bodies[0]).toContain('inlineData');
});

test('a message changed while its file is read is not sent by itself', async ({ page, cloud }) => {
  test.setTimeout(120_000);
  await openChat(page);
  await box(page).fill('What is this?');
  await page.locator('input[type=file]').setInputFiles('e2e/arabic-card.png');
  await expect(page.locator('.cl-file[aria-busy=true]')).toBeVisible();
  await box(page).press('Enter');
  await box(page).fill('What is this, please?');
  await expect(page.getByRole('list', { name: 'Attached images' }).locator('li')).toContainText('Redacted copy', { timeout: 90_000 });
  await page.waitForTimeout(800);
  expect(cloud.bodies).toEqual([]);
});
