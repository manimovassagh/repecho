import { expect, test } from './support/app.js';

test.beforeEach(({ app }) => app.connect());

test('a whole planned workout by voice ends up in Hevy exactly as done', async ({ app, page }) => {
  await app.startRoutine('Drop In');
  // Starting must not look like, or cause, a ticked treadmill.
  await expect(app.feedback).toHaveText(/First: Treadmill, 1 × 8:00 min/);
  await expect(app.feedback).toHaveClass(/info/);
  await expect(app.done).toHaveCount(0);

  await app.say('done', /^Treadmill: 8:00 min.*Next: Leg Press, 1 warm-up \+ 2 × 10–14 at 150 kg$/);
  await app.say('done', /^Leg Press: 77 kg, 10 reps, warm-up$/);
  await app.say('done, 12', /^Leg Press: 150 kg, 12 reps — set 1$/);
  await app.say('RPE 8', /RPE 8/);
  await app.say('155 kilos 9 reps', /^Leg Press: 155 kg, 9 reps — set 2\. Next: Lateral Raise/);
  // superset: A1, B1, A2, B2
  await app.say('done', /^Lateral Raise.*12 reps — set 1\. Superset, next: Rear Delt/);
  await app.say('done, 20', /^Rear Delt.*20 reps — set 1\. Superset, next: Lateral Raise/);
  await app.say('same again', /^Lateral Raise.*set 2\. Superset, next: Rear Delt/);
  await app.say('skip', /^Skipped a set of Rear Delt.*Next: Treadmill/);
  await app.say('treadmill done', /^Treadmill: 10:00 min.*Plan complete/);
  await app.say("I'm done", /Finishing/).catch(() => undefined); // the card is replaced by the review screen
  await expect(page.getByText('Review workout')).toBeVisible();
  await app.save();

  const w = await app.saved();
  expect(w.title).toBe('Drop In');
  expect(w.sets).toEqual([
    'TREAD warmup 480s',
    'LEGPRESS warmup 77x10',
    'LEGPRESS normal 150x12 @8',
    'LEGPRESS normal 155x9',
    'LATRAISE normal 15x12',
    'LATRAISE normal 15x12',
    'REVFLY normal 12.5x20',
    'TREAD normal 600s',
  ]);
  expect(w.exercises.map((e) => e.superset_id)).toEqual([null, null, 1, 1, null]);
});

test('weights said during the treadmill go to the first strength exercise', async ({ app }) => {
  await app.startRoutine('Drop In');
  await app.type('77 kilos 10 reps', /^Leg Press: 77 kg, 10 reps, warm-up$/);
  await expect(app.exercise('Treadmill').first().locator('.pending')).toHaveCount(1);
});

test('without the mic: tap planned sets and pick the difficulty', async ({ app, page }) => {
  await app.startRoutine('Drop In');
  const legs = app.exercise('Leg Press');
  await legs.getByRole('button', { name: 'Mark set 1 done' }).click();
  await expect(legs.locator('.setline:not(.pending)')).toHaveText(/150 kg×10/);

  const nearMic = page.locator('.last-rpe');
  await expect(nearMic).toBeInViewport({ ratio: 1 });
  await nearMic.getByRole('button', { name: 'RPE 8.5' }).click();
  await expect(legs.getByRole('button', { name: 'RPE 8.5, change' })).toBeVisible();
  // change it on the set itself
  await legs.getByRole('button', { name: 'RPE 8.5, change' }).click();
  await legs.getByRole('button', { name: 'RPE 9', exact: true }).click();

  await app.finish();
  await expect(page.getByText(/planned sets not done/)).toBeVisible();
  await app.save();
  expect((await app.saved()).sets).toEqual(['LEGPRESS normal 150x10 @9']);
});

test('all done, skip an exercise, and undo a tick', async ({ app }) => {
  await app.startRoutine('Drop In');
  await app.type('skip', /^Skipped a set of Treadmill/);
  await app.type('all done', /^Leg Press.*×3 sets/);
  await app.type('undo', /open again/);
  await expect(app.done).toHaveCount(0);
  await app.type('skip lateral raises', /^Skipped Lateral Raise/);
  await expect(app.exercise('Lateral Raise').locator('.pending')).toHaveCount(0);
});

test('a plan without weights asks for the weight once, then remembers it', async ({ app }) => {
  await app.startRoutine('No Weights Yet');
  await app.type('done', /^What weight for Bicep Curl/);
  await expect(app.done).toHaveCount(0);
  await app.type('done, 12 kilos', /^Bicep Curl.*12 kg, 10 reps — set 1/);
  await app.type('done', /^Bicep Curl.*12 kg, 10 reps — set 2/);
});
