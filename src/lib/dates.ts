const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
export const isIso = (s: string | undefined | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** 2026-11-27 -> 27-Nov-26  (Excel format dd-mmm-yy) */
export function fmtDmy(iso?: string): string { if (!isIso(iso)) return iso ?? ''; const [y, m, d] = iso.split('-').map(Number); return `${pad(d)}-${MON[m - 1]}-${String(y).slice(2)}`; }

/** Excel EDATE(date, months) - 1 day, e.g. production date -> expiry date. */
export function expiryFrom(iso: string | undefined, months: number): string {
  if (!isIso(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const total = m - 1 + months; const ty = y + Math.floor(total / 12); const tm = ((total % 12) + 12) % 12;
  const day = Math.min(d, new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate());
  const out = new Date(Date.UTC(ty, tm, day - 1));
  return `${out.getUTCFullYear()}-${pad(out.getUTCMonth() + 1)}-${pad(out.getUTCDate())}`;
}
