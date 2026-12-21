import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Action, ParseRequest } from '../../shared/types.js';

// Small, fast model: one short transcript in, a few JSON actions out.
export const MODEL = 'claude-haiku-5-5';

const ActionSchema = z.object({
  kind: z.enum(['add_set', 'edit_last', 'repeat_last', 'undo', 'switch_exercise', 'next_exercise', 'finish', 'unknown']),
  exercise_id: z.string().nullable().describe('id from the candidate list, or null'),
  exercise_name: z.string().nullable().describe('exercise as spoken when no candidate fits, else null'),
  weight: z.number().nullable(),
  unit: z.enum(['kg', 'lb']).nullable(),
  reps: z.number().nullable(),
  set_type: z.enum(['warmup', 'normal', 'failure', 'dropset']).nullable(),
  rpe: z.number().nullable(),
  duration_seconds: z.number().nullable(),
  distance_meters: z.number().nullable(),
  count: z.number().nullable().describe('number of identical sets, null for one'),
});

const Output = z.object({ actions: z.array(ActionSchema) });

const SYSTEM = `You turn what a lifter says during a gym workout into logging actions for a workout tracker.
The text comes from speech recognition, so expect misheard words ("lap pull down" = lat pulldown, "for" may be "4", "to" may be "2").

Actions:
- add_set: a set was done. Fill weight/unit/reps (and set_type, rpe, duration_seconds, distance_meters when said). Leave exercise null when the user did not name one (the current exercise is meant).
- edit_last: correct the previous set ("no, 11" / "make that 22.5"). Only fill the fields that change.
- repeat_last: "same again", "one more", "another set". count = how many.
- undo: delete/remove/scratch the last set.
- switch_exercise: user names an exercise without numbers ("now squats").
- next_exercise: "next", "move on".
- finish: the workout is over.
- unknown: nothing workout-related, or impossible to tell.

Rules:
- Exercises: choose exercise_id ONLY from the candidate list, matching equipment if said (dumbbell, barbell, cable, machine...). If none fits, set exercise_id null and put the spoken name in exercise_name.
- Weight unit: use what was said ("kilos", "kg", "pounds", "lbs"). If no unit was said, use the user's default unit.
- "100 for 5", "100 by 5", "100 x 5" = weight 100, reps 5. "3 sets of 10" = count 3, reps 10.
- A bare number after "no"/"actually" changes whichever of weight or reps it is closest to in the last set.
- set_type: "warm up" = warmup, "drop set" = dropset, "to failure" = failure, otherwise null.
- Bodyweight exercises with no weight: weight null.
- Several actions in one utterance are allowed, in order.
- Never invent numbers that were not said.`;

let client: Anthropic | null = null;

export async function llmParse(req: ParseRequest): Promise<Action[]> {
  client ??= new Anthropic({ timeout: 12_000, maxRetries: 1 });
  const ctx = {
    default_unit: req.unit,
    current_exercise: req.current?.title ?? null,
    last_set: req.last_set,
    candidates: req.candidates.map((c) => ({ id: c.id, title: c.title })),
  };
  const msg = await client.messages.parse({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: 'low', format: zodOutputFormat(Output) },
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Context:\n${JSON.stringify(ctx)}\n\nThe lifter said:\n<utterance>${req.text}</utterance>`,
      },
    ],
  });
  if (msg.stop_reason === 'refusal' || !msg.parsed_output) return [{ kind: 'unknown' }];
  const ids = new Set(req.candidates.map((c) => c.id));
  return msg.parsed_output.actions.slice(0, 5).map((a) => ({
    ...a,
    // The model may only pick from what we sent; anything else becomes a name to match.
    exercise_id: a.exercise_id && ids.has(a.exercise_id) ? a.exercise_id : null,
    exercise_name: a.exercise_id && !ids.has(a.exercise_id) ? a.exercise_name ?? null : a.exercise_name,
  }));
}
