/** Validation for the CAP certificate store (one saved record per Production No.). Pure functions: no database, no Express. */
export const PRODUCTION_NO_MAX = 60;
const ADDR = /^[A-Z]{1,3}\d{1,4}$/;           // cell address of the sheet, e.g. "E6"
const MAX_FIELDS = 300;
const MAX_VALUE = 2000;

export class CapInputError extends Error {}

/** Production No. exactly as typed (trimmed); at most 60 characters, no control characters. */
export function cleanProductionNo(v: unknown): string {
  const s = (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' || typeof v === 'number' ? String(v) : '').trim();
  if (!s) throw new CapInputError('Production No. is required.');
  if (s.length > PRODUCTION_NO_MAX) throw new CapInputError(`Production No. can have at most ${PRODUCTION_NO_MAX} characters.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(s)) throw new CapInputError('Production No. contains invalid characters.');
  return s;
}

export interface CapDoc { values: Record<string, string>; judge: Record<string, 'OK' | 'NG'>; showSignatures: boolean }

/** What may be stored: text per cell address, manual OK / NG choices, and the signature switch. Anything else is rejected or dropped. */
export function cleanCapDoc(d: unknown): CapDoc {
  const doc = d as { values?: unknown; judge?: unknown; showSignatures?: unknown } | null | undefined;
  if (!doc || typeof doc !== 'object' || !doc.values || typeof doc.values !== 'object' || Array.isArray(doc.values)) throw new CapInputError('doc.values is required.');
  const entries = Object.entries(doc.values as Record<string, unknown>);
  if (entries.length > MAX_FIELDS) throw new CapInputError('Too many fields.');
  const values: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (!ADDR.test(k)) continue;
    if (typeof v !== 'string') throw new CapInputError(`The value of ${k} must be text.`);
    if (v.length > MAX_VALUE) throw new CapInputError(`The value of ${k} is too long (max ${MAX_VALUE} characters).`);
    values[k] = v;
  }
  const judge: Record<string, 'OK' | 'NG'> = {};
  if (doc.judge && typeof doc.judge === 'object' && !Array.isArray(doc.judge)) for (const [k, v] of Object.entries(doc.judge as Record<string, unknown>)) if (ADDR.test(k) && (v === 'OK' || v === 'NG')) judge[k] = v;
  return { values, judge, showSignatures: doc.showSignatures !== false };
}

/** Optional text column (customer / product name): trimmed, cut to `max`, empty -> null. */
export const cleanText = (v: unknown, max = 255): string | null => { const s = typeof v === 'string' ? v.trim().slice(0, max) : ''; return s || null; };

/** `%q%` for a LIKE search with the wildcard characters of q escaped. */
export const likeContains = (q: string): string => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/** Search text from a query-string value (string, or the first of a repeated parameter). */
export const queryText = (v: unknown, max = PRODUCTION_NO_MAX): string => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '').trim().slice(0, max);
