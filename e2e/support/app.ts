import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import type { SavedWorkout } from './fakeHevy.js';

/** Replaces the browser's speech engine (which needs a real mic and a cloud service). */
function fakeSpeech() {
  const w = window as any;
  w.__spoken = []; // everything the app said aloud: { text, micOpen }
  w.__mic = null; // the recognizer that is listening right now
  w.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => w.__spoken.push({ text: u.text, micOpen: Boolean(w.__mic) });
  class FakeRecognition {
    heard: string[] = [];
    onstart?: () => void;
    onresult?: (e: unknown) => void;
    onend?: () => void;
    onerror?: (e: unknown) => void;
    start() {
      if (w.__micError) {
        setTimeout(() => (this.onerror?.({ error: w.__micError }), this.onend?.()), 10);
        return;
      }
      if (w.__askPermission) {
        // The system dialog is open; recording starts only after "Allow".
        w.__allowMic = () => ((w.__mic = this), this.onstart?.());
        return;
      }
      w.__mic = this;
      setTimeout(() => this.onstart?.(), 0);
    }
    /** Test hook: the user says something (other entries are the recognizer's second guesses). */
    hear(alternatives: string[]) {
      this.heard = alternatives;
      this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: alternatives[0] }], { isFinal: false })] });
    }
    stop() {
      if (w.__mic !== this) return;
      w.__mic = null;
      if (w.__neverEnds) return; // iPhone: stop() is sometimes never answered
      setTimeout(() => {
        if (this.heard.length) this.onresult?.({ resultIndex: 0, results: [Object.assign(this.heard.map((transcript) => ({ transcript })), { isFinal: true })] });
        this.onend?.();
      }, 20);
    }
    abort() {
      if (w.__mic === this) w.__mic = null;
      this.onend?.();
    }
  }
  w.SpeechRecognition = w.webkitSpeechRecognition = FakeRecognition;
}

export class App {
  constructor(
    readonly page: Page,
    /** Hevy user id, unique per test so tests can run in parallel. */
    readonly user: string,
  ) {}

  /* ---- fake Hevy ---- */
  async hevy(patch?: Record<string, unknown>) {
    const url = `/__hevy/${this.user}`;
    const r = patch ? await this.page.request.post(url, { data: patch }) : await this.page.request.get(url);
    return (await r.json()) as { workouts: SavedWorkout[]; refreshes: number; reusedRefreshToken: boolean };
  }
  /** The one workout that reached Hevy, as compact lines: "BENCH normal 60x10 @8". */
  async saved() {
    const { workouts } = await this.hevy();
    expect(workouts).toHaveLength(1);
    const [w] = workouts;
    const sets = w.exercises.flatMap((e) =>
      e.sets.map((s) =>
        [e.exercise_template_id, s.type, s.duration_seconds != null ? `${s.duration_seconds}s` : `${s.weight_kg}x${s.reps}`, s.rpe != null ? `@${s.rpe}` : ''].filter(Boolean).join(' '),
      ),
    );
    return { ...w, sets };
  }

  /* ---- getting around ---- */
  /** Plays Hevy's consent page. */
  async consent(answer: 'allow' | 'deny' | 'wrong-state' = 'allow') {
    // Redirect targets can't be intercepted, so follow our real login answer by hand.
    await this.page.route('**/api/auth/login', async (route) => {
      const login = await route.fetch({ maxRedirects: 0 });
      const hevy = new URL(login.headers().location);
      expect(hevy.origin + hevy.pathname).toBe('https://hevy.com/oauth/authorize');
      const back = new URL(hevy.searchParams.get('redirect_uri')!);
      back.searchParams.set('state', answer === 'wrong-state' ? 'forged' : hevy.searchParams.get('state')!);
      if (answer === 'deny') back.searchParams.set('error', 'access_denied');
      else back.searchParams.set('code', `code.${this.user}`);
      await route.fulfill({ response: login, headers: { ...login.headers(), location: back.href } });
    });
  }
  async connect() {
    await this.consent();
    await this.page.goto('/');
    await this.page.getByRole('link', { name: 'Connect Hevy' }).click();
    await expect(this.page.getByText('Connected to Hevy')).toBeVisible();
    await this.page.getByRole('button', { name: 'Got it' }).click();
    await expect(this.page.getByText('Loading your Hevy exercise list')).toBeHidden();
  }
  async startRoutine(title: string) {
    await this.page.getByRole('button', { name: title }).click();
    await expect(this.feedback).toContainText('First:');
  }
  async startEmpty() {
    await this.page.getByRole('button', { name: 'Empty workout' }).click();
    await expect(this.feedback).toContainText('Say your first set');
  }
  async finish() {
    await this.page.getByRole('button', { name: 'Finish', exact: true }).click();
    await expect(this.page.getByText('Review workout')).toBeVisible();
  }
  async save() {
    await this.page.getByRole('button', { name: 'Save to Hevy' }).click();
    await expect(this.page.getByRole('heading', { name: 'Saved to Hevy' })).toBeVisible();
  }

  /* ---- logging ---- */
  get feedback() {
    return this.page.locator('.feedback');
  }
  get mic() {
    return this.page.locator('button.mic');
  }
  exercise(name: string) {
    return this.page.locator('.exercise').filter({ hasText: name });
  }
  get done() {
    return this.page.locator('.setline:not(.pending)');
  }
  /** Type a sentence and check the answer card. */
  async type(text: string, answer: string | RegExp) {
    await this.page.getByLabel('Type a set').fill(text);
    await this.page.getByRole('button', { name: 'Log', exact: true }).click();
    await this.expectAnswer(text, answer);
  }
  /** Hold the mic, speak, release. */
  async say(text: string | string[], answer: string | RegExp, heard?: string) {
    const alts = Array.isArray(text) ? text : [text];
    await this.mic.dispatchEvent('pointerdown');
    await this.hear(alts);
    await this.page.waitForTimeout(460); // longer than a tap
    await this.mic.dispatchEvent('pointerup');
    await this.expectAnswer(heard ?? alts[0], answer);
  }
  async hear(alts: string[]) {
    await this.page.waitForFunction(() => (window as any).__mic);
    await this.page.evaluate((a) => (window as any).__mic.hear(a), alts);
  }
  private async expectAnswer(heard: string, answer: string | RegExp) {
    await expect(this.feedback.locator('small')).toHaveText(`“${heard}”`);
    await expect(this.feedback.locator('.fb-text > span')).toHaveText(answer);
  }
  spoken() {
    return this.page.evaluate(() => (window as any).__spoken as { text: string; micOpen: boolean }[]);
  }
}

export const test = base.extend<{ app: App; fakeMic: boolean }>({
  /** Off in audio.spec.ts, where real audio goes through the real engine. */
  fakeMic: [true, { option: true }],
  app: async ({ page, fakeMic }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    // Any host we didn't fake, blocked by our CSP or not, is a bug.
    page.on('console', (m) => m.type() === 'error' && /Content Security Policy|React/i.test(m.text()) && problems.push(m.text()));
    if (fakeMic) {
      await page.addInitScript(fakeSpeech);
      // Without our own engine the app uses the (fake) browser speech recognition.
      await page.route('**/speech/**', (r) => r.fulfill({ status: 404 }));
    }
    await use(new App(page, `u${randomUUID().slice(0, 8)}`));
    expect(problems, 'no errors in the page').toEqual([]);
  },
});
export { expect };
