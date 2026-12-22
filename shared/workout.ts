// Pure workout state transitions. The UI keeps a Workout in localStorage and
// runs every voice/text action through applyAction().

import type { Action, ExerciseTemplate, LoggedSet, Settings, SetType, Workout, WorkoutExercise } from './types.js';

export const LB_TO_KG = 0.45359237;

let counter = 0;
export function uid(prefix = 'id'): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function newWorkout(title: string, routineId: string | null = null, now = new Date()): Workout {
  return { id: uid('w'), title, routine_id: routineId, started_at: now.toISOString(), exercises: [], current: null, last_set: null, log: [] };
}

/** A set planned in a routine (target values); becomes a pending row. */
export type PlannedSet = Pick<LoggedSet, 'type' | 'weight_kg' | 'reps' | 'duration_seconds' | 'distance_meters'> &
  Partial<Pick<LoggedSet, 'rep_min' | 'rep_max'>>;

export function addExercise(w: Workout, t: ExerciseTemplate, plan?: number | PlannedSet[], superset: number | null = null): Workout {
  const sets: LoggedSet[] = Array.isArray(plan)
    ? plan.map((p) => ({ ...p, id: uid('s'), rpe: null, pending: true }))
    : [];
  const planned = Array.isArray(plan) ? plan.filter((p) => p.type !== 'warmup').length || undefined : plan;
  const ex: WorkoutExercise = { key: uid('e'), template_id: t.id, title: t.title, ex_type: t.type, superset_id: superset, sets, planned_sets: planned };
  return { ...w, exercises: [...w.exercises, ex], current: w.current ?? ex.key };
}

export const isDone = (s: LoggedSet) => !s.pending;
export const doneSets = (ex: WorkoutExercise) => ex.sets.filter(isDone);
export const pendingSets = (ex: WorkoutExercise) => ex.sets.filter((s) => s.pending);

export const isDumbbell = (title: string) => /\bdumbbells?\b/i.test(title);

export function usesWeight(type: string): boolean {
  return type === 'weight_reps' || type === 'weight_duration' || type === 'short_distance_weight' || type === 'bodyweight_assisted_reps' || type === 'bodyweight_reps';
}
export function usesReps(type: string): boolean {
  return type === 'weight_reps' || type === 'reps_only' || type === 'bodyweight_reps' || type === 'bodyweight_assisted_reps';
}
export function usesDuration(type: string): boolean {
  return type === 'duration' || type === 'weight_duration' || type === 'distance_duration';
}
export function usesDistance(type: string): boolean {
  return type === 'distance_duration' || type === 'short_distance_weight';
}

const round = (n: number, step = 0.01) => Math.round(n / step) * step;

export function toKg(weight: number, unit: 'kg' | 'lb'): number {
  return unit === 'lb' ? round(weight * LB_TO_KG, 0.001) : weight;
}

export function formatWeight(kg: number | null, unit: 'kg' | 'lb'): string {
  if (kg == null) return '';
  const v = unit === 'lb' ? kg / LB_TO_KG : kg;
  const r = Math.round(v * 100) / 100;
  // Show 22.5 not 22.50; lb values are rounded to 0.1 for display.
  return `${unit === 'lb' ? Math.round(v * 10) / 10 : r} ${unit}`;
}

