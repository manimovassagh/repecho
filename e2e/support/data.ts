// Sample Hevy library and routines. The shapes mirror real accounts: a timed warm-up first,
// the same exercise twice, rep ranges, supersets, missing weights, more than one page of exercises.

export const TEMPLATES = [
  ['TREAD', 'Treadmill', 'duration'],
  ['BENCH', 'Bench Press (Barbell)', 'weight_reps'],
  ['BENCHDB', 'Bench Press (Dumbbell)', 'weight_reps'],
  ['SQUAT', 'Squat (Barbell)', 'weight_reps'],
  ['LEGPRESS', 'Leg Press (Machine)', 'weight_reps'],
  ['LATPULL', 'Lat Pulldown (Cable)', 'weight_reps'],
  ['LATRAISE', 'Lateral Raise (Dumbbell)', 'weight_reps'],
  ['REVFLY', 'Rear Delt Reverse Fly (Dumbbell)', 'weight_reps'],
  ['CURL', 'Bicep Curl (Dumbbell)', 'weight_reps'],
  ['PULLUP', 'Pull Up', 'reps_only'],
  ['PLANK', 'Plank', 'duration'],
  ['ROW', 'Rowing Machine', 'distance_duration'],
  // filler so the exercise list spans several pages; the last page holds one we search for
  ...Array.from({ length: 230 }, (_, i) => [`F${i}`, `Filler Movement ${i}`, 'weight_reps']),
  ['CUSTOM', 'Garage Sled Push', 'weight_reps'],
].map(([id, title, type]) => ({ id, title, type, primary_muscle_group: 'other', secondary_muscle_groups: [], is_custom: id === 'CUSTOM' }));

const set = (o: Partial<Record<'weight_kg' | 'reps' | 'duration_seconds', number>> & { type?: string; range?: [number, number] }) => ({
  type: o.type ?? 'normal',
  weight_kg: o.weight_kg ?? null,
  reps: o.reps ?? null,
  rep_range: o.range ? { start: o.range[0], end: o.range[1] } : null,
  duration_seconds: o.duration_seconds ?? null,
  distance_meters: null,
  custom_metric: null,
});
const ex = (id: string, sets: ReturnType<typeof set>[], superset_id: number | null = null) => ({
  index: 0,
  title: TEMPLATES.find((t) => t.id === id)!.title,
  exercise_template_id: id,
  superset_id,
  sets,
});

export const ROUTINES = [
  {
    id: 'r-dropin',
    title: 'Drop In',
    folder_id: null,
    updated_at: '2026-12-01T00:00:00Z',
    exercises: [
      ex('TREAD', [set({ type: 'warmup', duration_seconds: 480 })]),
      ex('LEGPRESS', [set({ type: 'warmup', weight_kg: 77, reps: 10 }), set({ weight_kg: 150, range: [10, 14] }), set({ weight_kg: 150, range: [10, 14] })]),
      ex('LATRAISE', [set({ weight_kg: 15, range: [12, 25] }), set({ weight_kg: 15, range: [12, 25] })], 1),
      ex('REVFLY', [set({ weight_kg: 12.5, range: [12, 25] }), set({ weight_kg: 12.5, range: [12, 25] })], 1),
      ex('TREAD', [set({ duration_seconds: 600 })]),
    ],
  },
  {
    id: 'r-long',
    title: 'A very long routine name that goes on, Monday | Incline Press, Lats, Quads and everything else',
    folder_id: null,
    updated_at: '2026-12-01T00:00:00Z',
    exercises: ['BENCH', 'BENCHDB', 'SQUAT', 'LATPULL', 'CURL', 'LATRAISE'].map((id) => ex(id, [set({ weight_kg: 40, reps: 10 })])),
  },
  { id: 'r-noweight', title: 'No Weights Yet', folder_id: null, updated_at: '2026-12-01T00:00:00Z', exercises: [ex('CURL', [set({ range: [10, 12] }), set({ range: [10, 12] })])] },
];
