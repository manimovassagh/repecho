# RepEcho

[![CI & deploy](https://github.com/manimovassagh/repecho/actions/workflows/deploy.yml/badge.svg)](https://github.com/manimovassagh/repecho/actions/workflows/deploy.yml)
[![Live app](https://img.shields.io/badge/app-repecho.vercel.app-3d8bff)](https://repecho.vercel.app)

**Log your gym sets by voice. They land in Hevy.**

RepEcho is a phone-first web app for lifters who don't want to look at a screen between sets.
Start one of your Hevy routines and, after each set, just say *"done"*. Did something different?
Say *"done, 8"* or *"85 kilos, 6 reps"*. No routine? Say *"bench press, 60 kilos, 10 reps"*.
When you finish, check the workout and it is saved to your [Hevy](https://www.hevyapp.com)
account through the official Hevy API.

Built for [Hevy Labs](https://www.hevyapp.com/labs/) (Utility) by [ManiS](https://github.com/manimovassagh).
Not affiliated with Hevy.

<p align="center">
  <img src="docs/screenshots/connect.png" alt="Connect screen" width="200">
  <img src="docs/screenshots/home.png" alt="Pick a routine" width="200">
  <img src="docs/screenshots/plan.png" alt="Routine plan: say done after each set" width="200">
  <img src="docs/screenshots/workout.png" alt="Logging sets by voice" width="200">
  <img src="docs/screenshots/review.png" alt="Review before saving to Hevy" width="200">
  <img src="docs/screenshots/done.png" alt="Saved to Hevy" width="200">
</p>

**[Watch the demo video](https://repecho.vercel.app/demo.mp4)** (90 seconds, [file in this repository](public/demo.mp4)): the real app and its real speech
recognition, with synthetic voices, sample data and no real Hevy account.

## Try it

1. Open **https://repecho.vercel.app** on your phone (Chrome on Android, Safari on iPhone).
2. Tap **Connect Hevy** and allow access. Works with free and Pro Hevy accounts.
3. Start one of your **routines**. Its sets appear as a plan.
4. After a set, **hold the mic** and say *"done"* (or tap the planned set). Different numbers?
   Say *"done, 8"* or *"85 kilos 6 reps"*. You see and hear what was logged.
   No mic? Type the same words in the box below it. Without a routine, say the whole set:
   *"bench press, 60 kilos, 10 reps"*.
5. Say *"I'm done"*, check the review screen, tap **Save to Hevy**. The workout is in Hevy.

### What you can say

| Say | Does |
| --- | --- |
| "done", "did it", "check" | tick the next planned set from your routine as planned |
| "done, 8" / "done, 65 kilos" / "85 kilos 6 reps" | tick the next planned set with what you actually did |
| "all done", "finished bench" | tick all remaining planned sets of the exercise |
| "skip", "skip this exercise", "skip curls" | drop a planned set / exercise (not saved) |
| "treadmill done", "treadmill 20 minutes" | timed / cardio exercises |
| "squats 100 for 5", "deadlift 140 x 3" | log a set (weight, reps) |
| "12 reps" / "65 kilos" | log a set for the current exercise, reusing the other number |
| "same again", "one more", "same again twice" | repeat the last set |
| "no, 9" / "make that 62.5" | correct the last set (reps or weight, whichever is closer) |
| "undo", "delete that" | take back the last change (it tells you what it removed) |
| "warm up 40 kilos 10", "drop set …", "… to failure" | set type (said alone, it changes the last set) |
| "RPE 8", "difficulty 8", "8 out of 10" | RPE (said alone, it changes the last set) |
| "3 sets of 10 at 50 kilos" | several identical sets |
| "pull ups bodyweight 8", "plank 60 seconds" | bodyweight / timed exercises |
| "now lat pulldown", "next exercise" | switch exercise |
| "200 pounds 5 reps" | pounds are converted to kg for Hevy |
| "I'm done", "finish workout" | go to the review screen |

A sentence that contains "delete" or "cancel" never logs a set, and a sentence that describes
several different sets is refused, so a misheard sentence can't silently add wrong data.

## How it works

```mermaid
flowchart LR
  Mic["Mic"] --> Voice["Speech engine<br/>(on the phone)"] --> Rules
  Text["Text box"] --> Rules["Local parser<br/>(instant, offline)"]
  Rules -- unsure --> AI["/api/parse<br/>(optional AI)"]
  Rules --> Match["Exercise matcher<br/>(your Hevy exercises)"]
  AI --> Match
  Match --> State["Workout on device<br/>(localStorage, undo)"]
  State --> Review["Review screen"]
  Review --> Proxy["/api/hevy"] --> Hevy["Hevy API<br/>POST /v1/workouts"]
```

- **Speech to text** runs on the phone with [Vosk](https://alphacephei.com/vosk/) (WebAssembly, ~40 MB, downloaded once,
  works offline, audio never leaves the device). It only listens for gym words: numbers, commands and exercise names from
  the user's routines. That makes it far more accurate on short sentences than general speech recognition: **97 % of 96
  recorded sentences understood, half of them with gym noise, none logged wrongly** (synthetic voices, measured on every pull request). Anything
  unclear is refused. Until it is downloaded, the browser's own speech recognition is used.
- **Text to actions**: a rule-based parser handles common phrasings instantly and offline. Only unclear
  sentences go to `/api/parse`, which (if configured) asks a small model on the free
  [GitHub Models](https://docs.github.com/en/github-models) API, limited to exercises from the user's own library.
- **Exercise matching**: fuzzy matching against the user's Hevy exercise templates, custom ones included,
  preferring the active routine. It understands shorthand (DB, RDL, OHP) and misheard words ("lap pull down").
- **Workout state** stays on the phone until it is saved, so a dropped connection never loses a set.
- **Saving**: one `POST /v1/workouts` after the review screen (Hevy has no live-workout endpoint).
- **No database**: Hevy tokens live in an AES-256-GCM encrypted, `HttpOnly` cookie. Refresh tokens are
  single-use, so the server refreshes on demand and the browser serializes Hevy calls.
- **Rate limits**: exercise templates are cached per user for a week; the proxy is allow-listed and rate-limited
  per user, because Hevy's limit is per server IP.

Hevy permissions used: `read-exercise`, `read-routine`, `modify-workout` (create workouts only;
RepEcho never edits or deletes existing workouts).

## Status and what's next

This is version 1: an MVP that does one job, end to end, on a deliberately small stack (one React app, a few
serverless functions, no database). That kept the time for what decides whether it is useful in a gym:
understanding short sentences, following a routine, and never sending wrong data to Hevy.

Planned next:

- Refactoring on top of the test suite: finer-grained UI components and state, and a wider vocabulary.
- [More spoken languages](https://github.com/manimovassagh/repecho/issues/16).
- Starting values from your last workout, and a rest timer.
- Accuracy measured with recordings of real people, not only synthetic voices.
- Accessibility: hands-free logging could also help lifters who find small on-screen fields hard to use. This needs
  testing with screen readers and with the people it is for.

## Project structure

| Path | What |
| --- | --- |
| `src/` | React UI: screens, speech, API client, interpretation pipeline |
| `shared/` | Pure logic shared by UI, API and tests: parser, exercise matcher, workout state, Hevy payload |
| `api/` | Vercel functions: `auth/{login,callback,logout}`, `me`, `hevy` (proxy), `parse` (AI fallback) |
| `tests/` | Unit and server tests (`node:test`, run with `npm test`) |
| `e2e/` | End-to-end tests (Playwright) against the real app with a fake Hevy; see [docs/TESTING.md](docs/TESTING.md) |
| `.github/workflows/` | CI & deploy, releases |

## Development

```bash
nvm use                      # Node 22
npm install
cp .env.example .env.local   # fill in HEVY_CLIENT_SECRET
npm run dev                  # vercel dev on http://localhost:3000
npm test                     # unit + server tests
npm run test:e2e             # end-to-end tests in a browser
npm run build                # typecheck + production build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch, pull request and release workflow.

## Deployment

`main` is production. Every merge to `main` runs [`deploy.yml`](.github/workflows/deploy.yml):
unit, server and end-to-end tests → build → copy the repository secrets into the Vercel project → `vercel deploy --prod` → smoke test.
Pull requests run all tests and the build only. Nothing is configured by hand in Vercel.

Repository secrets (*Settings → Secrets and variables → Actions*):

| Secret | Required | What |
| --- | --- | --- |
| `VERCEL_TOKEN` | yes | Vercel access token for the `manimovassagh's projects` team |
| `HEVY_CLIENT_ID` | yes | Hevy OAuth client id |
| `HEVY_CLIENT_SECRET` | yes | Hevy OAuth client secret (also used to derive the cookie key) |
| `SESSION_SECRET` | no | own cookie encryption key instead of the derived one |
| `GH_MODELS_TOKEN` | no | fine-grained GitHub token with *Models: read*; enables the AI fallback |

Repository variables `APP_URL` and `HEVY_REDIRECT_URI` override the defaults. The redirect URI
`https://repecho.vercel.app/api/auth/callback` is registered in the [Hevy developer portal](https://developers.hevy.com/apps).

Releases are git tags (`vX.Y.Z`) on `main`; see [CONTRIBUTING.md → Releases](CONTRIBUTING.md#releases) and [CHANGELOG.md](CHANGELOG.md).

## Credits

Speech engine: [Vosk](https://github.com/alphacep/vosk-api) with the `vosk-model-small-en-us-0.15` model by Alpha Cephei,
in the browser build maintained by [Lichess](https://github.com/lichess-org/vosk-browser) (all Apache-2.0).

## Privacy

RepEcho stores nothing on a server. It reads your exercises and routines and creates only the
workouts you confirm. Speech is turned into text on your phone; the browser's own speech service
is used only while that engine is still downloading or can't run. If the AI
fallback is enabled, sentences the rules can't understand are sent to GitHub Models. Hevy data is
never sold or used to train models. Security reports: see [SECURITY.md](SECURITY.md).
