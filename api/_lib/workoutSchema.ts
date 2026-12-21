import { z } from 'zod';

const num = z.number().finite();
const set = z
  .object({
    type: z.enum(['warmup', 'normal', 'failure', 'dropset']),
    weight_kg: num.min(0).max(2000).nullable(),
    reps: z.number().int().min(0).max(1000).nullable(),
    distance_meters: z.number().int().min(0).max(1_000_000).nullable(),
    duration_seconds: z.number().int().min(0).max(86_400).nullable(),
    custom_metric: num.nullable(),
    rpe: z.union([z.literal(6), z.literal(7), z.literal(7.5), z.literal(8), z.literal(8.5), z.literal(9), z.literal(9.5), z.literal(10)]).nullable(),
  })
  .strict();

/** What the browser may send to POST /v1/workouts through our proxy. */
export const WorkoutBody = z
  .object({
    workout: z
      .object({
        title: z.string().min(1).max(100),
        description: z.string().max(1000),
        start_time: z.string().datetime(),
        end_time: z.string().datetime(),
        is_private: z.boolean(),
        exercises: z
          .array(
            z
              .object({
                exercise_template_id: z.string().min(1).max(64),
                superset_id: z.number().int().nullable(),
                notes: z.string().max(1000).nullable(),
                sets: z.array(set).min(1).max(100),
              })
              .strict(),
          )
          .min(1)
          .max(100),
      })
      .strict(),
  })
  .strict();
