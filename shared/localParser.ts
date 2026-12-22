// Fast, offline, rule-based parser for the common phrasings. Anything it is not
// sure about is sent to the LLM (/api/parse) instead.

import { normaliseNumbers } from './numbers.js';
import type { Action, SetType, Unit } from './types.js';

export interface LocalParseContext {
  unit: Unit;
  last?: { weight_kg: number | null; reps: number | null } | null;
}

export interface LocalParseResult {
  actions: Action[];
  /** True when every word was understood (the exercise name still needs matching). */
  confident: boolean;
}

const KG = '(?:kg|kgs|kilo|kilos|kilogram|kilograms|k|kilogrammes)';
const LB = '(?:lb|lbs|pound|pounds|ib|ibs)';
const NUM = '(\\d+(?:\\.\\d+)?)';

const FILLER = new Set([
  'i', 'did', 'just', 'do', 'done', 'please', 'log', 'logged', 'add', 'record', 'with', 'at', 'for', 'and', 'of',
  'on', 'set', 'sets', 'a', 'an', 'the', 'then', 'ok', 'okay', 'um', 'uh', 'so', 'that', 'was', 'it', 'got', 'now',
  'next', 'up', 'to', 'by', 'x', 'times', 'make', 'let', 'lets', "let's", 'go', 'start', 'starting', 'doing', 'weight',
  'reps', 'rep', 'like', 'yeah', 'hey', 'is', 'were', 'more', 'only',
]);

