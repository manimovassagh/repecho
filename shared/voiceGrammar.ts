// What the on-device speech engine listens for. It only knows these words, which is why it
// understands short gym sentences so much better than a general one. Anything else comes back
// as "[unk]" and is never logged.

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

export function numberWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10) - 2] + (n % 10 ? ` ${ONES[n % 10]}` : '');
  return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ''}`;
}

/** Words the engine's dictionary spells differently from Hevy. */
const SPELLING: [RegExp, string][] = [
  [/\bdeadlift/g, 'dead lift'],
  [/\bpulldown/g, 'pull down'],
  [/\bpushdown/g, 'push down'],
  [/\bpullover/g, 'pull over'],
  [/\bskullcrusher/g, 'skull crusher'],
  [/\bkettlebell/g, 'kettle bell'],
];
const plain = (s: string) => {
  let x = s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z\s]/g, ' ');
  for (const [re, to] of SPELLING) x = x.replace(re, to);
  return x.replace(/\s+/g, ' ').trim();
};

/** "Bench Press (Dumbbell)" → "bench press", "dumbbell bench press". */
export function spokenNames(title: string): string[] {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(title);
  const base = plain(m ? m[1] : title);
  const equipment = m ? plain(m[2]) : '';
  const out = [base, equipment && `${equipment} ${base}`];
  if (/\b(curl|squat|row|raise|lift|crunch|extension|fly|press|thrust|up)$/.test(base)) out.push(/(ss|ch|y)$/.test(base) ? '' : `${base}s`);
  return [...new Set(out.filter(Boolean))];
}

/** Always expected, routine or not. Rarer ones can be typed, picked, or put in a routine. */
export const COMMON_EXERCISES = [
  'Bench Press (Dumbbell)', 'Incline Bench Press (Dumbbell)', 'Incline Dumbbell Press', 'Chest Press (Machine)', 'Chest Fly (Machine)', 'Cable Fly', 'Squat (Barbell)', 'Front Squat', 'Goblet Squat',
  'Bulgarian Split Squat', 'Leg Press (Machine)', 'Leg Extension (Machine)', 'Leg Curl (Machine)', 'Seated Leg Curl', 'Lying Leg Curl', 'Deadlift (Barbell)', 'Romanian Deadlift (Barbell)',
  'Hip Thrust (Barbell)', 'Calf Raise (Machine)', 'Lunge (Dumbbell)', 'Lat Pulldown (Cable)', 'Seated Row (Cable)', 'Bent Over Row (Barbell)', 'Dumbbell Row', 'Pull Up', 'Chin Up', 'Push Up', 'Dip',
  'Overhead Press (Barbell)', 'Shoulder Press (Dumbbell)', 'Lateral Raise (Dumbbell)', 'Face Pull', 'Reverse Fly (Dumbbell)', 'Shrug (Dumbbell)', 'Bicep Curl (Dumbbell)', 'Hammer Curl (Dumbbell)',
  'Preacher Curl', 'Triceps Pushdown', 'Triceps Extension (Cable)', 'Skull Crusher', 'Plank', 'Crunch', 'Leg Raise', 'Treadmill', 'Running', 'Cycling', 'Rowing Machine', 'Elliptical',
];

const range = (a: number, b: number, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const COMMANDS = [
  'done', 'did it', 'done that', 'all done', 'all sets done', 'same again', 'one more', 'another set', 'skip', 'skip it', 'skip set', 'skip this exercise',
  'undo', 'undo that', 'delete that', 'delete', 'cancel', "i'm done", 'finish workout', 'finish', 'next exercise', 'next', 'warm up', 'warm up set',
  'drop set', 'to failure', 'body weight', 'done warm up', 'bench press', 'squats',
];

let numbers: string[] | null = null;
function numberPhrases(): string[] {
  if (numbers) return numbers;
  const p: string[] = [];
  for (const w of [...range(1, 60), ...range(61, 129), ...range(130, 300, 5)]) p.push(`${numberWords(w)} kilos`, `${numberWords(w)} pounds`);
  for (const w of [2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57, 62, 67, 72, 77, 82, 87, 92, 97]) p.push(`${numberWords(w)} point five kilos`);
  for (const r of range(1, 30)) {
    const n = numberWords(r);
    p.push(`kilos ${n} reps`, `pounds ${n} reps`, `done ${n}`, `done ${n} reps`, `no ${n}`, `no ${n} reps`, `for ${n}`, `hundred for ${n}`, `kilos for ${n}`, `only ${n} reps`);
  }
  for (const r of range(6, 10)) for (const s of [numberWords(r), ...(r > 6 && r < 10 ? [`${numberWords(r)} point five`] : [])]) p.push(`r p e ${s}`, `done r p e ${s}`, `reps r p e ${s}`, `difficulty ${s}`);
  for (const r of range(2, 5)) p.push(`${numberWords(r)} sets of ten`, `${numberWords(r)} sets of twelve`, `${numberWords(r)} sets of eight`);
  for (const s of [20, 30, 40, 45, 60, 90]) p.push(`${numberWords(s)} seconds`);
  for (const s of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 45, 60]) p.push(`${numberWords(s)} minutes`);
  return (numbers = p);
}

/**
 * @param current exercises in this workout: every way of talking about them is expected
 * @param library the user's other exercises: known by name
 */
export function buildGrammar(current: string[], library: string[]): string[] {
  const p = [...COMMANDS, ...numberPhrases()];
  for (const n of new Set(current.flatMap(spokenNames))) {
    p.push(n, `${n} done`, `finished ${n}`, `skip ${n}`, `done with ${n}`, `${n} one hundred for`);
    for (const w of [5, 12, 20, 35, 40, 60, 77, 100, 150]) p.push(`${n} ${numberWords(w)} kilos`);
    for (const w of [7, 12, 22, 42]) p.push(`${n} ${numberWords(w)} point five kilos`);
    for (const r of [5, 8, 10, 12]) p.push(`${n} ${numberWords(r)} reps`);
    p.push(`${n} body weight`, `${n} sixty seconds`, `${n} ten minutes`);
  }
  for (const n of new Set(library.flatMap(spokenNames))) p.push(n, `${n} sixty kilos`, `${n} twelve point five kilos`);
  return [...new Set(p), '[unk]'];
}

export interface HeardWord {
  word: string;
  conf: number;
}

const NUMBER_ONLY = new RegExp(`^(?:(?:${[...ONES, ...TENS, 'hundred', 'point'].join('|')})\\s*)+$`);

/** Is this clear enough to act on? Wrong data is worse than asking again. */
export function judge(words: HeardWord[]): { text: string; clear: boolean } {
  const text = words
    .filter((w) => w.word !== '[unk]')
    .map((w) => w.word)
    .join(' ');
  if (!text) return { text, clear: false };
  const average = words.reduce((n, w) => n + w.conf, 0) / words.length;
  // Letters only make sense as "r p e eight".
  const strayLetters = /\b[rpe]\b/.test(text.replace(/\br p e(?= (?:six|seven|eight|nine|ten)\b)/g, ''));
  const clear = !words.some((w) => w.word === '[unk]') && average >= 0.8 && words.every((w) => w.conf >= 0.5) && !NUMBER_ONLY.test(text) && !strayLetters;
  return { text, clear };
}