export function describeSet(s: LoggedSet, unit: 'kg' | 'lb'): string {
  const parts: string[] = [];
  if (s.weight_kg != null && s.weight_kg > 0) parts.push(formatWeight(s.weight_kg, unit));
  else if (s.weight_kg === 0) parts.push('bodyweight');
  if (s.reps != null) parts.push(`${s.reps} rep${s.reps === 1 ? '' : 's'}`);
  if (s.duration_seconds != null) parts.push(formatDuration(s.duration_seconds));
  if (s.distance_meters != null) parts.push(`${s.distance_meters} m`);
  if (s.type !== 'normal') parts.push(s.type === 'warmup' ? 'warm-up' : s.type === 'dropset' ? 'drop set' : 'to failure');
  if (s.rpe != null) parts.push(`RPE ${s.rpe}`);
  return parts.join(', ');
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m}:${String(s).padStart(2, '0')} min` : `${s} s`;
}

/** Hevy only accepts these RPE values. */
const RPE_VALUES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
export function clampRpe(v: number | null | undefined): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  if (v < 6 || v > 10) return null;
  return RPE_VALUES.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
}

export interface ApplyContext {
  settings: Settings;
  transcript: string;
  /** Resolved exercise for the action (from its id or its spoken name), if any. */
  exercise: ExerciseTemplate | null;
  /** The spoken exercise name could not be matched. */
  unresolvedName?: string | null;
}

export interface ApplyResult {
  workout: Workout;
  /** Short confirmation, also spoken back when voice feedback is on. */
  message: string;
  ok: boolean;
  finish?: boolean;
  /** True if the workout changed (and the previous state should go on the undo stack). */
  changed: boolean;
}

function findEx(w: Workout, key: string | null): WorkoutExercise | undefined {
  return key ? w.exercises.find((e) => e.key === key) : undefined;
}

function ensureExercise(w: Workout, t: ExerciseTemplate): [Workout, WorkoutExercise] {
  // The same exercise can be in a routine twice (treadmill before and after): prefer the
  // current one, but move on to one that still has planned sets when it is finished.
  const same = w.exercises.filter((e) => e.template_id === t.id);
  const cur = same.find((e) => e.key === w.current);
  const open = same.find((e) => pendingSets(e).length);
  if (cur && (pendingSets(cur).length || !open)) return [w, cur];
  const existing = open ?? same[0];
  if (existing) return [{ ...w, current: existing.key }, existing];
  const w2 = addExercise(w, t);
  const ex = w2.exercises[w2.exercises.length - 1];
  return [{ ...w2, current: ex.key }, ex];
}

function nextPlanned(w: Workout): WorkoutExercise | undefined {
  return w.exercises.find((e) => pendingSets(e).length) ?? w.exercises.find((e) => e.sets.length === 0) ?? w.exercises[0];
}

function lastSetOf(ex: WorkoutExercise | undefined): LoggedSet | undefined {
  const done = ex ? doneSets(ex) : [];
  return done[done.length - 1];
}

/** "1 warm-up + 3 × 8 at 80 kg" for the remaining plan of an exercise. */
export function planSummary(ex: WorkoutExercise, unit: 'kg' | 'lb'): string {
  const left = pendingSets(ex);
  if (!left.length) return '';
  const warm = left.filter((s) => s.type === 'warmup').length;
  const work = left.filter((s) => s.type !== 'warmup');
  const p = work[0] ?? left[0];
  const n = work.length || left.length;
  const bits: string[] = [];
  const reps = p.reps ?? (p.rep_min != null && p.rep_max != null && p.rep_min !== p.rep_max ? `${p.rep_min}–${p.rep_max}` : p.rep_min ?? p.rep_max);
  if (reps != null) bits.push(`${n} × ${reps}`);
  else if (p.duration_seconds != null) bits.push(`${n} × ${formatDuration(p.duration_seconds)}`);
  else bits.push(`${n} set${n === 1 ? '' : 's'}`);
  if (p.weight_kg) bits.push(`at ${formatWeight(p.weight_kg, unit)}`);
  return (warm && work.length ? `${warm} warm-up + ` : '') + bits.join(' ');
}

/**
 * Where to go after a set: in a superset, alternate to the next exercise of the group that still
 * has planned sets (A1 → B1 → A2 → B2); otherwise stay until the exercise is done, then move on.
 */
function advanceAfter(w: Workout, exKey: string, unit: 'kg' | 'lb'): { workout: Workout; note: string } {
  const ex = findEx(w, exKey);
  if (!ex) return { workout: w, note: '' };
  const i = w.exercises.findIndex((e) => e.key === exKey);
  let next: WorkoutExercise | undefined;
  let superset = false;
  if (ex.superset_id != null) {
    const ring = [...w.exercises.slice(i + 1), ...w.exercises.slice(0, i + 1)].filter((e) => e.superset_id === ex.superset_id);
    next = ring.find((e) => pendingSets(e).length);
    superset = Boolean(next && next.key !== ex.key);
  }
  if (!next) {
    if (pendingSets(ex).length) return { workout: w, note: '' };
    next = [...w.exercises.slice(i + 1), ...w.exercises.slice(0, i)].find((e) => pendingSets(e).length);
  }
  if (!next) {
    const anyPlanned = w.exercises.some((e) => e.planned_sets);
    return { workout: w, note: anyPlanned ? '. Plan complete! Say "I\'m done" to finish' : '' };
  }
  if (next.key === ex.key) return { workout: w, note: '' };
  const plan = planSummary(next, unit);
  const label = superset ? 'Superset, next' : 'Next';
  return { workout: { ...w, current: next.key }, note: `. ${label}: ${shortTitle(next.title)}${plan && !superset ? `, ${plan}` : ''}` };
}

interface SetValues {
  weight_kg?: number | null;
  reps?: number | null;
  duration_seconds?: number | null;
  distance_meters?: number | null;
  type?: SetType | null;
  rpe?: number | null;
}

const saidStrength = (v: SetValues) => v.weight_kg != null || v.reps != null;

/** Tick the next `n` planned sets of an exercise, using what was said and the plan for the rest. */
function completePlanned(w: Workout, ex: WorkoutExercise, vals: SetValues, transcript: string, settings: Settings, n = 1): ApplyResult {
  const unit = settings.unit;
  const fail = (message: string): ApplyResult => ({ workout: w, message, ok: false, changed: false });
  const type = ex.ex_type;
  // Weight/reps said while a timed/cardio exercise is current ("77 kilos 10 reps" during the
  // treadmill): it belongs to the next strength exercise of the plan, never to the treadmill.
  if (saidStrength(vals) && !usesReps(type) && !usesWeight(type)) {
    const target = w.exercises.find((e) => e.key !== ex.key && pendingSets(e).length && (usesReps(e.ex_type) || usesWeight(e.ex_type)));
    if (!target) return fail(`${shortTitle(ex.title)} is timed. Say the exercise name with the set, e.g. "bench press 60 kilos 10 reps".`);
    return completePlanned({ ...w, current: target.key }, target, vals, transcript, settings, n);
  }
  let sets = ex.sets;
  let lastId = '';
  let done = 0;
  for (let k = 0; k < n; k++) {
    const p = sets.find((s) => s.pending);
    if (!p) break;
    const prev = [...sets].reverse().find(isDone);
    const range = settings.rangeReps === 'max' ? p.rep_max ?? p.rep_min : p.rep_min ?? p.rep_max;
    const weight = vals.weight_kg ?? p.weight_kg ?? prev?.weight_kg ?? null;
    const reps = vals.reps ?? p.reps ?? range ?? prev?.reps ?? null;
    const duration = vals.duration_seconds ?? p.duration_seconds ?? prev?.duration_seconds ?? null;
    if (usesReps(type) && reps == null) return fail(`How many reps? Say e.g. "done, 10 reps".`);
    if (type === 'weight_reps' && weight == null) return fail(`What weight for ${shortTitle(ex.title)}? Say e.g. "done, 60 kilos".`);
    if (usesDuration(type) && duration == null) return fail(`How long? Say e.g. "${shortTitle(ex.title).toLowerCase()} 20 minutes".`);
    const filled: LoggedSet = {
      ...p,
      pending: false,
      type: vals.type ?? p.type,
      weight_kg: usesWeight(type) ? weight : null,
      reps: usesReps(type) ? reps : null,
      duration_seconds: usesDuration(type) ? duration : null,
      distance_meters: usesDistance(type) ? vals.distance_meters ?? p.distance_meters ?? null : null,
      rpe: vals.rpe ?? p.rpe ?? null,
      transcript,
    };
    sets = sets.map((s) => (s.id === p.id ? filled : s));
    lastId = p.id;
    done++;
  }
  if (!done) return fail('No planned set left here');
  const ex2 = { ...ex, sets };
  const filled = sets.find((s) => s.id === lastId)!;
  const w2 = { ...replaceEx(w, ex2), current: ex.key, last_set: { ex: ex.key, set: lastId } };
  const { workout, note } = advanceAfter(w2, ex.key, unit);
  return { workout, message: summary(ex2, filled, unit, done) + note, ok: true, changed: true };
}

/** Tick a planned set by tapping it (values exactly as planned). */
export function completeSetById(w: Workout, exKey: string, setId: string, settings: Settings): ApplyResult {
  const ex = findEx(w, exKey);
  const p = ex?.sets.find((s) => s.id === setId && s.pending);
  if (!ex || !p) return { workout: w, message: '', ok: false, changed: false };
  // Move the tapped set to the front of the queue, then complete it.
  const reordered = { ...ex, sets: [...ex.sets.filter((s) => !s.pending), p, ...ex.sets.filter((s) => s.pending && s.id !== setId)] };
  return completePlanned(replaceEx(w, reordered), reordered, {}, 'tapped', settings);
}

function replaceEx(w: Workout, ex: WorkoutExercise): Workout {
  return { ...w, exercises: w.exercises.map((e) => (e.key === ex.key ? ex : e)) };
}

/** Set number as shown in the list: warm-ups are not counted. */
export function setNumber(ex: WorkoutExercise, setId: string): number {
  let n = 0;
  for (const x of ex.sets) {
    if (x.type !== 'warmup') n++;
    if (x.id === setId) return n;
  }
  return n;
}

function summary(ex: WorkoutExercise, s: LoggedSet, unit: 'kg' | 'lb', n = 1): string {
  const what = describeSet(s, unit) || 'set';
  const where = s.type === 'warmup' ? '' : ` — set ${setNumber(ex, s.id)}`;
  return `${shortTitle(ex.title)}: ${what}${n > 1 ? ` ×${n} sets` : ''}${where}`;
}

/** What an undo took back, comparing the state before and after. */
export function describeUndo(before: Workout, after: Workout, unit: 'kg' | 'lb'): string {
  const removed: string[] = [];
  for (const e of before.exercises) {
    const kept = new Set(after.exercises.find((x) => x.key === e.key)?.sets.map((s) => s.id) ?? []);
    const gone = e.sets.filter((s) => !kept.has(s.id));
    if (gone.length) removed.push(`${shortTitle(e.title)} ${describeSet(gone[gone.length - 1], unit)}${gone.length > 1 ? ` ×${gone.length}` : ''}`);
  }
  if (removed.length) return `Removed: ${removed.join('; ')}`;
  for (const e of before.exercises) {
    const a = after.exercises.find((x) => x.key === e.key);
    const reopened = e.sets.filter((s) => !s.pending && a?.sets.find((x) => x.id === s.id)?.pending);
    if (reopened.length) return `Undone: ${shortTitle(e.title)} set ${setNumber(e, reopened[reopened.length - 1].id)} is open again`;
  }
  for (const e of before.exercises) {
    const a = after.exercises.find((x) => x.key === e.key);
    const changed = e.sets.find((s) => {
      const t = a?.sets.find((x) => x.id === s.id);
      return t && JSON.stringify({ ...t, transcript: 0 }) !== JSON.stringify({ ...s, transcript: 0 });
    });
    if (changed) return `Undid change: ${shortTitle(e.title)} back to ${describeSet(a!.sets.find((x) => x.id === changed.id)!, unit)}`;
  }
  return 'Undone';
}

export function shortTitle(title: string): string {
  return title.replace(/\s*\((barbell|machine)\)\s*$/i, '');
}

function weightFor(a: Action, ex: { title: string }, settings: Settings): number | null {
  if (a.weight == null) return null;
  let kg = toKg(a.weight, a.unit ?? settings.unit);
  if (settings.dumbbellTotal && isDumbbell(ex.title) && kg > 0) kg *= 2;
  return round(kg, 0.001);
}

export function applyAction(w: Workout, a: Action, ctx: ApplyContext): ApplyResult {
  const unit = ctx.settings.unit;
  const fail = (message: string): ApplyResult => ({ workout: w, message, ok: false, changed: false });

  switch (a.kind) {
    case 'finish':
      return { workout: w, message: 'Finishing workout', ok: true, finish: true, changed: false };

    case 'undo':
      // Handled by the caller (needs the undo stack).
      return fail('Nothing to undo');

    case 'next_exercise': {
      if (!w.exercises.length) return fail('No exercises yet. Say an exercise name.');
      const i = w.exercises.findIndex((e) => e.key === w.current);
      const next = w.exercises.slice(i + 1).find(() => true) ?? w.exercises.find((e) => e.sets.length === 0);
      if (!next) return fail('That was the last exercise');
      return { workout: { ...w, current: next.key }, message: `Next: ${shortTitle(next.title)}`, ok: true, changed: true };
    }

    case 'switch_exercise': {
      if (!ctx.exercise) return fail(ctx.unresolvedName ? `I don't know "${ctx.unresolvedName}"` : 'Which exercise?');
      const [w2, ex] = ensureExercise(w, ctx.exercise);
      return { workout: { ...w2, current: ex.key }, message: `Now: ${shortTitle(ex.title)}`, ok: true, changed: true };
    }

    case 'repeat_last': {
      const cur = findEx(w, w.current);
      if (cur && pendingSets(cur).length) {
        const lastHere = lastSetOf(cur);
        const vals: SetValues = lastHere
          ? { weight_kg: lastHere.weight_kg, reps: lastHere.reps, duration_seconds: lastHere.duration_seconds, distance_meters: lastHere.distance_meters, type: lastHere.type === 'warmup' ? 'normal' : lastHere.type, rpe: lastHere.rpe }
          : {};
        return completePlanned(w, cur, vals, ctx.transcript, ctx.settings, Math.max(1, Math.min(a.count ?? 1, 10)));
      }
      const ex = findEx(w, w.last_set?.ex ?? null) ?? cur;
      const last = ex && (ex.sets.find((s) => s.id === w.last_set?.set && !s.pending) ?? lastSetOf(ex));
      if (!ex || !last) return fail('No set to repeat yet');
      const n = Math.max(1, Math.min(a.count ?? 1, 10));
      const added: LoggedSet[] = Array.from({ length: n }, () => ({ ...last, id: uid('s'), transcript: ctx.transcript }));
      const ex2 = { ...ex, sets: [...doneSets(ex), ...added, ...pendingSets(ex)] };
      const lastAdded = added[added.length - 1];
      return {
        workout: { ...replaceEx(w, ex2), current: ex.key, last_set: { ex: ex.key, set: lastAdded.id } },
        message: summary(ex2, lastAdded, unit, n),
        ok: true,
        changed: true,
      };
    }

    case 'complete_set':
    case 'complete_exercise':
    case 'skip_set':
    case 'skip_exercise': {
      let w2 = w;
      let ex: WorkoutExercise | undefined;
      if (ctx.exercise) [w2, ex] = ensureExercise(w, ctx.exercise);
      else if (ctx.unresolvedName) return fail(`I don't know the exercise "${ctx.unresolvedName}". Try the name as it is in Hevy.`);
      else {
        ex = findEx(w, w.current);
        // "done" with nothing planned here: use the next exercise that still has a plan.
        if (!ex || !pendingSets(ex).length) ex = w.exercises.find((e) => pendingSets(e).length) ?? ex;
      }
      if (!ex) return fail('Nothing planned yet. Start a routine, or say the set, e.g. "bench 60 kilos 10 reps".');
      const left = pendingSets(ex);

      if (a.kind === 'skip_set' || a.kind === 'skip_exercise') {
        if (!left.length) return fail(`No planned sets left for ${shortTitle(ex.title)}`);
        const drop = new Set((a.kind === 'skip_set' ? left.slice(0, 1) : left).map((s) => s.id));
        const ex2 = { ...ex, sets: ex.sets.filter((s) => !drop.has(s.id)) };
        const base = { ...replaceEx(w2, ex2), current: ex.key };
        const { workout, note } = advanceAfter(base, ex.key, unit);
        const what = a.kind === 'skip_set' ? `Skipped a set of ${shortTitle(ex.title)}` : `Skipped ${shortTitle(ex.title)}`;
        return { workout, message: what + note, ok: true, changed: true };
      }

      const vals: SetValues = {
        weight_kg: weightFor(a, ex, ctx.settings),
        reps: a.reps != null ? Math.round(a.reps) : null,
        duration_seconds: a.duration_seconds != null ? Math.round(a.duration_seconds) : null,
        distance_meters: a.distance_meters != null ? Math.round(a.distance_meters) : null,
        type: a.set_type ?? null,
        rpe: clampRpe(a.rpe),
      };
      if (!left.length) {
        const said = vals.weight_kg != null || vals.reps != null || vals.duration_seconds != null || vals.distance_meters != null;
        if (said) return applyAction(w2, { ...a, kind: 'add_set' }, { ...ctx, exercise: ctx.exercise ?? { id: ex.template_id, title: ex.title, type: ex.ex_type } });
        const asked = { ...w2, current: ex.key };
        const ask = (message: string): ApplyResult => ({ workout: asked, message, ok: false, changed: false });
        if (usesDuration(ex.ex_type)) return ask(`How long? Say e.g. "${shortTitle(ex.title).toLowerCase()} 20 minutes".`);
        return ask(`Nothing planned for ${shortTitle(ex.title)}. Say the set, e.g. "60 kilos 10 reps".`);
      }
      const n = a.kind === 'complete_exercise' ? left.length : Math.max(1, Math.min(a.count ?? 1, left.length));
      return completePlanned(w2, ex, vals, ctx.transcript, ctx.settings, n);
    }

    case 'edit_last': {
      const ex = findEx(w, w.last_set?.ex ?? null);
      const target = ex?.sets.find((s) => s.id === w.last_set?.set);
      if (!ex || !target) return fail('No set to change yet');
      const next: LoggedSet = { ...target, transcript: [target.transcript, ctx.transcript].filter(Boolean).join(' → ') };
      if (a.weight != null) next.weight_kg = weightFor(a, ex, ctx.settings);
      if (a.reps != null) next.reps = Math.round(a.reps);
      if (a.set_type) next.type = a.set_type;
      if (a.rpe != null) next.rpe = clampRpe(a.rpe);
      if (a.duration_seconds != null) next.duration_seconds = Math.round(a.duration_seconds);
      if (a.distance_meters != null) next.distance_meters = Math.round(a.distance_meters);
      const ex2 = { ...ex, sets: ex.sets.map((s) => (s.id === target.id ? next : s)) };
      return { workout: replaceEx(w, ex2), message: `Changed: ${summary(ex2, next, unit)}`, ok: true, changed: true };
    }

    case 'add_set': {
      let w2 = w;
      let ex: WorkoutExercise | undefined;
      if (ctx.exercise) [w2, ex] = ensureExercise(w, ctx.exercise);
      else if (ctx.unresolvedName) return fail(`I don't know the exercise "${ctx.unresolvedName}". Try the name as it is in Hevy.`);
      else {
        ex = findEx(w, w.current) ?? nextPlanned(w);
        if (!ex) return fail('Which exercise? Say e.g. "bench press, 60 kilos, 10 reps".');
        w2 = { ...w, current: ex.key };
      }
      if (pendingSets(ex).length) {
        return completePlanned(
          w2,
          ex,
          {
            weight_kg: weightFor(a, ex, ctx.settings),
            reps: a.reps != null ? Math.round(a.reps) : null,
            duration_seconds: a.duration_seconds != null ? Math.round(a.duration_seconds) : null,
            distance_meters: a.distance_meters != null ? Math.round(a.distance_meters) : null,
            type: a.set_type ?? null,
            rpe: clampRpe(a.rpe),
          },
          ctx.transcript,
          ctx.settings,
          Math.max(1, Math.min(a.count ?? 1, 10)),
        );
      }
      // Asking back ("How many reps?") keeps the exercise current, so the answer lands on it.
      const asked = { ...w2, current: ex.key };
      const ask = (message: string): ApplyResult => ({ workout: asked, message, ok: false, changed: false });
      const prev = lastSetOf(ex);
      let weight = weightFor(a, ex, ctx.settings);
      let reps = a.reps != null ? Math.round(a.reps) : null;
      const type = ex.ex_type;
      // Fill in what was not said from the previous set of this exercise.
      if (usesWeight(type) && weight == null && prev?.weight_kg != null) weight = prev.weight_kg;
      if (usesReps(type) && reps == null && a.duration_seconds == null && prev?.reps != null && a.weight != null) reps = prev.reps;
      if (usesReps(type) && reps == null && a.duration_seconds == null) return ask('How many reps?');
      if (type === 'weight_reps' && weight == null) return ask(`What weight for ${shortTitle(ex.title)}?`);
      if (usesDuration(type) && a.duration_seconds == null && prev?.duration_seconds == null) return ask('How long? Say e.g. "60 seconds".');
      const setType: SetType = a.set_type ?? 'normal';
      const base: Omit<LoggedSet, 'id'> = {
        type: setType,
        weight_kg: usesWeight(type) || weight != null ? weight : null,
        reps: usesReps(type) ? reps : reps ?? null,
        duration_seconds: a.duration_seconds != null ? Math.round(a.duration_seconds) : usesDuration(type) ? prev?.duration_seconds ?? null : null,
        distance_meters: a.distance_meters != null ? Math.round(a.distance_meters) : null,
        rpe: clampRpe(a.rpe),
        transcript: ctx.transcript,
      };
      const n = Math.max(1, Math.min(a.count ?? 1, 10));
      const added: LoggedSet[] = Array.from({ length: n }, () => ({ ...base, id: uid('s') }));
      const ex2 = { ...ex, sets: [...ex.sets, ...added] };
      const lastAdded = added[added.length - 1];
      return {
        workout: { ...replaceEx(w2, ex2), current: ex.key, last_set: { ex: ex.key, set: lastAdded.id } },
        message: summary(ex2, lastAdded, unit, n),
        ok: true,
        changed: true,
      };
    }

    default:
      return fail(
        a.exercise_name === 'several sets'
          ? 'I heard several sets at once. Say one set at a time.'
          : a.exercise_name === 'cancelled'
            ? 'OK, not logged.'
          : `Sorry, I didn't get that. Try e.g. "bench 60 kilos 10 reps".`,
      );
  }
}

