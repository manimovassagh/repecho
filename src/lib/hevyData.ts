// Exercise templates and routines, cached per user in localStorage so we only
// spend the shared Hevy rate limit once a week per user.

import type { ExerciseTemplate } from '../../shared/types';
import { ApiError, hevyGet } from './api';
import { cacheGet, cacheSet } from './storage';

interface Paged {
  page: number;
  page_count: number;
}

export interface RoutineSet {
  type: string;
  weight_kg: number | null;
  reps: number | null;
  duration_seconds?: number | null;
  distance_meters?: number | null;
  rep_range?: { start: number | null; end: number | null } | null;
}
export interface RoutineExercise {
  index: number;
  title: string;
  exercise_template_id: string;
  superset_id: number | null;
  sets: RoutineSet[];
}
export interface Routine {
  id: string;
  title: string;
  folder_id: number | null;
  updated_at: string;
  exercises: RoutineExercise[];
}

const WEEK = 7 * 24 * 3600_000;
const HOUR = 3600_000;
// v2: routine sets now include distance and rep ranges
const ROUTINE_CACHE = 'routines2';

async function allPages<T>(path: string, key: string, pageSize: number, maxPages: number): Promise<T[]> {
  const out: T[] = [];
  let size = pageSize;
  for (let page = 1; page <= maxPages; page++) {
    let r: Paged & Record<string, unknown>;
    try {
      r = await hevyGet<Paged & Record<string, unknown>>(path, { page, pageSize: size });
    } catch (e) {
      // Some endpoints cap pageSize at 10; fall back once.
      if (e instanceof ApiError && e.status === 400 && size > 10 && page === 1) {
        size = 10;
        page = 0;
        continue;
      }
      // Hevy answers 404 for a page past the end.
      if (e instanceof ApiError && e.status === 404 && page > 1) break;
      throw e;
    }
    const items = (r[key] as T[] | undefined) ?? [];
    out.push(...items);
    if (page >= (r.page_count ?? 1) || items.length === 0) break;
  }
  return out;
}

export async function getTemplates(userId: string, force = false): Promise<ExerciseTemplate[]> {
  const key = `templates.${userId}`;
  if (!force) {
    const c = cacheGet<ExerciseTemplate[]>(key, WEEK);
    if (c?.length) return c;
  }
  const raw = await allPages<ExerciseTemplate>('exercise_templates', 'exercise_templates', 100, 60);
  const slim = raw.map((t) => ({ id: t.id, title: t.title, type: t.type, primary_muscle_group: t.primary_muscle_group, is_custom: t.is_custom }));
  cacheSet(key, slim);
  return slim;
}

export async function getRoutines(userId: string, force = false): Promise<Routine[]> {
  const key = `${ROUTINE_CACHE}.${userId}`;
  if (!force) {
    const c = cacheGet<Routine[]>(key, HOUR);
    if (c) return c;
  }
  const raw = await allPages<Routine>('routines', 'routines', 10, 10);
  const slim = raw.map((r) => ({
    id: r.id,
    title: r.title,
    folder_id: r.folder_id,
    updated_at: r.updated_at,
    exercises: (r.exercises ?? []).map((e) => ({
      index: e.index,
      title: e.title,
      exercise_template_id: e.exercise_template_id,
      superset_id: e.superset_id ?? null,
      sets: (e.sets ?? []).map((s) => ({
        type: s.type,
        weight_kg: s.weight_kg ?? null,
        reps: s.reps ?? null,
        duration_seconds: s.duration_seconds ?? null,
        distance_meters: s.distance_meters ?? null,
        rep_range: s.rep_range ?? null,
      })),
    })),
  }));
  cacheSet(key, slim);
  return slim;
}
