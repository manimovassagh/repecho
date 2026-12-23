# Test strategy

RepEcho writes to people's training history, usually while nobody is looking at the screen. So the
tests protect these promises, in this order:

1. **Never wrong data in Hevy.** What was said is what is saved; unclear means nothing is logged.
2. **Never lose a set.** Reload, no signal, an expired login or a Hevy error keep the workout.
3. **Never log out by accident, never leak a token.**
4. **Usable mid-workout** on a phone, by voice, by tapping and by typing.

## Layers

| Layer | Where | What it proves | Speed |
| --- | --- | --- | --- |
| Logic | `tests/parser`, `match`, `workout` | one rule at a time: phrases, exercise names, plans, supersets, RPE | ~1 s |
| Volume | `tests/phrases` | 1,400 phrase × exercise × number combinations; 500 random workouts that must never lose a set, leak a planned set, or produce data our server rejects | (same run) |
| Server | `tests/api` | login, token refresh, proxy rules, with fake requests | (same run) |
| **Real audio** | `e2e/audio` | 96 recorded sentences (4 voices, half with gym noise) and 20 bits of small talk through the real speech engine; one story from microphone to Hevy. Fails below 94 % understood or above 2 % logged wrongly | ~1 min |
| End to end | `e2e/` | complete stories in a real browser | ~30 s |
| Live smoke | `deploy.yml` | the deployed site answers and redirects to Hevy | after deploy |
| Real device | checklist below | what a robot can't judge: real voice, real Hevy | before a release |

`npm test` runs the first three, `npm run test:e2e` the browser stories, `npm run test:all` both.
CI runs all of them on every pull request, and nothing is deployed unless they pass.

## How the end-to-end tests work

Everything we wrote is real: the production build, the functions in `api/`, the cookies and the
security headers from `vercel.json`. Only what we don't control is replaced:

- **Hevy** (`e2e/support/fakeHevy.ts`) is strict on purpose: refresh tokens work once, access tokens
  expire, page sizes are limited, and invalid workouts are rejected. Tests can make it fail or slow.
- **The browser's speech recognition** (the fallback) is a fake that "hears" what the test says. It also
  records what the app says aloud and whether the mic was open. `audio.spec.ts` fakes nothing: there,
  recordings go into the real engine.
- **The AI model** gives canned answers. Any other outgoing request fails the test.

Every test has its own Hevy user, so they run in parallel. Final checks look at **the workout that
arrived in Hevy**, not only at the screen.

| File | Stories |
| --- | --- |
| `connect` | connect, decline, forged login, expiring tokens, disconnect |
| `routine` | a whole plan by voice, treadmill first, supersets, taps + RPE, skip, undo, missing weights |
| `logging` | free logging, unclear sentences, follow-up questions, AI fallback, fast input, editing, settings |
| `voice` | hold, tap, second guesses, never hears itself, blocked mic, phone quirks (lost release, engine that quits or never answers) |
| `save` | review edits, Hevy errors 400/429/500, revoked access, offline, double tap, reload, discard |
| `layout` | every screen on a small phone, a phone and a desktop |
| `pwa` | opened without a signal mid-workout |

## Adding tests

- **A bug report becomes a failing test first**, then the fix. A misunderstood sentence goes into
  `tests/parser.test.ts`; something seen on screen becomes an `e2e` story.
- **Voice problems on a real phone:** ask for Settings → *Copy microphone report*. It shows, with
  timings, what that phone's speech engine did; replay it in `tests/speech.test.ts` or `e2e/voice`.
- New logic: test it in `shared/` without a browser. Use `e2e` for a story a user would tell.
- Find things the way a user does (`getByRole`, `getByLabel`), don't add sleeps, don't skip tests.
- To see a failure: `npx playwright test --ui`, or the `playwright-report` artifact of the CI run.

## Not covered automatically

Real people (the recordings are synthetic voices), the iPhone's microphone handling, the fallback
speech services of Google and Apple, and Hevy's real servers. Check these by hand before a release, on an Android phone and an iPhone:

- [ ] Connect a real Hevy account (once with a free account).
- [ ] Start a routine; log sets with "done", "done, 8" and "85 kilos 6 reps", with gym noise or music.
- [ ] Hold the mic, and also tap it once and speak. Hear the confirmations, also with headphones.
- [ ] Set an RPE by tapping and by voice.
- [ ] Lock the phone mid-workout, open it again, go on.
- [ ] Save, then compare weights, reps, set types and RPE in the Hevy app.
- [ ] Add RepEcho to the home screen and open it from there.
