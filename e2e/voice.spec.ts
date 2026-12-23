import { expect, test } from './support/app.js';

test.beforeEach(({ app }) => app.connect());

test('tap once, speak, pause: the mic closes by itself and logs the set', async ({ app }) => {
  await app.startEmpty();
  await app.mic.dispatchEvent('pointerdown');
  await app.mic.dispatchEvent('pointerup');
  await expect(app.mic).toHaveAccessibleName('Stop listening');
  await app.hear(['bench press 60 kilos 10 reps']);
  await expect(app.feedback).toContainText('Bench Press: 60 kg, 10 reps');
  await expect(app.mic).toHaveAccessibleName('Hold to talk');
});

test('uses the guess that makes sense, not the first one', async ({ app }) => {
  await app.startEmpty();
  await app.say(['bandana 60 kilos tender', 'bench 60 kilos 10 reps'], /^Bench Press: 60 kg, 10 reps/, 'bench 60 kilos 10 reps');
});

test('never talks while listening and never says a command aloud', async ({ app }) => {
  await app.startRoutine('Drop In');
  await app.say('done', /^Treadmill/);
  await app.say('done', /warm-up$/);
  await app.say('done', /set 1$/);
  await app.say('done', /set 2\. Next/);
  await app.type('all done', /^Lateral Raise.*×2 sets/);
  await app.type('no weight at all', /./);
  const spoken = await app.spoken();
  expect(spoken.length).toBeGreaterThan(4);
  for (const s of spoken) {
    expect(s.micOpen, s.text).toBe(false);
    expect(s.text).not.toMatch(/\b(done|skip|undo|same again)\b/i);
  }
});

test('typing closes an open mic and drops what it heard', async ({ app }) => {
  await app.startEmpty();
  await app.mic.dispatchEvent('pointerdown');
  await app.mic.dispatchEvent('pointerup');
  await app.hear(['squats 100 kilos 5 reps']);
  await app.type('bench press 60 kilos 10 reps', /^Bench Press/);
  await expect(app.done).toHaveCount(1);
});

test('a blocked microphone says what to do, and typing still works', async ({ app, page }) => {
  await app.startEmpty();
  await page.evaluate(() => ((window as any).__micError = 'not-allowed'));
  await app.mic.dispatchEvent('pointerdown');
  await expect(page.getByText(/is blocked/)).toBeVisible();
  await app.type('bench press 60 kilos 10 reps', /^Bench Press/);
});

test('browsers without speech recognition get the text box', async ({ app, page }) => {
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = (window as any).webkitSpeechRecognition = undefined;
  });
  await page.reload();
  await app.startEmpty();
  await expect(page.getByText(/Voice input isn't supported/)).toBeVisible();
  await app.type('bench press 60 kilos 10 reps', /^Bench Press/);
});

test.describe('phone quirks', () => {
  test('the recognizer never answers stop: the set is logged anyway', async ({ app, page }) => {
    await app.startEmpty();
    await page.evaluate(() => ((window as any).__neverEnds = true));
    await app.say('bench press 60 kilos 10 reps', /^Bench Press: 60 kg, 10 reps/);
    await expect(app.mic).toHaveAccessibleName('Hold to talk');
    await app.say('same again', /set 2$/);
  });

  test('first use: the permission dialog swallows the finger release and takes its time', async ({ app, page }) => {
    await app.startEmpty();
    await page.clock.install();
    await page.evaluate(() => ((window as any).__askPermission = true));
    await app.mic.dispatchEvent('pointerdown');
    await app.mic.dispatchEvent('pointercancel');
    await page.clock.fastForward(12_000); // reading the dialog
    await page.evaluate(() => (window as any).__allowMic());
    await page.clock.fastForward(2_000); // finding the words
    await app.hear(['bench press 60 kilos 10 reps']);
    await expect(app.feedback).toContainText('Bench Press: 60 kg, 10 reps');
    await expect(app.mic).toHaveAccessibleName('Hold to talk');
  });

  test('a release the phone never reported: silence ends the recording', async ({ app }) => {
    await app.startEmpty();
    await app.mic.dispatchEvent('pointerdown');
    await app.hear(['bench press 60 kilos 10 reps']);
    await expect(app.feedback).toContainText('Bench Press: 60 kg, 10 reps');
  });

  test('a short pause after the exercise name does not cut the sentence', async ({ app, page }) => {
    await app.startEmpty();
    await app.mic.dispatchEvent('pointerdown');
    await app.mic.dispatchEvent('pointerup');
    await app.hear(['bench press']);
    await page.waitForTimeout(2000); // the pause is what is being tested
    await app.hear(['bench press 60 kilos 10 reps']);
    await expect(app.feedback).toContainText('Bench Press: 60 kg, 10 reps');
    await expect(app.done).toHaveCount(1);
  });
});

test('nothing heard: the app says so instead of staying silent', async ({ app, page }) => {
  await app.startEmpty();
  await app.mic.dispatchEvent('pointerdown');
  await page.waitForFunction(() => (window as any).__mic);
  await page.waitForTimeout(460);
  await app.mic.dispatchEvent('pointerup');
  await expect(page.getByText(/didn't hear anything/)).toBeVisible();
});

test('the engine quits right away: the mic opens again by itself', async ({ app, page }) => {
  await app.startEmpty();
  await app.mic.dispatchEvent('pointerdown');
  await app.mic.dispatchEvent('pointerup');
  await page.waitForFunction(() => (window as any).__mic);
  await page.evaluate(() => (window as any).__mic.abort());
  await app.hear(['bench press 60 kilos 10 reps']);
  await expect(app.feedback).toContainText('Bench Press: 60 kg, 10 reps');
});

test('microphone report: copied on request, wiped when disconnecting', async ({ app, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.startEmpty();
  await app.say('bench press 60 kilos 10 reps', /^Bench Press/);
  await page.getByRole('button', { name: 'Back to home' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Copy microphone report' }).click();
  await expect(page.getByRole('status')).toContainText('Copied');
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toMatch(/start\n[\s\S]*interim {2}"bench press 60 kilos 10 reps"[\s\S]*release[\s\S]*stop[\s\S]*end/);
  await page.getByRole('button', { name: 'Disconnect Hevy' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByRole('link', { name: 'Connect Hevy' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('repecho.mic.v1'))).toBeNull();
});