/** Remove a set (from the review screen or the list). */
export function deleteSet(w: Workout, exKey: string, setId: string): Workout {
  const exercises = w.exercises.map((e) => (e.key === exKey ? { ...e, sets: e.sets.filter((s) => s.id !== setId) } : e));
  const last_set = w.last_set?.set === setId ? null : w.last_set;
  return { ...w, exercises, last_set };
}

export function updateSet(w: Workout, exKey: string, setId: string, patch: Partial<LoggedSet>): Workout {
  return {
    ...w,
    exercises: w.exercises.map((e) =>
      e.key === exKey ? { ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch, id: s.id } : s)) } : e,
    ),
  };
}

export function removeExercise(w: Workout, exKey: string): Workout {
  const exercises = w.exercises.filter((e) => e.key !== exKey);
  return {
    ...w,
    exercises,
    current: w.current === exKey ? exercises[0]?.key ?? null : w.current,
    last_set: w.last_set?.ex === exKey ? null : w.last_set,
  };
}

export function moveExercise(w: Workout, exKey: string, dir: -1 | 1): Workout {
  const i = w.exercises.findIndex((e) => e.key === exKey);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= w.exercises.length) return w;
  const list = [...w.exercises];
  [list[i], list[j]] = [list[j], list[i]];
  return { ...w, exercises: list };
}

