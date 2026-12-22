// Utterance -> resolved actions. Local rules first (instant, free, offline);
// the LLM only for what the rules or the exercise matcher are unsure about.

import { confidentMatch, matchExercises } from '../../shared/exerciseMatch';
import { parseLocal } from '../../shared/localParser';
import type { Action, ExerciseTemplate, Settings, Workout } from '../../shared/types';
import { aiParse } from './api';

/**
 * Pick the speech-recognition alternative that makes the most sense for a workout:
 * fully understood, with a known exercise and numbers, beats a better-sounding guess.
 */
export function chooseTranscript(alternatives: string[], w: Workout, settings: Settings, templates: ExerciseTemplate[]): string {
  if (alternatives.length <= 1) return alternatives[0] ?? '';
  const inWorkout: ExerciseTemplate[] = w.exercises.map((e) => ({ id: e.template_id, title: e.title, type: e.ex_type }));
  const all = templates.length ? templates : inWorkout;
  const preferred = new Set(inWorkout.map((t) => t.id));
  let best = alternatives[0];
  let bestScore = -Infinity;
  alternatives.forEach((alt, rank) => {
    const r = parseLocal(alt, { unit: settings.unit, last: null });
    let score = -rank * 0.5; // the recognizer's own order still counts
    if (r.confident) score += 2;
    for (const a of r.actions) {
      if (a.kind === 'unknown') score -= 3;
      if (a.weight != null || a.reps != null || a.duration_seconds != null) score += 1;
      if (a.exercise_name) {
        const m = matchExercises(a.exercise_name, all, { preferred });
        score += confidentMatch(m, preferred) ? 2 : m[0] && m[0].score >= 0.6 ? 0.5 : -2;
      }
    }
    if (score > bestScore) {
      best = alt;
      bestScore = score;
    }
  });
  return best;
}

export interface Resolved {
  action: Action;
  exercise: ExerciseTemplate | null;
  unresolvedName: string | null;
}

export interface InterpretResult {
  items: Resolved[];
  via: 'local' | 'ai' | 'local-fallback';
}

function lastSet(w: Workout) {
  const ex = w.exercises.find((e) => e.key === w.last_set?.ex);
  const s = ex?.sets.find((x) => x.id === w.last_set?.set);
  return ex && s ? { ex, s } : null;
}

export async function interpret(
  text: string,
  w: Workout,
  settings: Settings,
  templates: ExerciseTemplate[],
  aiAvailable: boolean,
): Promise<InterpretResult> {
  const inWorkout: ExerciseTemplate[] = w.exercises.map((e) => ({ id: e.template_id, title: e.title, type: e.ex_type }));
  const byId = new Map<string, ExerciseTemplate>();
  for (const t of templates) byId.set(t.id, t);
  for (const t of inWorkout) if (!byId.has(t.id)) byId.set(t.id, t);
  const all = templates.length ? templates : inWorkout;
  const preferred = new Set(inWorkout.map((t) => t.id));

  const last = lastSet(w);
  const local = parseLocal(text, { unit: settings.unit, last: last ? { weight_kg: last.s.weight_kg, reps: last.s.reps } : null });

  let needAi = !local.confident;
  const localResolved: Resolved[] = local.actions.map((a) => {
    if (a.exercise_id) return { action: a, exercise: byId.get(a.exercise_id) ?? null, unresolvedName: null };
    if (!a.exercise_name || a.kind === 'unknown') return { action: a, exercise: null, unresolvedName: null };
    const matches = matchExercises(a.exercise_name, all, { preferred });
    const sure = confidentMatch(matches, preferred);
    if (!sure) needAi = true;
    const fallback = sure ?? (matches[0] && matches[0].score >= 0.6 ? matches[0].template : null);
    return { action: a, exercise: fallback, unresolvedName: fallback ? null : a.exercise_name };
  });

  if (!needAi) return { items: localResolved, via: 'local' };
  if (!aiAvailable) return { items: localResolved, via: 'local-fallback' };

  // Candidates: what is in this workout, then fuzzy matches for the spoken name / whole utterance.
  const names = local.actions.map((a) => a.exercise_name).filter(Boolean) as string[];
  const fuzzy = (names.length ? names : [text]).flatMap((n) => matchExercises(n, all, { preferred, limit: 15 }).map((m) => m.template));
  const seen = new Set<string>();
  const candidates = [...inWorkout, ...fuzzy].filter((t) => !seen.has(t.id) && seen.add(t.id)).slice(0, 40);
  const cur = w.exercises.find((e) => e.key === w.current);

  try {
    const { actions } = await aiParse({
      text,
      unit: settings.unit,
      current: cur ? { id: cur.template_id, title: cur.title } : null,
      last_set: last ? { exercise: last.ex.title, weight: last.s.weight_kg, reps: last.s.reps } : null,
      candidates: candidates.map((c) => ({ id: c.id, title: c.title })),
    });
    const items = actions.map((a): Resolved => {
      if (a.exercise_id && byId.has(a.exercise_id)) return { action: a, exercise: byId.get(a.exercise_id)!, unresolvedName: null };
      if (a.exercise_name) {
        const m = matchExercises(a.exercise_name, all, { preferred })[0];
        return m && m.score >= 0.6
          ? { action: a, exercise: m.template, unresolvedName: null }
          : { action: a, exercise: null, unresolvedName: a.exercise_name };
      }
      return { action: a, exercise: null, unresolvedName: null };
    });
    if (!items.length || items.every((i) => i.action.kind === 'unknown')) {
      // The model gave up; the local guess (if any) is better than nothing.
      if (local.actions.some((a) => a.kind !== 'unknown')) return { items: localResolved, via: 'local-fallback' };
    }
    return { items, via: 'ai' };
  } catch {
    return { items: localResolved, via: 'local-fallback' };
  }
}
