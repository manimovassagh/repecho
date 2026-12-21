// Turns spoken number words into digits: "twenty two and a half" -> "22.5".

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const EXTRA: Record<string, number> = { a: 1, an: 1, single: 1, couple: 2, dozen: 12, twice: 2, once: 1 };

const isNumWord = (w: string) => w in UNITS || w in TENS || w === 'hundred' || w === 'thousand';

/** Replace runs of number words with a digit string. Leaves other words alone. */
export function wordsToDigits(input: string): string {
  const words = input.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (!isNumWord(w)) {
      // "point five" after a digit, e.g. "22 point 5"
      if ((w === 'point' || w === 'dot') && out.length && /^\d+$/.test(out[out.length - 1])) {
        const next = words[i + 1];
        const d = next !== undefined ? (/^\d+$/.test(next) ? next : next in UNITS ? String(UNITS[next]) : null) : null;
        if (d !== null) {
          out[out.length - 1] += '.' + d;
          i += 2;
          continue;
        }
      }
      out.push(w);
      i++;
      continue;
    }
    let total = 0;
    let current = 0;
    let consumed = 0;
    while (i < words.length) {
      const x = words[i];
      if (x in UNITS) current += UNITS[x];
      else if (x in TENS) current += TENS[x];
      else if (x === 'hundred') current = (current || 1) * 100;
      else if (x === 'thousand') {
        total += (current || 1) * 1000;
        current = 0;
      } else if (x === 'and' && i + 1 < words.length && isNumWord(words[i + 1]) && consumed > 0) {
        // "one hundred and twenty"
      } else break;
      i++;
      consumed++;
    }
    const value = total + current;
    // "point five" / "and a half"
    if (words[i] === 'point' && words[i + 1] in UNITS) {
      out.push(`${value}.${UNITS[words[i + 1]]}`);
      i += 2;
      continue;
    }
    out.push(String(value));
  }
  return out.join(' ');
}

/** Normalises fractions and spoken numbers. "22 and a half" -> "22.5". */
export function normaliseNumbers(input: string): string {
  let s = ' ' + input + ' ';
  s = s.replace(/½/g, ' and a half');
  s = wordsToDigits(s.trim());
  s = s.replace(/(\d+)\s+and\s+(a\s+)?half\b/g, (_, n) => `${Number(n) + 0.5}`);
  s = s.replace(/(\d+)\s+and\s+(a\s+)?quarter\b/g, (_, n) => `${Number(n) + 0.25}`);
  s = s.replace(/\b(\d+),(\d)\b/g, '$1.$2'); // "22,5"
  return s;
}

export function extraCount(word: string): number | null {
  return word in EXTRA ? EXTRA[word] : null;
}
