# RepEcho

[![Test & deploy](https://github.com/manimovassagh/repecho/actions/workflows/deploy.yml/badge.svg)](https://github.com/manimovassagh/repecho/actions/workflows/deploy.yml)

**Log your sets by voice. They land in Hevy.**

RepEcho is a phone-first web app (PWA) for lifters who don't want to look at a screen between sets.
Say *"bench press, 60 kilos, 10 reps"*, *"same again"*, *"no, 9"*; when you finish, review the
workout and it is saved to your Hevy account through the official Hevy API (OAuth).

Built for [Hevy Labs](https://www.hevyapp.com/labs/) (Utility category) by [ManiS](https://github.com/manimovassagh).
Not affiliated with Hevy.

## Try it (for judges and new users)

1. Open **https://repecho.vercel.app** on your phone (Chrome on Android, Safari on iPhone).
2. Tap **Connect Hevy** and approve access.
3. Tap **Start empty workout** (or one of your routines).
4. Hold the blue mic button and say a set, e.g. *"bench press, 60 kilos, 10 reps"*. Release.
   You see and hear what was logged. No mic? Type the same sentence in the box below it.
5. Say *"I'm done"* → check the review screen → **Save to Hevy**. Open Hevy: the workout is there.

Things you can say:

| Say | Does |
| --- | --- |
| "squats 100 for 5", "deadlift 140 x 3" | log a set (weight, reps) |
| "12 reps" / "65 kilos" | log a set for the current exercise, reusing the other number |
| "same again", "one more", "same again twice" | repeat the last set |
| "no, 9" / "make that 62.5" | correct the last set (reps or weight, whichever is closer) |
| "undo", "scratch that" | remove the last change |
| "warm up 40 kilos 10", "drop set …", "… to failure", "RPE 8" | set type / RPE |
| "3 sets of 10 at 50 kilos" | several identical sets |
| "pull ups bodyweight 8", "plank 60 seconds" | bodyweight / timed exercises |
| "now lat pulldown", "next exercise" | switch exercise |
| "200 pounds 5 reps" | pounds are converted to kg for Hevy |
| "I'm done" | go to the review screen |

## How it works

- **Speech → text**: the browser's Web Speech API (push-to-talk). Keyboard dictation works as a fallback.
- **Text → actions**: a fast local rule parser handles the common phrasings instantly and offline.
  Only unclear sentences go to `/api/parse`, which (optionally) asks a small model on the free
  GitHub Models API for JSON actions, restricted to exercises from the user's own Hevy library.
- **Exercise matching**: fuzzy matching against the user's Hevy exercise templates (incl. custom ones),
  preferring exercises from the active routine; handles shorthand (DB, RDL, OHP) and misheard words.
- **Workout state** lives in `localStorage` until saved, so a dropped connection never loses a set.
- **Saving**: one `POST /v1/workouts` after the review screen (Hevy has no live-workout endpoint).
- **No database**: Hevy tokens are kept in an AES-256-GCM encrypted, httpOnly cookie. Refresh tokens are
  single-use, so the server refreshes on demand and the browser serializes Hevy calls.
- **Rate limits**: exercise templates are cached per user for a week; the Hevy proxy is allow-listed
  and rate-limited per user, because Hevy's limit is per server IP.

```
src/        React UI (screens, speech, API client, interpretation pipeline)
shared/     parser, exercise matcher, workout logic, Hevy payload (used by UI, API and tests)
api/        Vercel functions: auth/{login,callback,logout}, me, hevy (proxy), parse (AI fallback)
tests/      unit tests (node:test)
```

## Develop

```bash
npm install
cp .env.example .env.local   # fill in the secrets
npm run dev                  # vercel dev on http://localhost:3000
npm test
npm run build
```

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`: tests → build → copies the repository
secrets into the Vercel project's production environment → `vercel deploy --prod` → smoke test.
Nothing is configured by hand in Vercel.

Repository secrets (Settings → Secrets and variables → Actions):

| Secret | Required | What |
| --- | --- | --- |
| `VERCEL_TOKEN` | yes | Vercel access token (vercel.com/account/tokens), scope: the `manimovassagh's projects` team |
| `HEVY_CLIENT_ID` | yes | Hevy OAuth client id |
| `HEVY_CLIENT_SECRET` | yes | Hevy OAuth client secret (also used to derive the cookie key) |
| `SESSION_SECRET` | no | own cookie encryption key instead of the derived one |
| `GH_MODELS_TOKEN` | no | GitHub fine-grained token with *Models: read*; enables the AI fallback |

Repository variables: `APP_URL`, `HEVY_REDIRECT_URI` (optional overrides).
The OAuth redirect URI `https://repecho.vercel.app/api/auth/callback` is registered in the
[Hevy developer portal](https://developers.hevy.com/apps).

## Privacy

RepEcho reads your exercise templates and routines and creates workouts you confirm. It stores nothing on
a server. If the AI fallback is enabled, sentences the local rules can't understand are sent to GitHub Models to be interpreted.
Hevy data is never sold or used to train models.