function clean(text: string): string {
  return normaliseNumbers(
    text
      .toLowerCase()
      .replace(/\b(one|1|single)[ -](arm|leg|hand)(ed)?\b/g, 'single $2')
      // RPE / difficulty, incl. how speech recognition spells it.
      .replace(/\b(r\.? ?p\.? ?e|rp|r p|are pee|our pee|arpi|rpe of|difficulty|effort|intensity|exertion|hardness)\b( (of|was|is|at))?/g, 'rpe')
      .replace(/\b(\d+(?:\.\d+)?|[a-z]+) out of (ten|10)\b/g, 'rpe $1')
      .replace(/\btread ?mill\b/g, 'treadmill')
      // Common speech-recognition spellings of set types.
      .replace(/\b(warm|worm|wom|warn|form)[ -]?(up|ups|app|op)\b/g, 'warm up')
      .replace(/\bwarmup(s)?\b/g, 'warm up')
      .replace(/\b(drops?|dropped)[ -]?(set|sets|sad)\b/g, 'drop set')
      .replace(/[’']/g, "'")
      .replace(/(\d)\s*[x×*]\s*(\d)/g, '$1 x $2')
      .replace(/(\d)(kg|kgs|lbs?|k)\b/g, '$1 $2')
      .replace(/(\d+)\s*-\s*(\d+)\s*-\s*(\d+)/g, '$1 $2 $3')
      .replace(/[!?;:"]/g, ' ')
      .replace(/,(?!\d)/g, ' ')
      .replace(/\.(?!\d)/g, ' ')
      .replace(/-/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

const UNDO = /^(undo( that| last( set)?)?|scratch that|delete (that|the last|last)( set| one| 1)?|remove (that|the last|last)( set| one| 1)?|cancel( that| last)?|take that back|oops)$/;
/** A delete/undo word anywhere means: don't log anything new ("bench 20 kg 20 reps delete"). */
const UNDO_ANYWHERE = /\b(undo|delete|deleted|remove|scratch that|cancel|cancel that|take that back|never ?mind|wrong one)\b/;
// "done" alone means "set done" (plan-first). Finishing the workout needs "I'm done", "finish workout", ...
const FINISH = /^(finish|i'?m done|im done|i am done|i am finished|i'?m finished|we'?re done|end|stop|that'?s it|done for today)( (the |my )?(workout|session|training))?( for today)?$|^(finish|end|save|done with) (the |my )?(workout|session|training)$|^(workout|session|training) (done|finished|over|complete)$/;
const SKIP = /^skip(?: (?:this|that|the|next|a))?(?<what> set| 1| one| exercise| (?!set\b|1\b|one\b|exercise\b).+)?$/;
const ALL_DONE = /^(?:all (?:sets )?(?:done|finished|complete)|(?:finished|completed) (?<c>[a-z][a-z ]*)|(?:done|finished) (?:with )?(?:all|everything|all sets)|(?:done|finished) with (?<a>.+)|(?<b>.+?) all (?:sets )?(?:done|finished|complete))$/;
const DONE_WORD = /\b(done|did it|check|checked|completed?|finished|got it)\b/;
const REPEAT = /^(?:same(?: (?:again|one|thing|weight|as (?:before|last(?: time| set)?)|set))*|repeat(?: (?:that|it|last(?: set)?|the last(?: set)?))?|again|1 more(?: set)?|another(?: (?:1|set))?|(?:do it|log it|that) again)(?: (?<n>\d+|twice)(?: more)?(?: times| sets)?)?$/;
const NEXT = /^(next( exercise| one)?|move on|moving on|go to (the )?next( exercise)?)$/;
const CORRECTION = /^(no|nope|wait|sorry|actually|correction|correct that|i meant|i mean|change (that|it|the last( set)?) to|make (that|it) (be )?|that was|it was|should be|should have been)\b\s*(.*)$/;

function setTypeOf(s: string): SetType | null {
  if (/\bwarm ?ups?\b|\bwarming up\b/.test(s)) return 'warmup';
  if (/\bdrop ?sets?\b|\bdrop\b/.test(s)) return 'dropset';
  if (/\b(to |till |until )?failure\b|\bfailed\b|\bfail\b/.test(s)) return 'failure';
  return null;
}

interface Numbers {
  weight: number | null;
  unit: Unit | null;
  reps: number | null;
  count: number | null;
  rpe: number | null;
  duration: number | null;
  distance: number | null;
  bodyweight: boolean;
  bare: number[];
  rest: string;
}

function extractNumbers(s0: string): Numbers {
  let s = ` ${s0} `;
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(s);
    if (m) s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return m;
  };
  const r: Numbers = { weight: null, unit: null, reps: null, count: null, rpe: null, duration: null, distance: null, bodyweight: false, bare: [], rest: '' };

  let m = take(new RegExp(`\\b(?:rpe|rp|our pee|arpi)\\s*(?:of\\s*)?${NUM}\\b|\\b${NUM}\\s*rpe\\b`));
  if (m) r.rpe = Number(m[1] ?? m[2]);

  m = take(new RegExp(`\\b${NUM}\\s*sets?\\s*(?:of)?\\b`));
  if (m) r.count = Number(m[1]);

  m = take(new RegExp(`\\b${NUM}\\s*${KG}\\b`));
  if (m) { r.weight = Number(m[1]); r.unit = 'kg'; }
  if (r.weight === null) {
    m = take(new RegExp(`\\b${NUM}\\s*${LB}\\b`));
    if (m) { r.weight = Number(m[1]); r.unit = 'lb'; }
  }
  if (take(/\bbody ?weight\b|\bno weight\b|\bbw\b/)) r.bodyweight = true;

  m = take(new RegExp(`\\b${NUM}\\s*(?:reps?|repetitions?|times|wraps?|rips?|raps?)\\b`));
  if (m) r.reps = Number(m[1]);

  m = take(new RegExp(`\\b${NUM}\\s*(?:minutes?|mins?)(?:\\s*(?:and\\s*)?${NUM}\\s*(?:seconds?|secs?))?\\b`));
  if (m) r.duration = Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
  if (r.duration === null) {
    m = take(new RegExp(`\\b${NUM}\\s*(?:seconds?|secs?)\\b`));
    if (m) r.duration = Number(m[1]);
  }
  m = take(new RegExp(`\\b${NUM}\\s*(?:meters?|metres?|m)\\b`));
  if (m) r.distance = Number(m[1]);
  if (r.distance === null) {
    m = take(new RegExp(`\\b${NUM}\\s*(?:kilometers?|kilometres?|km)\\b`));
    if (m) r.distance = Number(m[1]) * 1000;
  }

  // "100 x 5", "100 by 5", "100 for 5": weight then reps
  if (r.reps === null) {
    m = take(new RegExp(`\\b${NUM}\\s*(?:x|by|for)\\s*${NUM}\\b`));
    if (m) {
      if (r.weight === null) { r.weight = Number(m[1]); r.reps = Number(m[2]); }
      else r.bare.push(Number(m[1]), Number(m[2]));
    }
  }
  // "for 12" after a weight
  if (r.reps === null && r.weight !== null) {
    m = take(new RegExp(`\\b(?:for|x|by)\\s*${NUM}\\b`));
    if (m) r.reps = Number(m[1]);
  }
  // "twice" / "2 times" handled above as reps; plain numbers left over:
  s = s.replace(new RegExp(`\\b${NUM}\\b`, 'g'), (_, n) => {
    r.bare.push(Number(n));
    return ' ';
  });
  r.rest = s.replace(/\s+/g, ' ').trim();
  return r;
}

function leftoverWords(rest: string): string[] {
  return rest
    .replace(/\b(warm ?ups?|warming up|drop ?sets?|drop|to failure|till failure|until failure|failure|failed|fail)\b/g, ' ')
    .split(' ')
    .filter((w) => w && !FILLER.has(w));
}

export function parseLocal(text: string, ctx: LocalParseContext): LocalParseResult {
  const s = clean(text);
  if (!s) return { actions: [], confident: true };
  if (UNDO.test(s)) return { actions: [{ kind: 'undo' }], confident: true };
  if (UNDO_ANYWHERE.test(s)) {
    // "bench 20 kg 20 reps delete": the user is cancelling what they just said. Log nothing.
    if (/\d/.test(s)) return { actions: [{ kind: 'unknown', exercise_name: 'cancelled' }], confident: true };
    return { actions: [{ kind: 'undo' }], confident: true };
  }
  // Several weights or rep counts = several sets in one breath (or the mic heard the
  // app's own voice). Never guess: ask for one set at a time.
  const weights = s.match(new RegExp(`\\b\\d+(?:\\.\\d+)?\\s*(?:${KG}|${LB})\\b`, 'g')) ?? [];
  const repsSaid = s.match(/\b\d+\s*(?:reps?|repetitions?)\b/g) ?? [];
  if (weights.length > 1 || repsSaid.length > 1) return { actions: [{ kind: 'unknown', exercise_name: 'several sets' }], confident: true };
  if (FINISH.test(s)) return { actions: [{ kind: 'finish' }], confident: true };
  if (NEXT.test(s)) return { actions: [{ kind: 'next_exercise' }], confident: true };

  const skip = SKIP.exec(s);
  if (skip) {
    const what = (skip.groups?.what ?? '').trim();
    if (!what || what === 'set' || what === '1' || what === 'one') return { actions: [{ kind: 'skip_set' }], confident: true };
    if (what === 'exercise') return { actions: [{ kind: 'skip_exercise' }], confident: true };
    return { actions: [{ kind: 'skip_exercise', exercise_name: what.replace(/^(the|this) /, '') }], confident: true };
  }

  const all = ALL_DONE.exec(s);
  if (all) {
    const name = (all.groups?.a ?? all.groups?.b ?? all.groups?.c ?? '').replace(/^(the|this|that|it|my) ?/, '').replace(/ ?(exercise|sets?)$/, '').trim();
    return { actions: [{ kind: 'complete_exercise', exercise_name: name || null }], confident: true };
  }

  // "done", "done, 8", "done 65 kilos", "treadmill done", "done, warm up", "done rpe 8"
  if (DONE_WORD.test(s)) {
    const rest = s.replace(DONE_WORD, ' ').replace(/\b(set|that|it|this one|the set)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!rest) return { actions: [{ kind: 'complete_set' }], confident: true };
    const inner = parseLocal(rest, ctx);
    const a = inner.actions[0];
    if (inner.actions.length === 1 && a) {
      if (a.kind === 'add_set' || a.kind === 'switch_exercise' || a.kind === 'edit_last') {
        // A bare number after "done" is the reps ("done, 8").
        return { actions: [{ ...a, kind: 'complete_set' }], confident: a.kind !== 'add_set' || inner.confident || a.reps != null };
      }
    }
    return { actions: [{ kind: 'complete_set' }], confident: false };
  }

  const rep = REPEAT.exec(s);
  if (rep) {
    const g = rep.groups?.n;
    const n = g ? (g === 'twice' ? 2 : Math.min(Number(g), 10)) : 1;
    return { actions: [{ kind: 'repeat_last', count: n }], confident: true };
  }

  const corr = CORRECTION.exec(s);
  if (corr) {
    const body = corr[corr.length - 1] ?? '';
    const n = extractNumbers(body);
    const words = leftoverWords(n.rest);
    const type = setTypeOf(body);
    const a: Action = { kind: 'edit_last', set_type: type };
    if (n.weight !== null) { a.weight = n.weight; a.unit = n.unit; }
    if (n.reps !== null) a.reps = n.reps;
    if (n.rpe !== null) a.rpe = n.rpe;
    if (n.duration !== null) a.duration_seconds = n.duration;
    if (n.bare.length === 1 && a.weight == null && a.reps == null) {
      // "no, 11": reps or weight? Pick the one closest to the last set.
      const v = n.bare[0];
      const last = ctx.last;
      if (last && last.weight_kg != null && last.reps != null) {
        const lastWeight = ctx.unit === 'lb' ? last.weight_kg / 0.45359237 : last.weight_kg;
        if (Math.abs(v - last.reps) <= Math.abs(v - lastWeight)) a.reps = v;
        else { a.weight = v; a.unit = ctx.unit; }
      } else if (last && last.weight_kg != null && last.reps == null) {
        a.weight = v; a.unit = ctx.unit;
      } else a.reps = v;
    } else if (n.bare.length === 2 && a.weight == null && a.reps == null) {
      a.weight = n.bare[0]; a.unit = ctx.unit; a.reps = n.bare[1];
    } else if (n.bare.length) return { actions: [{ kind: 'unknown' }], confident: false };
    const changed = a.weight != null || a.reps != null || a.rpe != null || a.duration_seconds != null || a.set_type != null;
    if (!changed || words.length) return { actions: [a], confident: false };
    return { actions: [a], confident: true };
  }

  const n = extractNumbers(s);
  const type = setTypeOf(s);
  const words = leftoverWords(n.rest);
  const exercise = words.join(' ') || null;

  let { weight, reps } = n;
  let unit = n.unit;
  let ambiguous = false;
  if (n.bare.length) {
    if (weight === null && reps === null && n.bare.length === 2) {
      weight = n.bare[0]; reps = n.bare[1]; unit = ctx.unit;
    } else if (reps === null && n.bare.length === 1 && weight !== null) {
      reps = n.bare[0];
    } else if (weight === null && n.bare.length === 1 && reps !== null) {
      weight = n.bare[0]; unit = ctx.unit;
    } else if (weight === null && reps === null && n.bare.length === 1 && !n.bodyweight) {
      // A single bare number ("bench 12"): reps is the usual meaning, but let the LLM decide.
      reps = n.bare[0];
      ambiguous = true;
    } else if (n.bodyweight && reps === null && n.bare.length === 1) {
      reps = n.bare[0];
    } else ambiguous = true;
  }
  if (n.bodyweight && weight === null) weight = 0;

  const hasNumbers = weight !== null || reps !== null || n.duration !== null || n.distance !== null;
  // Only a set type ("warm up", "drop set", "to failure") or an RPE ("rpe 9"): it describes the set just logged.
  if (!hasNumbers && (type || n.rpe != null) && !exercise && n.count === null) {
    return { actions: [{ kind: 'edit_last', set_type: type, rpe: n.rpe }], confident: true };
  }
  if (!hasNumbers) {
    if (exercise && !type && n.count === null) {
      return { actions: [{ kind: 'switch_exercise', exercise_name: exercise }], confident: true };
    }
    return { actions: [{ kind: 'unknown' }], confident: false };
  }
  const action: Action = {
    kind: 'add_set',
    exercise_name: exercise,
    weight,
    unit: weight !== null ? unit ?? ctx.unit : null,
    reps,
    set_type: type,
    rpe: n.rpe,
    duration_seconds: n.duration,
    distance_meters: n.distance,
    count: n.count,
  };
  return { actions: [action], confident: !ambiguous };
}
