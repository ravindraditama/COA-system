/** Automatic OK/NG judgement from the "Specification" text and the "Actual Measurements" value. */
export type Verdict = 'OK' | 'NG' | null;

const EPS = 1e-9;
const NUM = '(-?\\d+(?:[.,]\\d+)?)';
const n = (s: string) => parseFloat(s.replace(',', '.'));
const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

export function judge(specRaw: string | undefined, actualRaw: string | undefined): Verdict {
  const actual = (actualRaw ?? '').trim();
  const spec = (specRaw ?? '').trim();
  if (!actual) return null;
  if (/^ok$/i.test(actual)) return 'OK';
  if (/^ng$/i.test(actual)) return 'NG';
  if (!spec || /^(n\/a|-)$/i.test(spec)) return 'OK';
  if (squash(actual) === squash(spec)) return 'OK';          // the result repeats the specification text, e.g. "No visual deviation,the same with ref. sample"

  const grade = actual.match(/grade\s*(\d)/i);
  const lt = actual.startsWith('<'); const gt = actual.startsWith('>');
  const am = actual.match(new RegExp(NUM));
  const value = am ? n(am[1]) + (lt ? -EPS * 10 : gt ? EPS * 10 : 0) : null;

  if (/grade/i.test(spec)) {                                   // "Min. 60N/m or Grade 2，Max. Grade 1"
    if (grade) return Number(grade[1]) <= 2 ? 'OK' : 'NG';
    const min = spec.match(/min\.?\s*(\d+(?:\.\d+)?)\s*n\/m/i);
    if (min && value !== null) return value >= n(min[1]) - EPS ? 'OK' : 'NG';
    return null;
  }
  if (/inseparable/i.test(actual)) return 'OK';
  let m: RegExpMatchArray | null;
  if (value === null) return null;
  if ((m = spec.match(new RegExp(`^${NUM}\\s*\\+\\s*${NUM}\\s*/\\s*-\\s*${NUM}$`)))) return value >= n(m[1]) - n(m[3]) - EPS && value <= n(m[1]) + n(m[2]) + EPS ? 'OK' : 'NG'; // 35+0/-0.5
  if ((m = spec.match(new RegExp(`^${NUM}\\s*±\\s*${NUM}\\s*(%?)$`)))) {                       // 162±0.5 | 200±4%
    const tol = m[3] ? (n(m[1]) * n(m[2])) / 100 : n(m[2]);
    return Math.abs(value - n(m[1])) <= tol + EPS ? 'OK' : 'NG';
  }
  if ((m = spec.match(new RegExp(`^±\\s*${NUM}$`)))) return Math.abs(value) <= n(m[1]) + EPS ? 'OK' : 'NG'; // ±0.8
  if ((m = spec.match(new RegExp(`^[≥>]=?\\s*${NUM}`)))) return value >= n(m[1]) - EPS ? 'OK' : 'NG';
  if ((m = spec.match(new RegExp(`^[≤<]=?\\s*${NUM}`)))) return value <= n(m[1]) + EPS ? 'OK' : 'NG';
  if ((m = spec.match(new RegExp(`^${NUM}\\s*[-–~]\\s*${NUM}$`)))) return value >= n(m[1]) - EPS && value <= n(m[2]) + EPS ? 'OK' : 'NG'; // 100-160
  return null;
}

export const verdictText = (v: Verdict) => (v === 'OK' ? '■OK     □NG' : v === 'NG' ? '□OK     ■NG' : '□OK     □NG');
export const conclusionMark = (vs: Verdict[]): Verdict => (vs.some((v) => v === 'NG') ? 'NG' : vs.length && vs.every((v) => v === 'OK') ? 'OK' : null);