/** Sets actually done (planned-but-open sets don't count). */
export function totalSets(w: Workout): number {
  return w.exercises.reduce((n, e) => n + doneSets(e).length, 0);
}

/** Done + still planned. */
export function plannedTotal(w: Workout): number {
  return w.exercises.reduce((n, e) => n + e.sets.length, 0);
}

/** Duration in minutes, total sets and volume (kg × reps) for summaries. */
export function workoutStats(w: Workout, now = Date.now()) {
  let sets = 0;
  let volume = 0;
  for (const e of w.exercises) {
    for (const s of e.sets) {
      if (s.pending) continue;
      sets++;
      if (s.weight_kg && s.reps && s.type !== 'warmup') volume += s.weight_kg * s.reps;
    }
  }
  const minutes = Math.max(1, Math.round((now - new Date(w.started_at).getTime()) / 60000));
  return { sets, volume: Math.round(volume), minutes, exercises: w.exercises.filter((e) => doneSets(e).length).length };
}

export function formatVolume(kg: number, unit: 'kg' | 'lb'): string {
  const v = unit === 'lb' ? kg / LB_TO_KG : kg;
  return v >= 10000 ? `${(v / 1000).toFixed(1)}k ${unit}` : `${Math.round(v).toLocaleString('en-US')} ${unit}`;
}
