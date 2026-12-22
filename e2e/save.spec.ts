import { expect, test } from './support/app.js';

test.beforeEach(async ({ app }) => {
  await app.connect();
  await app.startEmpty();
  await app.type('bench press 60 kilos 10 reps', /set 1$/);
});

test('edit on the review screen: title, notes, private, numbers', async ({ app, page }) => {
  await app.finish();
  await page.getByLabel('Title').fill('Evening push');
  await page.getByLabel('Notes').fill('Felt strong');
  await page.getByRole('switch', { name: /Private/ }).check();
  await page.getByLabel('reps').fill('11');
  await app.save();
  const w = await app.saved();
  expect([w.title, w.description, w.is_private, w.sets]).toEqual(['Evening push', 'Felt strong', true, ['BENCH normal 60x11']]);
});

test('missing numbers block saving', async ({ app, page }) => {
  await app.finish();
  await page.getByLabel('reps').fill('');
  await expect(page.getByText('reps missing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save to Hevy' })).toBeDisabled();
});

for (const [status, message] of [
  [500, /Hevy error \(500\)/],
  [429, /rate-limiting/],
  [400, /rejected the workout/],
] as const) {
  test(`Hevy answers ${status}: nothing is lost and trying again works`, async ({ app, page }) => {
    await app.hevy({ failNext: [status] });
    await app.finish();
    await page.getByRole('button', { name: 'Save to Hevy' }).click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await app.save();
    expect((await app.saved()).sets).toEqual(['BENCH normal 60x10']);
  });
}

test('access revoked in Hevy: reconnect and save the same workout', async ({ app, page }) => {
  await app.hevy({ access: 'revoked' });
  await app.finish();
  await page.getByRole('button', { name: 'Save to Hevy' }).click();
  await expect(page.getByRole('alert')).toContainText('connection expired');
  await page.getByRole('button', { name: 'Reconnect' }).click();
  await expect(app.done).toHaveText([/60 kg×10/]);
  await app.finish();
  await app.save();
  expect((await app.saved()).sets).toEqual(['BENCH normal 60x10']);
});

test('no signal: the workout stays and is saved once back online', async ({ app, page, context }) => {
  await app.finish();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Save to Hevy' }).click();
  await expect(page.getByRole('alert')).toContainText("You're offline");
  await context.setOffline(false);
  await app.save();
  expect((await app.saved()).sets).toEqual(['BENCH normal 60x10']);
});

test('an impatient double tap on Save creates one workout', async ({ app, page }) => {
  await app.hevy({ slowMs: 400 });
  await app.finish();
  await page.getByRole('button', { name: 'Save to Hevy' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Saved to Hevy' })).toBeVisible();
  expect((await app.hevy()).workouts).toHaveLength(1);
});

test('closing the app mid-workout loses nothing, undo included', async ({ app, page }) => {
  await app.type('same again', /set 2$/);
  await page.reload();
  await expect(app.done).toHaveCount(2);
  await app.type('undo', /^Removed/);
  await expect(app.done).toHaveCount(1);
});

test('discard and replace ask first, in the app and not with a browser popup', async ({ app, page }) => {
  page.on('dialog', () => expect(false, 'no native dialogs').toBe(true));
  const ask = page.getByRole('alertdialog');
  await page.getByRole('button', { name: 'Discard workout' }).click();
  await ask.getByRole('button', { name: 'Keep training' }).click();
  await expect(app.done).toHaveCount(1);

  await page.getByRole('button', { name: 'Back to home' }).click();
  await page.getByRole('button', { name: /Drop In/ }).click();
  await ask.getByRole('button', { name: 'Keep current' }).click();
  await page.getByRole('button', { name: /Workout in progress/ }).click();
  await expect(app.done).toHaveCount(1);

  await page.getByRole('button', { name: 'Discard workout' }).click();
  await ask.getByRole('button', { name: 'Discard workout' }).click();
  await expect(page.getByText('Start a routine')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Workout in progress')).toBeHidden();
  expect((await app.hevy()).workouts).toHaveLength(0);
});
