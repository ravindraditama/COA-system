import type { Layout } from './templates';
import { LAYOUTS } from './templates';
import { expiryFrom, isIso, todayIso } from '../lib/dates';
import { conclusionMark, judge, type Verdict } from '../lib/judge';

export interface CoaDoc {
  template: string;
  values: Record<string, string>;                 // cell address -> value
  judge: Record<string, 'OK' | 'NG'>;             // manual overrides of the automatic judgement
  showSignatures: boolean;
  meta: { order_no?: string; customer_code?: string | null; product_code?: string | null; spec_key?: string | null; strip_material?: string };
}

export interface OrderBundle {
  order: { order_no: string; customer: string | null; format: string | null; product_name: string | null; produced_date: string | null; expiry_date: string | null; po_no: string | null; customer_order_no: string | null };
  resolved: { customer_code: string | null; product_code: string | null; spec_key: string | null; spec: Record<string, string> | null; template_aseptic: string; template_strip: string; warnings: string[] };
  measures: Record<string, string | number> | null;
}
export interface StripSpec { material_code: string; name: string | null; grammage: string | null; thickness: string | null; width: string | null; tensile: string | null; elongation: string | null; adhesion: string | null }

const KEEP_DEFAULTS = new Set(['OK', '<1', 'Inseparable']);
export const DEFAULT_TESTER = 'Amelia Dwi Rara';
export const DEFAULT_APPROVER = 'Dheo Vany Alfian';

export function formatMeasure(key: string, v: string | number): string {
  if (typeof v === 'string') return v;
  const dec = ['web_width', 'repeat_length', 'unit_weight', 'moisture'].includes(key) ? 1 : 0;
  return String(Math.round(v * 10 ** dec) / 10 ** dec);
}

const pickVal = (doc: CoaDoc | undefined, type: string): string | undefined => {
  if (!doc) return undefined; const L = LAYOUTS[doc.template]; const c = L?.cells.find((x) => x.bind?.t === type); return c ? doc.values[c.addr] : undefined;
};

/** Fresh sheet with the template's static defaults (tester, approver, today, "OK" appearance rows). `keep` carries over names/date when switching template. */
export function newDoc(template: string, keep?: CoaDoc): CoaDoc {
  const L = LAYOUTS[template]; const values: Record<string, string> = {};
  for (const c of L.cells) {
    const b = c.bind; if (!b) continue;
    if (b.t === 'actual' && c.default && KEEP_DEFAULTS.has(c.default.replace(/\s+/g, ''))) values[c.addr] = c.default.replace(/\s+/g, '');
    if (b.t === 'tester') values[c.addr] = pickVal(keep, 'tester') || DEFAULT_TESTER;
    if (b.t === 'approver') values[c.addr] = pickVal(keep, 'approver') || DEFAULT_APPROVER;
    if (b.t === 'date') values[c.addr] = pickVal(keep, 'date') || todayIso();
    if (b.t === 'specinput' && c.default) values[c.addr] = c.default;
    if (b.t === 'prodno') values[c.addr] = pickVal(keep, 'prodno') ?? '';
    if (b.t === 'proddate') values[c.addr] = pickVal(keep, 'proddate') ?? '';
  }
  return { template, values, judge: {}, showSignatures: keep?.showSignatures ?? true, meta: keep?.meta ?? {} };
}

const headerValue = (f: string, o: OrderBundle['order']): string => {
  switch (f) {
    case 'customer': return o.customer ?? ''; case 'customer_order_no': return o.customer_order_no ?? ''; case 'po_no': return o.po_no ?? '';
    case 'format': return o.format ?? ''; case 'design_no': return o.product_name ?? ''; case 'order_no': return o.order_no;
    case 'produced_date': return o.produced_date ?? ''; case 'expiry_date': return o.expiry_date ?? ''; default: return '';
  }
};

/** Equivalent of the Excel formulas: header from the MES order, specs from Data, actuals from the testing report. */
export function applyOrder(doc: CoaDoc, bundle: OrderBundle): CoaDoc {
  const L = LAYOUTS[doc.template]; const values = { ...doc.values };
  for (const c of L.cells) {
    const b = c.bind; if (!b) continue;
    if (b.t === 'header') values[c.addr] = headerValue(b.f, bundle.order);
    else if (b.t === 'spec') values[c.addr] = bundle.resolved.spec?.[String(b.col)] ?? '';
    else if (b.t === 'actual' && b.key && bundle.measures && bundle.measures[b.key] !== undefined) values[c.addr] = formatMeasure(b.key, bundle.measures[b.key]);
  }
  return { ...doc, values, judge: {}, meta: { ...doc.meta, order_no: bundle.order.order_no, customer_code: bundle.resolved.customer_code, product_code: bundle.resolved.product_code, spec_key: bundle.resolved.spec_key } };
}

/** LS strip: specification columns come from the "Strip spec" sheet by material code. */
export function applyStrip(doc: CoaDoc, spec: StripSpec | undefined): CoaDoc {
  const L = LAYOUTS[doc.template]; const values = { ...doc.values };
  const cols = [null, null, spec?.grammage, spec?.thickness, spec?.width, spec?.tensile, spec?.elongation, spec?.adhesion];
  for (const c of L.cells) if (c.bind?.t === 'strip') values[c.addr] = cols[c.bind.col - 1] ?? '';
  return { ...doc, values, meta: { ...doc.meta, strip_material: spec?.material_code } };
}

// ---- value resolution used by the sheet and by printing
export function cellValue(doc: CoaDoc, L: Layout, addr: string): string {
  const cell = L.cells.find((c) => c.addr === addr);
  if (!cell?.bind) return doc.values[addr] ?? '';
  const b = cell.bind;
  if (b.t === 'sameas') return cellValue(doc, L, b.ref);
  if (b.t === 'expiry') return expiryFrom(cellValue(doc, L, b.from), b.months);
  return doc.values[addr] ?? '';
}

/** Automatic (or overridden) verdict per judgement cell. */
export function verdicts(doc: CoaDoc, L: Layout): Record<string, Verdict> {
  const out: Record<string, Verdict> = {};
  for (const j of L.cells) {
    if (j.bind?.t !== 'judge') continue;
    const spec = L.cells.find((c) => c.r === j.r && c.c === L.specCol);
    const act = L.cells.find((c) => c.r === j.r && c.c === L.actualCol);
    const specText = spec ? (spec.bind ? doc.values[spec.addr] : spec.text ?? doc.values[spec.addr]) : '';
    out[j.addr] = doc.judge[j.addr] ?? judge(specText ?? '', act ? doc.values[act.addr] : '');
  }
  return out;
}
export const conclusionOf = (doc: CoaDoc, L: Layout): Verdict => conclusionMark(Object.values(verdicts(doc, L)));
export const isDateField = (v: string) => isIso(v);
