import type { Layout } from './templates';
import { LAYOUTS } from './templates';
import { expiryFrom, isIso, todayIso } from '../lib/dates';
import { conclusionMark, judge, type Verdict } from '../lib/judge';

export interface CoaDoc {
  template: string;
  values: Record<string, string>;                 // cell address -> value
  judge: Record<string, 'OK' | 'NG'>;             // manual choice per row (absent = automatic)
  conclusion?: 'OK' | 'NG';                       // manual conclusion (absent = automatic)
  showSignatures: boolean;
  meta: { order_no?: string; customer_code?: string | null; product_code?: string | null; spec_key?: string | null; strip_material?: string };
}

export interface OrderBundle {
  order: { order_no: string; customer: string | null; format: string | null; product_name: string | null; produced_date: string | null; expiry_date: string | null; po_no: string | null; customer_order_no: string | null };
  resolved: { customer_code: string | null; product_code: string | null; spec_key: string | null; spec: Record<string, string> | null; template_aseptic: string; template_strip: string; warnings: string[] };
  measures: Record<string, string | number> | null;
}
export interface ProductBundle {
  product_code: string; found: boolean; customer_code: string; customer_name: string | null; spec_key: string | null; spec: Record<string, string> | null;
  variants: { customer_code: string; customer_name: string | null }[]; template_aseptic: string; warnings: string[];
}
export interface StripSpec { material_code: string; name: string | null; grammage: string | null; thickness: string | null; width: string | null; tensile: string | null; elongation: string | null; adhesion: string | null }

const KEEP_DEFAULTS = new Set(['OK', 'Inseparable']);

/** Standard values (all still editable). Matched on the row label of the template; testing-report values replace them when available. */
export const ROW_DEFAULTS: [RegExp, string][] = [
  [/registration/i, '0.0'],
  [/outside pe and paperboard/i, 'Grade 1'],
  [/paperboard and lamination/i, 'Grade 1'],
  [/edge wicking/i, '0.3'],
  [/microbial/i, '<1'],
  [/surface oxidation outside pe/i, '0.5'],
  [/surface oxidation inside pe/i, '0.1'],
];
export const standardDefault = (label: string): string | undefined => ROW_DEFAULTS.find(([re]) => re.test(label.replace(/\s+/g, ' ')))?.[1];

export const DEFAULT_TESTER = 'Amelia Dwi Rara';
export const DEFAULT_APPROVER = 'Dheo Vany Alfian';

export function formatMeasure(key: string, v: string | number): string {
  if (typeof v === 'string') return v;
  const dec = ['web_width', 'repeat_length', 'unit_weight', 'moisture', 'outer_layer_gram', 'lam_layer_gram', 'inner_layer_gram'].includes(key) ? 1 : 0;
  return String(Math.round(v * 10 ** dec) / 10 ** dec);
}

const pickVal = (doc: CoaDoc | undefined, type: string): string | undefined => {
  if (!doc) return undefined; const L = LAYOUTS[doc.template]; const c = L?.cells.find((x) => x.bind?.t === type); return c ? doc.values[c.addr] : undefined;
};

/** Fresh sheet with the template's static defaults (tester, approver, today, "OK" appearance rows). `keep` carries over names/date when switching template. */
export function newDoc(template: string, keep?: CoaDoc): CoaDoc {
  const L = LAYOUTS[template]; const values: Record<string, string> = {};
  const cap = L.kind === 'cap';        // CAP: its own defaults from the Excel (tester "Rara", approver "Dheo", product name); nothing carried over except header fields
  for (const c of L.cells) {
    const b = c.bind; if (!b) continue;
    if (cap && b.t === 'header' && c.default) values[c.addr] = c.default;
    if (b.t === 'actual') { const d = standardDefault(b.label) ?? (c.default && KEEP_DEFAULTS.has(c.default.replace(/\s+/g, '')) ? c.default.replace(/\s+/g, '') : undefined); if (d !== undefined) values[c.addr] = d; }
    if (b.t === 'tester') values[c.addr] = cap ? c.default ?? '' : pickVal(keep, 'tester') || DEFAULT_TESTER;
    if (b.t === 'approver') values[c.addr] = cap ? c.default ?? '' : pickVal(keep, 'approver') || DEFAULT_APPROVER;
    if (b.t === 'date') values[c.addr] = pickVal(keep, 'date') || todayIso();
    if (b.t === 'specinput' && c.default) values[c.addr] = c.default;
    if (b.t === 'prodno') values[c.addr] = cap ? '' : pickVal(keep, 'prodno') ?? '';
    if (b.t === 'proddate') values[c.addr] = cap ? '' : pickVal(keep, 'proddate') ?? '';
  }
  // carry hand-typed header fields (customer, PO, dates, remark …) over when the template is switched
  if (keep) {
    const KL = LAYOUTS[keep.template];
    for (const c of L.cells) {
      const b = c.bind; if (!b || (b.t !== 'header' && b.t !== 'remark')) continue;
      const old = KL?.cells.find((x) => x.bind && x.bind.t === b.t && (b.t === 'remark' || (x.bind as { f?: string }).f === (b as { f: string }).f));
      if (old && keep.values[old.addr]) values[c.addr] = keep.values[old.addr];
    }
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
  return { ...doc, values, judge: {}, conclusion: undefined, meta: { ...doc.meta, order_no: bundle.order.order_no, customer_code: bundle.resolved.customer_code, product_code: bundle.resolved.product_code, spec_key: bundle.resolved.spec_key } };
}

/** Specification chosen by product code (imported Data sheet). Header fields are left for manual entry; the customer name is taken from the Data row when it has one. */
export function applyProduct(doc: CoaDoc, p: ProductBundle): CoaDoc {
  const L = LAYOUTS[doc.template]; const values = { ...doc.values };
  for (const c of L.cells) {
    const b = c.bind; if (!b) continue;
    if (b.t === 'spec') values[c.addr] = p.spec?.[String(b.col)] ?? '';
    else if (b.t === 'header' && b.f === 'customer' && p.customer_name && !values[c.addr]) values[c.addr] = p.customer_name;
  }
  return { ...doc, values, judge: {}, conclusion: undefined, meta: { ...doc.meta, product_code: p.product_code, customer_code: p.customer_code || doc.meta.customer_code, spec_key: p.spec_key } };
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
  if (b.t === 'expiry') { const own = b.editable ? doc.values[addr] : undefined; return isIso(own) ? own : expiryFrom(cellValue(doc, L, b.from), b.months); }   // editable: a date typed by hand wins over the calculated one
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
export const autoConclusion = (doc: CoaDoc, L: Layout): Verdict => conclusionMark(Object.values(verdicts(doc, L)));
export const conclusionOf = (doc: CoaDoc, L: Layout): Verdict => doc.conclusion ?? autoConclusion(doc, L);
export const isDateField = (v: string) => isIso(v);
