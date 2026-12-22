// Builds the body for POST https://api.hevyapp.com/v1/workouts from a Workout.

import type { Workout } from './types.js';
import { usesDistance, usesDuration, usesReps, usesWeight } from './workout.js';

export interface HevySet {
  type: 'warmup' | 'normal' | 'failure' | 'dropset';
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  custom_metric: number | null;
  rpe: number | null;
}

export interface HevyWorkoutBody {
  workout: {
    title: string;
    description: string;
    start_time: string;
    end_time: string;
    is_private: boolean;
    exercises: {
      exercise_template_id: string;
      superset_id: number | null;
      sets: HevySet[];
    }[];
  };
}

export interface PayloadOptions {
  title: string;
  description: string;
  isPrivate: boolean;
  endTime: Date;
}

export function buildHevyWorkout(w: Workout, o: PayloadOptions): HevyWorkoutBody {
  const start = new Date(w.started_at);
  let end = o.endTime;
  if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 60_000);
  return {
    workout: {
      title: o.title.trim().slice(0, 100) || 'Workout',
      description: o.description.trim().slice(0, 1000),
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      is_private: o.isPrivate,
      exercises: w.exercises
        .map((e) => ({ ...e, sets: e.sets.filter((s) => !s.pending) }))
        .filter((e) => e.sets.length > 0)
        .map((e) => ({
          exercise_template_id: e.template_id,
          superset_id: e.superset_id,
          sets: e.sets.map((s) => ({
            type: s.type,
            weight_kg: usesWeight(e.ex_type) || s.weight_kg ? s.weight_kg ?? 0 : null,
            reps: usesReps(e.ex_type) || s.reps != null ? s.reps : null,
            distance_meters: usesDistance(e.ex_type) || s.distance_meters != null ? s.distance_meters : null,
            duration_seconds: usesDuration(e.ex_type) || s.duration_seconds != null ? s.duration_seconds : null,
            custom_metric: null,
            rpe: s.rpe,
          })),
        })),
    },
  };
}

/** Problems the user must fix on the review screen before saving. */
export function payloadProblems(w: Workout): string[] {
  const out: string[] = [];
  if (!w.exercises.some((e) => e.sets.some((s) => !s.pending))) out.push('No sets logged yet.');
  for (const e of w.exercises) {
    e.sets.filter((s) => !s.pending).forEach((s, i) => {
      const where = `${e.title}, set ${i + 1}`;
      if (usesReps(e.ex_type) && (s.reps == null || s.reps < 0)) out.push(`${where}: reps missing`);
      if (e.ex_type === 'weight_reps' && s.weight_kg == null) out.push(`${where}: weight missing`);
      if (usesDuration(e.ex_type) && s.duration_seconds == null) out.push(`${where}: duration missing`);
    });
  }
  return out;
}
