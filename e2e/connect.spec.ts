import { expect, test } from './support/app.js';

test('connect Hevy, see routines, disconnect', async ({ app, page }) => {
  await app.connect();
  await expect(page).toHaveURL('/');
  await expect(page.getByText(app.user)).toBeVisible();
  await expect(page.getByRole('button', { name: /Drop In.*5 exercises/ })).toBeVisible();
  // The tokens are never readable by page scripts.
  expect(await page.evaluate(() => document.cookie)).toBe('');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Disconnect Hevy' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByRole('link', { name: 'Connect Hevy' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Connect Hevy' })).toBeVisible();
});

test('declining access explains why it is needed', async ({ app, page }) => {
  await app.consent('deny');
  await page.goto('/');
  await page.getByRole('link', { name: 'Connect Hevy' }).click();
  await expect(page.getByRole('alert')).toContainText('You declined access');
});

test('a forged login answer is rejected', async ({ app, page }) => {
  await app.consent('wrong-state');
  await page.goto('/');
  await page.getByRole('link', { name: 'Connect Hevy' }).click();
  await expect(page.getByRole('alert')).toContainText('expired');
  await page.reload();
  await expect(page.getByRole('link', { name: 'Connect Hevy' })).toBeVisible();
});

test('expiring tokens: single-use refresh tokens are never used twice', async ({ app, page }) => {
  await app.hevy({ ttl: 1 }); // every call has to refresh first
  await app.connect(); // loads profile, 3 pages of exercises and the routines at once
  await expect(page.getByRole('button', { name: /Drop In/ })).toBeVisible();
  await app.startEmpty();
  await app.type('bench press 60 kilos 10 reps', /Bench Press: 60 kg/);
  await app.finish();
  await app.save();
  const h = await app.hevy();
  expect(h.refreshes).toBeGreaterThanOrEqual(5);
  expect(h.reusedRefreshToken).toBe(false);
});

test('privacy policy and terms are one tap away, before connecting', async ({ page }) => {
  for (const [link, title] of [['Privacy', 'Privacy policy'], ['Terms', 'Terms of use']]) {
    await page.goto('/');
    await page.getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.getByRole('link', { name: /RepEcho/ }).first().click();
    await expect(page.getByRole('link', { name: 'Connect Hevy' })).toBeVisible();
  }
});
