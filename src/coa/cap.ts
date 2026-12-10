import { newDoc, type CoaDoc } from './model';
import { CAP_CODE, LAYOUTS } from './templates';

/** One saved CAP sheet (what the server returns for a Production No.). */
export interface CapRecord { production_no: string; doc: { values: Record<string, string>; judge?: Record<string, 'OK' | 'NG'>; showSignatures?: boolean }; updated_at: string }
export interface CapListItem { production_no: string; customer: string | null; product: string | null; updated_at: string }

const cells = () => LAYOUTS[CAP_CODE].cells;
/** Cell address of the Production No. on the CAP sheet. */
export const capProdAddr = (): string => cells().find((c) => c.bind?.t === 'prodno')!.addr;
const headerAddr = (f: string): string => cells().find((c) => c.bind?.t === 'header' && (c.bind as { f: string }).f === f)!.addr;
export const capCustomer = (d: CoaDoc): string => d.values[headerAddr('customer')] ?? '';
export const capProduct = (d: CoaDoc): string => d.values[headerAddr('cap_product')] ?? '';

const sorted = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/** Everything typed on the sheet — this is what is stored per Production No. */
export const capDocPayload = (d: CoaDoc) => ({ values: sorted(d.values), judge: sorted(d.judge), showSignatures: d.showSignatures });
/** Stable text form, used to tell whether the sheet differs from what the database already holds. */
export const capSnapshot = (d: CoaDoc): string => JSON.stringify(capDocPayload(d));

/** A fresh CAP sheet with the saved values on top (fields the record does not have keep their defaults). */
export function capFromRecord(rec: CapRecord): CoaDoc {
  const base = newDoc(CAP_CODE);
  return { ...base, values: { ...base.values, ...rec.doc.values, [capProdAddr()]: rec.production_no }, judge: rec.doc.judge ?? {}, showSignatures: rec.doc.showSignatures ?? true };
}

/** What a brand-new (nothing saved yet) Production No. looks like before anything is typed. */
export function capPristine(prodNo: string): CoaDoc { const d = newDoc(CAP_CODE); return { ...d, values: { ...d.values, [capProdAddr()]: prodNo } }; }
