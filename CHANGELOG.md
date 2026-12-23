# Changelog

All notable changes to RepEcho are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Demo video (`public/demo.mp4`).

## [1.0.0] - 2026-12-23

The first release, and the version for Hevy Labs. Start a Hevy routine, say "done" after each set,
and the workout is saved to Hevy.

### Log by voice
- **Speech recognition of its own, on the phone.** Works the same in every browser, offline after one
  40 MB download, and the audio never leaves the device. It listens for gym words and your exercises;
  anything unclear is refused instead of guessed.
- **"done"** ticks the next set of your routine as planned. "done, 8" or "85 kilos 6 reps" logs what you
  really did. "same again", "no, 9", "skip", "all done" and "undo" work as you would expect.
- RepEcho says what it logged and which exercise is next, so the phone can stay on the bench.

### Built around your Hevy routines
- Warm-ups, supersets (A1 → B1 → A2 → B2), rep ranges, timed and cardio exercises.
- RPE for every set, by voice or with one tap.
- Without a routine: just say "bench press, 60 kilos, 10 reps".

### Safe to rely on
- Review everything before it goes to Hevy. Only completed sets are saved, existing workouts are never touched.
- The workout stays on your phone through reloads, dead spots and Hevy errors.
- Hevy login through OAuth. No user database, no tracking. Privacy policy and terms included.
- Tested on every change, including recorded sentences with gym noise that must arrive as the right sets.

## 0.1.0 - 2026-12-21

First deployed version (not tagged).

### Added
- Connect a Hevy account with OAuth; tokens in an encrypted cookie, automatic refresh.
- Log sets by voice (hold-to-talk or tap) or text: weight/reps, kg/lb, warm-up, drop set,
  failure, RPE, "3 sets of 10", bodyweight and timed exercises.
- Corrections and control: "same again", "no, 9", "undo", "next exercise", "I'm done".
- Fuzzy exercise matching against the user's own Hevy exercises (incl. custom), routine-aware.
- Start from a Hevy routine or an empty workout; workout is kept on the device until saved.
- Review screen with editable sets, then one `POST /v1/workouts` to Hevy.
- Settings: default unit, dumbbell weight as total of both, spoken confirmations, keep screen on.
- Optional AI fallback for unclear sentences via GitHub Models.
- PWA (installable, offline shell), CI with tests, build and automatic production deploy.

### Fixed
- The mic no longer records the app's own spoken confirmations.
- "delete"/"cancel" in a sentence never logs a set; several sets in one sentence are refused.
- Undo can no longer race a voice result; it now says what it removed.
- Routine cards no longer overflow on narrow screens.

[Unreleased]: https://github.com/manimovassagh/repecho/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/manimovassagh/repecho/releases/tag/v1.0.0
