import type { ExerciseTemplate } from '../shared/types.js';

// A slice of Hevy's built-in exercise library (titles as Hevy names them).
const raw: [string, string][] = [
  ['Bench Press (Barbell)', 'weight_reps'],
  ['Bench Press (Dumbbell)', 'weight_reps'],
  ['Bench Press (Smith Machine)', 'weight_reps'],
  ['Incline Bench Press (Barbell)', 'weight_reps'],
  ['Incline Bench Press (Dumbbell)', 'weight_reps'],
  ['Decline Bench Press (Barbell)', 'weight_reps'],
  ['Chest Fly (Dumbbell)', 'weight_reps'],
  ['Chest Fly (Machine)', 'weight_reps'],
  ['Cable Fly Crossovers', 'weight_reps'],
  ['Squat (Barbell)', 'weight_reps'],
  ['Front Squat', 'weight_reps'],
  ['Goblet Squat', 'weight_reps'],
  ['Bulgarian Split Squat', 'weight_reps'],
  ['Leg Press (Machine)', 'weight_reps'],
  ['Leg Extension (Machine)', 'weight_reps'],
  ['Lying Leg Curl (Machine)', 'weight_reps'],
  ['Seated Leg Curl (Machine)', 'weight_reps'],
  ['Deadlift (Barbell)', 'weight_reps'],
  ['Romanian Deadlift (Barbell)', 'weight_reps'],
  ['Romanian Deadlift (Dumbbell)', 'weight_reps'],
  ['Hip Thrust (Barbell)', 'weight_reps'],
  ['Standing Calf Raise (Machine)', 'weight_reps'],
  ['Lat Pulldown (Cable)', 'weight_reps'],
  ['Lat Pulldown - Close Grip (Cable)', 'weight_reps'],
  ['Seated Cable Row - V Grip (Cable)', 'weight_reps'],
  ['Bent Over Row (Barbell)', 'weight_reps'],
  ['Dumbbell Row', 'weight_reps'],
  ['Single Arm Cable Row', 'weight_reps'],
  ['T Bar Row', 'weight_reps'],
  ['Pull Up', 'reps_only'],
  ['Pull Up (Weighted)', 'weight_reps'],
  ['Pull Up (Assisted)', 'bodyweight_assisted_reps'],
  ['Chin Up', 'reps_only'],
  ['Push Up', 'reps_only'],
  ['Overhead Press (Barbell)', 'weight_reps'],
  ['Overhead Press (Dumbbell)', 'weight_reps'],
  ['Shoulder Press (Machine Plates)', 'weight_reps'],
  ['Lateral Raise (Dumbbell)', 'weight_reps'],
  ['Lateral Raise (Cable)', 'weight_reps'],
  ['Face Pull', 'weight_reps'],
  ['Rear Delt Reverse Fly (Dumbbell)', 'weight_reps'],
  ['Bicep Curl (Barbell)', 'weight_reps'],
  ['Bicep Curl (Dumbbell)', 'weight_reps'],
  ['Bicep Curl (Cable)', 'weight_reps'],
  ['Hammer Curl (Dumbbell)', 'weight_reps'],
  ['Preacher Curl (Barbell)', 'weight_reps'],
  ['EZ Bar Biceps Curl', 'weight_reps'],
  ['Triceps Pushdown', 'weight_reps'],
  ['Triceps Rope Pushdown', 'weight_reps'],
  ['Skullcrusher (Barbell)', 'weight_reps'],
  ['Triceps Dip', 'reps_only'],
  ['Overhead Triceps Extension (Cable)', 'weight_reps'],
  ['Plank', 'duration'],
  ['Crunch', 'reps_only'],
  ['Hanging Leg Raise', 'reps_only'],
  ['Running', 'distance_duration'],
];

export const TEMPLATES: ExerciseTemplate[] = raw.map(([title, type], i) => ({
  id: `T${String(i).padStart(3, '0')}`,
  title,
  type,
}));

export const byTitle = (title: string) => {
  const t = TEMPLATES.find((x) => x.title === title);
  if (!t) throw new Error(`no fixture ${title}`);
  return t;
};
