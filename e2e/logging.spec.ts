import { expect, test } from './support/app.js';

test.beforeEach(({ app }) => app.connect());

test('free logging: repeat, correct, undo, units, set types, misheard names', async ({ app }) => {
  await app.startEmpty();
  await app.type('bench press, 60 kilos, 10 reps', 'Bench Press: 60 kg, 10 reps — set 1');
  await app.type('same again', 'Bench Press: 60 kg, 10 reps — set 2');
  await app.type('no, 9', /^Changed: .*60 kg, 9 reps — set 2$/);
  await app.type('one more', /set 3$/);
  await app.type('undo', 'Removed: Bench Press 60 kg, 9 reps');
  await app.type('squats 225 pounds 5 reps', /^Squat: 102\.06 kg, 5 reps/);
  await app.type('warm up', /^Changed: Squat.*warm-up$/);
  await app.type('lap pull down 40 by 12', /^Lat Pulldown \(Cable\): 40 kg, 12 reps/);
  await app.type('pull ups 8 reps', /^Pull Up: 8 reps/);
  await app.type('plank 90 seconds', /^Plank: 1:30 min/);
  await app.type('garage sled push 50 kilos 6 reps', /^Garage Sled Push: 50 kg/); // on the last page of the library
  await app.finish();
  await app.save();
  expect((await app.saved()).sets).toEqual([
    'BENCH normal 60x10',
    'BENCH normal 60x9',
    'SQUAT warmup 102.058x5',
    'LATPULL normal 40x12',
    'PULLUP normal nullx8',
    'PLANK normal 90s',
    'CUSTOM normal 50x6',
  ]);
});

test('nothing is logged when it is unclear or cancelled', async ({ app }) => {
  await app.startEmpty();
  await app.type('banana', /./);
  await app.type('bench press 20 kg 20 reps delete', 'OK, not logged.');
  await app.type('bench 60 kg 10 reps squat 80 kg 5 reps', /several sets at once/);
  await app.type('treadmill done', /^How long\?/);
  await app.type('10 reps', /./);
  await expect(app.done).toHaveCount(0);
});

test('AI understands what the rules cannot, and its outage is harmless', async ({ app }) => {
  await app.startEmpty();
  await app.type('that pressing thing on the bench sixty for ten', /^Bench Press: 60 kg, 10 reps/);
  await app.type('ai outage gibberish', /./);
  await expect(app.done).toHaveCount(1);
  await app.type('same again', /set 2$/);
});

test('sentences sent quickly after each other are all kept, in order', async ({ app, page }) => {
  await app.startEmpty();
  const box = page.getByLabel('Type a set');
  for (const t of ['bench press 60 kilos 10 reps', 'same again', 'same again', 'no, 7']) {
    await box.fill(t);
    await box.press('Enter');
  }
  await expect(app.done).toHaveText([/60 kg×10/, /60 kg×10/, /60 kg×7/]);
});

test('edit and delete a set, add an exercise by hand', async ({ app, page }) => {
  await app.startEmpty();
  await app.type('bench press 60 kilos 10 reps', /set 1$/);
  await app.type('same again', /set 2$/);
  await app.done.first().click();
  await page.getByLabel('kg').fill('62.5');
  await page.getByLabel('reps').fill('8');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(app.done.first()).toHaveText(/62\.5 kg×8/);
  await app.done.nth(1).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(app.done).toHaveCount(1);

  await page.getByRole('button', { name: 'Add exercise' }).click();
  await page.getByLabel('Search exercises').fill('curl');
  await page.getByRole('button', { name: 'Bicep Curl (Dumbbell)' }).click();
  await app.type('12 kilos 10 reps', /^Bicep Curl/);
});

test('settings: pounds, both dumbbells, top of the rep range', async ({ app, page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'lb' }).click();
  await page.getByRole('radio', { name: 'Highest' }).click();
  await page.getByRole('switch', { name: /both dumbbells/ }).check();
  await page.reload(); // settings are remembered
  await app.startEmpty();
  await app.type('bench press 135 8', /^Bench Press: 135 lb, 8 reps/);
  await app.type('dumbbell curls 10 kilos 10 reps', /^Bicep Curl \(Dumbbell\): 44\.1 lb/); // 2 × 10 kg
  await app.finish();
  await app.save();
  expect((await app.saved()).sets).toEqual(['BENCH normal 61.235x8', 'CURL normal 20x10']);
  await page.getByRole('button', { name: 'Done' }).click();
  await app.startRoutine('Drop In');
  await app.type('leg press done', /warm-up$/);
  await app.type('done', /14 reps — set 1$/);
});

test('answering a question back lands on the exercise it was about', async ({ app }) => {
  await app.startEmpty();
  await app.type('bench press 60 kilos 10 reps', /set 1$/);
  await app.type('squats 100 kilos', 'How many reps?');
  await app.type('100 kilos 5 reps', /^Squat: 100 kg, 5 reps — set 1/);
  await app.type('treadmill done', /^How long\?/);
  await app.type('20 minutes', /^Treadmill: 20:00 min/);
  await expect(app.exercise('Bench Press').locator('.setline')).toHaveCount(1);
});
