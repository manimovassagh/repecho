// Types shared by the frontend, the serverless functions and the tests.

export type SetType = 'warmup' | 'normal' | 'failure' | 'dropset';
export const SET_TYPES: readonly SetType[] = ['warmup', 'normal', 'failure', 'dropset'];

export type Unit = 'kg' | 'lb';

/** Hevy exercise template types (what fields a set has). */
export type ExerciseType =
  | 'weight_reps'
  | 'reps_only'
  | 'bodyweight_reps'
  | 'bodyweight_assisted_reps'
  | 'duration'
  | 'weight_duration'
  | 'distance_duration'
  | 'short_distance_weight'
  | (string & {});

export interface ExerciseTemplate {
  id: string;
  title: string;
  type: ExerciseType;
  primary_muscle_group?: string;
  equipment?: string;
  is_custom?: boolean;
}

export type ActionKind =
  | 'add_set' // log one (or `count`) new set(s)
  | 'edit_last' // correct the last logged set ("no, 11")
  | 'repeat_last' // "same again"
  | 'undo' // remove the last change
  | 'switch_exercise' // "now squats"
  | 'next_exercise' // "next exercise"
  | 'finish' // "I'm done"
  | 'complete_set' // "done", "done, 8", "treadmill done": tick the next planned set
  | 'complete_exercise' // "all done", "finished bench": tick all planned sets of an exercise
  | 'skip_set' // "skip": drop the next planned set
  | 'skip_exercise' // "skip this exercise", "skip curls"
  | 'unknown';

/** One thing the user asked for. Produced by the local parser or by the LLM. */
export interface Action {
  kind: ActionKind;
  /** Exercise template id, when already resolved. */
  exercise_id?: string | null;
  /** Exercise as spoken, to be matched against templates. */
  exercise_name?: string | null;
  weight?: number | null;
  unit?: Unit | null;
  reps?: number | null;
  set_type?: SetType | null;
  rpe?: number | null;
  duration_seconds?: number | null;
  distance_meters?: number | null;
  /** How many identical sets (e.g. "3 sets of 10"). */
  count?: number | null;
}

export interface LoggedSet {
  id: string;
  type: SetType;
  weight_kg: number | null;
  reps: number | null;
  duration_seconds: number | null;
  distance_meters: number | null;
  rpe: number | null;
  /** What the user said, shown on the review screen. */
  transcript?: string;
  /** Planned (from a routine) but not done yet. Never sent to Hevy. */
  pending?: boolean;
  /** Planned rep range from the routine, e.g. 10–15. */
  rep_min?: number | null;
  rep_max?: number | null;
}

export interface WorkoutExercise {
  key: string;
  template_id: string;
  title: string;
  ex_type: ExerciseType;
  superset_id: number | null;
  sets: LoggedSet[];
  /** Planned set count from the routine, if any (for the "next exercise" hint). */
  planned_sets?: number;
}

export interface LogEntry {
  at: string;
  text: string;
  result: string;
  ok: boolean;
}

export interface Workout {
  id: string;
  title: string;
  routine_id: string | null;
  started_at: string;
  exercises: WorkoutExercise[];
  current: string | null;
  last_set: { ex: string; set: string } | null;
  log: LogEntry[];
}

export interface Settings {
  unit: Unit;
  /** Log dumbbell weights as the total of both dumbbells (say 20, log 40). */
  dumbbellTotal: boolean;
  voiceFeedback: boolean;
  keepAwake: boolean;
  /** Reps logged by a plain "done" when the routine has a rep range (10–15). */
  rangeReps: 'min' | 'max';
}

export const DEFAULT_SETTINGS: Settings = {
  unit: 'kg',
  dumbbellTotal: false,
  voiceFeedback: true,
  keepAwake: true,
  rangeReps: 'min',
};

/** Request body of POST /api/parse */
export interface ParseRequest {
  text: string;
  unit: Unit;
  current: { id: string; title: string } | null;
  last_set: { exercise: string; weight: number | null; reps: number | null } | null;
  /** Exercises the user is likely talking about (routine + fuzzy matches). */
  candidates: { id: string; title: string }[];
}

export interface ParseResponse {
  actions: Action[];
}
