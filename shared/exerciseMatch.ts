// Fuzzy matching of a spoken exercise name ("incline dumbbell press") against
// Hevy exercise templates ("Incline Bench Press (Dumbbell)").

import type { ExerciseTemplate } from './types.js';

/** Spoken shorthand -> words used in Hevy titles. Applied on whole words. */
const ALIASES: [RegExp, string][] = [
  [/\bdbs?\b/g, 'dumbbell'],
  [/\bbbs?\b/g, 'barbell'],
  [/\bkbs?\b/g, 'kettlebell'],
  [/\bohp\b/g, 'overhead press'],
  [/\brdls?\b/g, 'romanian deadlift'],
  [/\bsldls?\b/g, 'stiff leg deadlift'],
  [/\bdeads?\b/g, 'deadlift'],
  [/\bdead lifts?\b/g, 'deadlift'],
  [/\bpull ?downs?\b/g, 'pulldown'],
  [/\blat pull\b/g, 'lat pulldown'],
  [/\bpull ?ups?\b/g, 'pull up'],
  [/\bchin ?ups?\b/g, 'chin up'],
  [/\bpush ?ups?\b/g, 'push up'],
  [/\bsit ?ups?\b/g, 'sit up'],
  [/\bstep ?ups?\b/g, 'step up'],
  [/\bskull ?crushers?\b/g, 'skullcrusher'],
  [/\blat raises?\b/g, 'lateral raise'],
  [/\bside raises?\b/g, 'lateral raise'],
  [/\bflyes\b|\bflies\b/g, 'fly'],
  [/\bpress downs?\b|\bpushdowns?\b/g, 'pushdown'],
  [/\bt ?bar\b/g, 'tbar'],
  [/\bez ?bar\b|\beasy bar\b/g, 'ez bar'],
  [/\b1 arm\b|\bone arm\b/g, 'single arm'],
  [/\b1 leg\b|\bone leg\b/g, 'single leg'],
  [/\bsmith machine\b/g, 'smith machine'],
  [/\bhip thrusts?\b/g, 'hip thrust'],
  [/\bcalf raises?\b/g, 'calf raise'],
  [/\bleg extensions?\b/g, 'leg extension'],
  [/\bbench\b(?! press)/g, 'bench press'],
  // A bare "curl" is a biceps curl.
  [/(?<!\b(?:hammer|preacher|leg|bicep|biceps|wrist|concentration|spider|reverse|bar|cable|drag|zottman) )\bcurls?\b/g, 'bicep curl'],
];

/** When no equipment is said, which variant someone most likely means. */
const EQUIP_PRIOR: Record<string, number> = { '': 0.05, barbell: 0.04, dumbbell: 0.03, machine: 0.02, cable: 0.01 };

/** Plural/inflection -> singular, for the last letters of a token. */
function stem(t: string): string {
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 3 && t.endsWith('es') && /(sh|ch|ss|x)es$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

const STOP = new Set(['the', 'a', 'an', 'of', 'on', 'with', 'and', 'my', 'some', 'exercise', 'machine', 'do', 'doing']);
const EQUIPMENT = new Set(['barbell', 'dumbbell', 'cable', 'machine', 'kettlebell', 'smith', 'band', 'bodyweight', 'weighted', 'assisted', 'plate', 'tbar', 'ez']);

export function normaliseName(s: string): string {
  let x = s.toLowerCase().replace(/[()\-_/,.]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, to] of ALIASES) x = x.replace(re, to);
  return x;
}

export function tokens(s: string, keepMachine = false): string[] {
  return normaliseName(s)
    .split(' ')
    .filter((t) => t && (keepMachine ? t !== 'the' : !STOP.has(t)))
    .map(stem);
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** 1 for equal tokens, 0.8 for a near miss from speech recognition ("lap" vs "lat"), else 0. */
function tokenSim(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
  const d = lev(a, b);
  if (d === 1 && Math.min(a.length, b.length) >= 3) return 0.8;
  if (d === 2 && Math.min(a.length, b.length) >= 7) return 0.6;
  return 0;
}

export interface Match {
  template: ExerciseTemplate;
  score: number;
  /** Title without the "(Equipment)" suffix. */
  base: string;
  /** The query named no equipment. */
  noEquip: boolean;
}

interface Prepared {
  t: ExerciseTemplate;
  toks: string[];
  equip: string | null;
  base: string;
}

const cache = new WeakMap<ExerciseTemplate[], Prepared[]>();

function prepare(list: ExerciseTemplate[]): Prepared[] {
  let p = cache.get(list);
  if (!p) {
    p = list.map((t) => {
      const toks = tokens(t.title, true);
      const m = /\(([^)]+)\)\s*$/.exec(t.title);
      return { t, toks, equip: m ? normaliseName(m[1]) : null, base: normaliseName(t.title.replace(/\s*\([^)]*\)\s*$/, '')) };
    });
    cache.set(list, p);
  }
  return p;
}

export interface MatchOptions {
  /** Template ids from the active routine / current workout: strong prior. */
  preferred?: Set<string>;
  limit?: number;
}

/** Rank templates for a spoken name, best first. Scores are 0..~1.2. */
export function matchExercises(query: string, list: ExerciseTemplate[], opts: MatchOptions = {}): Match[] {
  const q = tokens(query);
  if (!q.length) return [];
  const qEquip = q.filter((t) => EQUIPMENT.has(t));
  const out: Match[] = [];
  for (const { t, toks, equip, base } of prepare(list)) {
    let hit = 0;
    for (const qt of q) {
      let best = 0;
      for (const tt of toks) best = Math.max(best, tokenSim(qt, tt));
      hit += best;
    }
    if (hit === 0) continue;
    const recall = hit / q.length; // how much of what was said is in the title
    const nonEquipTitle = toks.filter((x) => !EQUIPMENT.has(x)).length || 1;
    let covered = 0;
    for (const tt of toks) if (!EQUIPMENT.has(tt) && q.some((qt) => tokenSim(qt, tt) >= 0.8)) covered++;
    const precision = covered / nonEquipTitle; // how much of the title was said
    let score = recall * 0.65 + precision * 0.35;
    if (qEquip.length && equip && !qEquip.some((e) => equip.includes(e))) score -= 0.25;
    if (!qEquip.length) score += EQUIP_PRIOR[equip ?? ''] ?? 0;
    if (opts.preferred?.has(t.id)) score += 0.2;
    out.push({ template: t, score, base, noEquip: !qEquip.length });
  }
  out.sort((a, b) => b.score - a.score || a.template.title.length - b.template.title.length);
  return out.slice(0, opts.limit ?? 10);
}

/** The best match if it is clearly right, else null (ask the LLM / the user). */
export function confidentMatch(matches: Match[], preferred?: Set<string>): ExerciseTemplate | null {
  const [a, b] = matches;
  if (!a) return null;
  const gap = b ? a.score - b.score : 1;
  // Same exercise, different equipment, none said: take the most common variant.
  if (b && a.noEquip && a.base === b.base && a.score >= 0.95 && gap > 0) {
    const c = matches[2];
    if (!c || c.base === a.base || a.score - c.score >= 0.04) return a.template;
  }
  if (a.score >= 0.95 && gap >= 0.04) return a.template;
  if (a.score >= 0.8 && gap >= 0.12) return a.template;
  if (preferred?.has(a.template.id) && a.score >= 0.85 && gap >= 0.05) return a.template;
  return null;
}
