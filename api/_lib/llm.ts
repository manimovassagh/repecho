import { z } from 'zod';
import type { Action, ParseRequest } from '../../shared/types.js';

// Optional AI fallback for sentences the local rules don't understand.
// Uses GitHub Models (free tier, OpenAI-compatible API) with a GitHub token that
// has the "Models: read" permission. Without a token the app uses only the local parser.
const ENDPOINT = 'https://models.github.ai/inference/chat/completions';
export const MODEL = process.env.GITHUB_MODELS_MODEL || 'openai/gpt-4.1-mini';

export const aiAvailable = () => Boolean(process.env.GITHUB_MODELS_TOKEN);

const num = z.number().finite().nullable().catch(null);
const ActionSchema = z.object({
  kind: z
    .enum(['add_set', 'edit_last', 'repeat_last', 'undo', 'switch_exercise', 'next_exercise', 'finish', 'complete_set', 'complete_exercise', 'skip_set', 'skip_exercise', 'unknown'])
    .catch('unknown'),
  exercise_id: z.string().nullable().catch(null),
  exercise_name: z.string().nullable().catch(null),
  weight: num,
  unit: z.enum(['kg', 'lb']).nullable().catch(null),
  reps: num,
  set_type: z.enum(['warmup', 'normal', 'failure', 'dropset']).nullable().catch(null),
  rpe: num,
  duration_seconds: num,
  distance_meters: num,
  count: num,
});
const Output = z.object({ actions: z.array(ActionSchema).max(5) });

const SYSTEM = `You turn what a lifter says during a gym workout into logging actions for a workout tracker.
The text comes from speech recognition, so expect misheard words ("lap pull down" = lat pulldown, "for" may be "4", "to" may be "2").

Reply with JSON only, exactly this shape:
{"actions":[{"kind":"add_set","exercise_id":null,"exercise_name":null,"weight":null,"unit":null,"reps":null,"set_type":null,"rpe":null,"duration_seconds":null,"distance_meters":null,"count":null}]}

kind is one of:
- add_set: a set was done. Fill weight/unit/reps (and set_type, rpe, duration_seconds, distance_meters when said). Leave exercise null when none was named (the current exercise is meant).
- edit_last: correct the previous set ("no, 11" / "make that 22.5"). Only fill the fields that change.
- repeat_last: "same again", "one more", "another set". count = how many.
- undo: delete/remove/scratch the last set.
- switch_exercise: an exercise is named without numbers ("now squats").
- next_exercise: "next", "move on".
- finish: the whole workout is over ("I'm done", "finish workout").
- complete_set: a PLANNED set was done as planned ("done", "did it", "treadmill done"); fill only numbers that were said ("done, 8" = reps 8).
- complete_exercise: all planned sets of the exercise are done ("all done", "finished bench").
- skip_set / skip_exercise: "skip" / "skip this exercise", "skip curls".
- unknown: nothing workout-related, or impossible to tell.

Rules:
- exercise_id must be an id from the candidates list (match equipment if said: dumbbell, barbell, cable, machine). If none fits, exercise_id null and exercise_name = the exercise as spoken.
- unit: "kg" or "lb" as said ("kilos", "pounds", "lbs"); if no unit was said use the default unit.
- "100 for 5", "100 by 5", "100 x 5" = weight 100, reps 5. "3 sets of 10" = count 3, reps 10.
- A bare number after "no"/"actually" changes whichever of weight or reps it is closest to in the last set.
- rpe: "RPE 8", "difficulty 8", "effort 8", "8 out of 10" = rpe 8 (allowed 6–10).
- set_type: "warm up" = warmup, "drop set" = dropset, "to failure" = failure, otherwise null.
- If the sentence contains "delete", "remove", "undo", "cancel" or "scratch that", return a single undo and nothing else.
- If it describes several different sets with different numbers (or sounds like a recording of the app reading sets back), return unknown.
- Never invent numbers that were not said.`;

export async function llmParse(req: ParseRequest): Promise<Action[]> {
  const ctx = {
    default_unit: req.unit,
    current_exercise: req.current?.title ?? null,
    last_set: req.last_set,
    candidates: req.candidates.map((c) => ({ id: c.id, title: c.title })),
  };
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.GITHUB_MODELS_TOKEN}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      max_tokens: 600,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Context: ${JSON.stringify(ctx)}\n\nThe lifter said: <utterance>${req.text}</utterance>` },
      ],
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) throw new Error(`github models ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const data = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? '';
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    return [{ kind: 'unknown' }];
  }
  const parsed = Output.safeParse(json);
  if (!parsed.success) return [{ kind: 'unknown' }];
  const ids = new Set(req.candidates.map((c) => c.id));
  return parsed.data.actions.map((a) => {
    const validId = a.exercise_id && ids.has(a.exercise_id) ? a.exercise_id : null;
    // The model may only pick from what we sent; anything else becomes a name to match.
    return { ...a, exercise_id: validId, exercise_name: validId ? null : a.exercise_name };
  });
}
