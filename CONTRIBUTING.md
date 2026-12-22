# Contributing to RepEcho

## Workflow

`main` is production: every merge to `main` is deployed to https://repecho.vercel.app by
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Nobody pushes to `main` directly.

1. **Branch** from the latest `main`: `feat/plan-first-logging`, `fix/mic-echo`, `docs/readme`, `chore/deps`.
2. **Commit** in small steps using [Conventional Commits](https://www.conventionalcommits.org/):
   `feat: …`, `fix: …`, `docs: …`, `test: …`, `refactor: …`, `chore: …`, `ci: …`.
3. **Open a pull request** into `main` using the template. Add a label (`enhancement`, `bug`,
   `documentation`, …): labels group the release notes.
4. **CI** must pass: `test` (unit + server tests, production build) and `e2e` (the whole app in a browser).
   What to test where is described in [docs/TESTING.md](docs/TESTING.md).
5. **Squash-merge** with a Conventional Commit title. The merge deploys to production and runs a smoke test.

Keep PRs focused on one change. Update `CHANGELOG.md` under **Unreleased** for anything a user notices.

## Releases

RepEcho uses [Semantic Versioning](https://semver.org/). A release is a git tag on `main`:

1. Open a PR `chore(release): vX.Y.Z` that
   - bumps `"version"` in `package.json` (`npm version X.Y.Z --no-git-tag-version`), and
   - moves the **Unreleased** entries in `CHANGELOG.md` into a new `## [X.Y.Z] - YYYY-MM-DD` section.
2. Merge it, then tag the merge commit and push the tag:
   ```bash
   git switch main && git pull
   git tag -a vX.Y.Z -m "RepEcho vX.Y.Z"
   git push origin vX.Y.Z
   ```
3. [`.github/workflows/release.yml`](.github/workflows/release.yml) checks that the tag matches
   `package.json` and is on `main`, runs the tests, and publishes a GitHub Release with the changelog
   section and the list of merged PRs.

Version guide while we are pre-1.0: `0.MINOR.0` for features, `0.x.PATCH` for fixes.
`v1.0.0` is the version submitted to Hevy Labs.

## Local development

```bash
nvm use            # Node 22
npm install
cp .env.example .env.local   # fill in HEVY_CLIENT_SECRET (never commit it)
npm run dev        # vercel dev on http://localhost:3000 (registered as an OAuth redirect URI)
npm run dev:ui     # UI only (Vite), without the API functions
npm test           # unit + server tests (about a second)
npm run test:e2e   # end-to-end tests in a browser (first time: npx playwright install chromium)
npm run build      # typecheck + production build
```

## Secrets

Secrets live only in GitHub (repository secrets) and are copied into Vercel by the deploy workflow.
Never put tokens, client secrets or cookies in code, commits, issues, PRs, logs or screenshots.
See [README → Deployment](README.md#deployment).

## Code layout

| Path | What |
| --- | --- |
| `src/` | React UI: screens, speech, API client, interpretation pipeline |
| `shared/` | Pure logic shared by UI, API and tests: parser, exercise matcher, workout state, Hevy payload |
| `api/` | Vercel functions: `auth/*`, `me`, `hevy` (allow-listed proxy), `parse` (optional AI fallback) |
| `tests/` | `node:test` suites (`npm test`) |
| `e2e/` | Playwright scenarios against the real app and functions with a fake Hevy (`npm run test:e2e`) |

## Dependencies

Automatic dependency PRs (Dependabot) are switched off to keep the PR list quiet. Dependencies are
updated by hand, all together in one `chore(deps): …` PR (`npm outdated`, then `npm update` /
`npm install pkg@latest`), with the tests and build passing.
