# Changelog

All notable changes to RepEcho are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **RepEcho's own speech recognition, on the phone.** It works the same in every browser, offline, and
  audio never leaves the device. It knows only gym words and the user's exercises, so short sentences
  are understood much better, and unclear ones are refused ("I didn't catch that"). One 40 MB download.
- Tests with real audio: recorded sentences, half with gym noise, go through the microphone into Hevy.
- Settings → "Copy microphone report": what the mic heard in the last 15 recordings, for bug
  reports. It stays on the phone until you copy it.
- End-to-end tests of the whole app in a browser, with a strict fake Hevy, on every pull request
  and before every deploy. Test strategy in `docs/TESTING.md`.
- Supersets from a routine alternate (A1 → B1 → A2 → B2) and RepEcho says which exercise is next.
- Routine rep ranges (e.g. 10–15) are shown; a plain "done" logs the lowest (or, in Settings, the highest) value.
- RPE is always in reach: every logged strength set has an RPE cell, and the last set's
  difficulty (6–10, incl. half steps) can be picked next to the mic.
- Speech recognition: RepEcho now considers the recognizer's alternative transcripts and picks the
  one that makes sense for a workout ("done 10" over "done tender").
- **Plan-first logging**: a routine's sets appear as a plan. Say "done" (or tap a planned set) to
  tick the next one as planned; "done, 8" or "85 kilos 6 reps" ticks it with other numbers;
  "all done", "skip", "skip this exercise". RepEcho moves on to the next exercise and says what's next.
  Only completed sets are saved to Hevy.
- "treadmill done" and other cardio/timed exercises from a routine; a clear prompt when no time is planned.
- RPE: pick it in the set editor, or say "RPE 8", "difficulty 8", "effort 8" or "8 out of 10"
  (also on its own, for the last set).
- Discard a workout directly from the workout screen.
- Contribution guide, release workflow (tag → GitHub Release), PR and issue templates.
- Workout summary (duration, sets, volume) on the review and "Saved" screens.

### Changed
- "done" on its own now means "set done". Finish the workout with "I'm done" or "finish workout".
- New visual design: consistent icons, depth and motion, larger tabular numbers, progress bar,
  clearer feedback card, routines first on the home screen, grouped settings with switches.
- Confirmations (discard workout, start a new one, disconnect) use an in-app sheet instead of the
  browser's native dialog.

### Fixed
- Voice on phones, reported from an iPhone: the second half of a sentence ("leg press" + "77 kilos
  10 reps") is no longer dropped, the mic can't get stuck listening (also after the permission
  dialog), it reopens when the phone's speech engine quits early, and Android's repeated words are
  not doubled. A pause after the exercise name no longer cuts the sentence.
- When nothing was heard, RepEcho says so.
- Opening RepEcho without a signal shows the workout in progress instead of "Can't reach RepEcho".
- Answering a question lands on the right exercise: "squats 100 kilos" → "How many reps?" no longer
  puts the answer on the previous exercise.
- Small phones: the mic area is more compact, so the set list stays usable.
- Starting a routine no longer looks like its first exercise was ticked: the "First: …" message is
  neutral, not a green check.
- Spoken messages never read a command such as "done" aloud, so the mic can't pick it up.
- A routine with the same exercise twice (treadmill at the start and end) ticks the open one.
- Weight and reps said while a timed warm-up (e.g. Treadmill) is current no longer tick the treadmill;
  they go to the next strength exercise of the plan.
- "warm up", "drop set" or "to failure" said on its own now marks the last set; misheard
  forms such as "worm up", "warm app" or "dropped set" are understood.

## [0.1.0] - 2026-12-21

First deployed version.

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

[Unreleased]: https://github.com/manimovassagh/repecho/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/manimovassagh/repecho/releases/tag/v0.1.0
