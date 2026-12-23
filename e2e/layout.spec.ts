import type { Page } from '@playwright/test';
import { expect, test } from './support/app.js';

/** Nothing may stick out sideways: that is how routine cards once broke the home screen. */
async function fits(page: Page, screen: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, `${screen} scrolls sideways`).toBe(0);
}

for (const [device, width, height] of [['small phone', 320, 568], ['phone', 390, 844], ['desktop', 1280, 800]] as const) {
  test(`every screen fits on a ${device}`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await fits(page, 'connect');
    await app.connect();
    await fits(page, 'home');
    await page.getByRole('button', { name: 'Settings' }).click();
    await fits(page, 'settings');
    await expect(page.getByRole('radio', { name: 'Highest' })).toBeInViewport();
    await page.getByRole('button', { name: 'Back' }).click();
    await app.startRoutine('A very long routine name');
    await app.type('done', /set 1/);
    await fits(page, 'workout');
    for (const c of [app.mic, page.getByLabel('Type a set'), page.locator('.last-rpe'), page.getByRole('button', { name: 'Finish', exact: true })]) await expect(c).toBeInViewport({ ratio: 1 });
    await app.done.first().click();
    await fits(page, 'set editor');
    await page.evaluate(() => window.scrollTo(0, 9999));
    await app.finish();
    await expect(page.getByText('Duration'), 'review starts at the top').toBeInViewport();
    await fits(page, 'review');
    await expect(page.getByRole('button', { name: 'Save to Hevy' })).toBeInViewport({ ratio: 1 });
  });
}
