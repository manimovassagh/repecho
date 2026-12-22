import { expect, test } from './support/app.js';

test.use({ serviceWorkers: 'allow' });

test('opened without signal: a workout in progress is still there and can go on', async ({ app, page, context }) => {
  await app.connect();
  await app.startEmpty();
  await app.type('bench press 60 kilos 10 reps', /set 1$/);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the service worker, assets cached
  await expect(app.done).toHaveCount(1);

  await context.setOffline(true);
  await page.reload();
  await expect(app.done).toHaveCount(1);
  await app.type('same again', /set 2$/);

  await context.setOffline(false);
  await app.finish();
  await app.save();
  expect((await app.saved()).sets).toEqual(['BENCH normal 60x10', 'BENCH normal 60x10']);
});
