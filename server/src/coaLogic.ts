// Pure business logic (no DB access). Mirrors the formulas of "Offline_Make_a_COA.xlsx".

export interface OrderRow {
  order_no: string; design: string | null; product_code_raw: string | null; format: string | null; customer: string | null;
  product_name: string | null; produced_date: string | null; expiry_date: string | null; po_no: string | null; customer_order_no: string | null;
}

/** Lookup abstraction: implemented by the MySQL repository and by in-memory tables in tests. */
export interface Lookup {
  productCodeByMaterial(material: string): Promise<string | null>;   // Others!A:B
  customerCodeByName(name: string): Promise<string | null>;          // Others!F:G
  customerHasSpecs(code: string): Promise<boolean>;                  // IFERROR(VLOOKUP(code, Data!C:D,1),"")
  spec(productCode: string, customerCode: string): Promise<Record<string, string> | null>; // Data!A:AG (key = B&C)
  template(kind: 'aseptic' | 'strip', customerCode: string): Promise<string | null>;       // Cus-Tem
}

export const DEFAULT_TEMPLATE = { aseptic: 'LAMI-FRM-QCS-103', strip: 'LAMI-FRM-QCS-096' } as const;

export interface Resolved {
  customer_code: string | null;
  product_code: string | null;
  spec_key: string | null;
  spec: Record<string, string> | null;
  template_aseptic: string;
  template_strip: string;
  warnings: string[];
}

export async function resolveOrder(order: OrderRow, lk: Lookup): Promise<Resolved> {
  const warnings: string[] = [];
  // Product code: LEFT(MES Product_Code, 8) = material code -> Others!B
  const material = (order.product_code_raw ?? '').slice(0, 8);
  const product_code = material ? await lk.productCodeByMaterial(material) : null;
  if (!product_code) warnings.push(`Product code not found for material "${material || '—'}" (Others sheet).`);
  // Customer code: Others!F:G by exact customer name
  const customer_code = order.customer ? await lk.customerCodeByName(order.customer.trim()) : null;
  if (!customer_code) warnings.push(`Customer code not found for "${order.customer ?? '—'}".`);
  // Spec key = product code & (customer code only when that customer exists in Data)
  const hasCust = customer_code ? await lk.customerHasSpecs(customer_code) : false;
  const spec_key = product_code ? product_code + (hasCust ? customer_code! : '') : null;
  const spec = product_code ? await lk.spec(product_code, hasCust ? customer_code! : '') : null;
  if (product_code && !spec) warnings.push(`No specification found in Data for key "${spec_key}".`);
  const t = async (k: 'aseptic' | 'strip') => (customer_code ? (await lk.template(k, customer_code)) : null)?.trim() || DEFAULT_TEMPLATE[k];
  return { customer_code, product_code, spec_key, spec, template_aseptic: await t('aseptic'), template_strip: await t('strip'), warnings };
}

// ---------------------------------------------------------------- testing report ("Hasil analisa") import
export type MeasureKey = 'web_width' | 'repeat_length' | 'unit_weight' | 'inner_pe_weight' | 'gm' | 'adhesion_inner_al' | 'adhesion_lam' | 'adhesion_outside'
  | 'moisture' | 'lc' | 'tc';
export const MEASURE_KEYS: MeasureKey[] = ['web_width', 'repeat_length', 'unit_weight', 'inner_pe_weight', 'gm', 'adhesion_inner_al', 'adhesion_lam', 'adhesion_outside', 'moisture', 'lc', 'tc'];
export type Measures = Partial<Record<MeasureKey, string | number>>;
export type Sheets = Record<string, unknown[][]>; // sheet name -> rows -> cells (0-based columns: A=0 ... L=11)

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === '';
const sval = (v: unknown) => String(v ?? '').trim().replace(/\.0+$/, '');
const num = (v: unknown): number | null => { if (blank(v)) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const val = (v: unknown): string | number => (num(v) !== null && typeof v !== 'string' ? (v as number) : typeof v === 'string' && num(v) !== null ? Number(v) : String(v).trim());
const isOrder = (s: string) => /^\d{6,8}$/.test(s);
const find = (sheets: Sheets, name: string) => { const k = Object.keys(sheets).find((n) => n.trim().toUpperCase() === name); return k ? sheets[k] : undefined; };

/** Column letters used by the Excel formulas -> measures:  SLITTING(B|C,F) PRINTING(C,E) RCS(B list,E,F,G,H,I) DAVIS1/2(C|J,G,H,I,J,L) */
export function parseTestWorkbook(sheets: Sheets): Map<string, Measures> {
  const out = new Map<string, Measures>();
  const set = (order: string, k: MeasureKey, v: string | number) => { const m = out.get(order) ?? {}; m[k] = v; out.set(order, m); };
  const get = (order: string, k: MeasureKey) => out.get(order)?.[k];

  // SLITTING: Web width = F, order in B first (last match wins), else in C
  const slit = find(sheets, 'SLITTING');
  if (slit) {
    const byB = new Map<string, string | number>(); const byC = new Map<string, string | number>();
    for (const r of slit) { if (blank(r[5])) continue; const b = sval(r[1]); const c = sval(r[2]); if (isOrder(b)) byB.set(b, val(r[5])); if (isOrder(c)) byC.set(c, val(r[5])); }
    for (const [o, v] of byC) set(o, 'web_width', v);
    for (const [o, v] of byB) set(o, 'web_width', v);
  }
  // PRINTING: Repeat length = E, order in C, first match with E filled
  const prn = find(sheets, 'PRINTING');
  if (prn) for (const r of prn) { const o = sval(r[2]); if (isOrder(o) && !blank(r[4]) && get(o, 'repeat_length') === undefined) set(o, 'repeat_length', val(r[4])); }
  // RCS: order(s) in B separated by "/", last match with value
  const rcs = find(sheets, 'RCS');
  if (rcs) for (const r of rcs) {
    for (const o of String(r[1] ?? '').split('/').map(sval).filter(isOrder)) {
      if (!blank(r[8])) { set(o, 'unit_weight', val(r[8])); if (num(r[6]) !== null && num(r[7]) !== null) set(o, 'gm', (num(r[6])! + num(r[7])!) / 2); }
      if (!blank(r[5])) set(o, 'lc', val(r[5]));
      if (!blank(r[4])) set(o, 'tc', val(r[4]));
    }
  }
  // DAVIS1 then DAVIS2: order in C (or J), last match with a value; adhesion (J, N) x 2/3 -> N/m
  const metrics: [MeasureKey, number, (v: unknown) => string | number][] = [
    ['inner_pe_weight', 8, val], ['moisture', 11, val], ['adhesion_lam', 7, val], ['adhesion_outside', 6, val],
    ['adhesion_inner_al', 9, (v) => Math.round((num(v) ?? 0) * 2 / 3)],
  ];
  const sources = ['DAVIS1', 'DAVIS2'].map((n) => find(sheets, n)).filter((s): s is unknown[][] => !!s);
  const done = new Set<string>();
  for (const key of ['C', 'J']) for (const rowsOfSheet of sources) {
    const ci = key === 'C' ? 2 : 9; const last = new Map<string, Map<MeasureKey, string | number>>();
    for (const r of rowsOfSheet) {
      const o = sval(r[ci]); if (!isOrder(o)) continue;
      for (const [k, col, f] of metrics) if (!blank(r[col])) { const m = last.get(o) ?? new Map(); m.set(k, f(r[col])); last.set(o, m); }
    }
    for (const [o, m] of last) for (const [k, v] of m) if (!done.has(o + k)) { set(o, k, v); done.add(o + k); }
  }
  // Flat sheet: header row containing "order_no" (alternative, simple template)
  for (const [name, rows] of Object.entries(sheets)) {
    const hi = rows.findIndex((r) => (r ?? []).some((c) => String(c ?? '').trim().toLowerCase().replace(/[\s_]/g, '') === 'orderno'));
    if (hi < 0 || ['SLITTING', 'PRINTING', 'RCS', 'DAVIS1', 'DAVIS2'].includes(name.trim().toUpperCase())) continue;
    const head = rows[hi].map((c) => String(c ?? '').trim().toLowerCase().replace(/[\s-]/g, '_'));
    const oi = head.findIndex((h) => h.replace(/_/g, '') === 'orderno');
    for (const r of rows.slice(hi + 1)) { const o = sval(r[oi]); if (!isOrder(o)) continue; MEASURE_KEYS.forEach((k) => { const i = head.indexOf(k); if (i >= 0 && !blank(r[i])) set(o, k, val(r[i])); }); }
  }
  return out;
}

// ---------------------------------------------------------------- MES import
export function normalizeMesRows(rows: unknown[][]): OrderRow[] {
  const hi = rows.findIndex((r) => (r ?? []).some((c) => ['erpwo', 'noorder'].includes(String(c ?? '').toLowerCase().replace(/[^a-z]/g, ''))));
  if (hi < 0) return [];
  const head = rows[hi].map((c) => String(c ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''));
  const ix = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const col = { o: ix('erpwo', 'noorder'), design: ix('design'), pc: ix('productcode'), fmt: ix('format'), cust: ix('customer'), name: ix('productname'),
    pd: ix('productiondate'), ed: ix('expireddate', 'expirydate'), po: ix('po', 'pono'), so: ix('salesorder', 'custorderno') };
  const date = (v: unknown): string | null => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000); return d.toISOString().slice(0, 10); }
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  };
  const t = (i: number, r: unknown[]) => (i >= 0 && !blank(r[i]) ? sval(r[i]) : null);
  const seen = new Map<string, OrderRow>();
  for (const r of rows.slice(hi + 1)) {
    const o = sval(r?.[col.o]); if (!/^\d{5,10}$/.test(o) || seen.has(o)) continue;   // first pallet row of an order is enough
    seen.set(o, { order_no: o, design: t(col.design, r), product_code_raw: t(col.pc, r), format: t(col.fmt, r), customer: t(col.cust, r), product_name: t(col.name, r),
      produced_date: col.pd >= 0 ? date(r[col.pd]) : null, expiry_date: col.ed >= 0 ? date(r[col.ed]) : null, po_no: t(col.po, r), customer_order_no: t(col.so, r) });
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------- master data import ("Offline_Make_a_COA.xlsx": Data / Others / Cus-Tem / Strip spec)
export interface MasterData {
  specs: { product_code: string; customer_code: string; customer_name: string | null; spec: Record<string, string> }[];
  materials: { material_code: string; product_code: string; customer_name: string | null; customer_code: string | null }[];
  customers: { customer_name: string; customer_code: string }[];
  templateMap: { kind: 'aseptic' | 'strip'; customer_code: string; customer_name: string | null; template: string }[];
  stripSpecs: Record<string, string | null>[];
}
export function parseMasterWorkbook(sheets: Sheets): MasterData {
  const t = (v: unknown) => (blank(v) ? null : sval(v));
  const out: MasterData = { specs: [], materials: [], customers: [], templateMap: [], stripSpecs: [] };
  for (const r of (find(sheets, 'DATA') ?? []).slice(2)) {
    if (blank(r?.[1])) continue;
    const spec: Record<string, string> = {}; for (let i = 4; i < 28; i++) if (!blank(r[i])) spec[String(i + 1)] = sval(r[i]);
    out.specs.push({ product_code: sval(r[1]), customer_code: t(r[2]) ?? '', customer_name: t(r[3]), spec });
  }
  const mats = new Set<string>(); const cus = new Set<string>();
  for (const r of (find(sheets, 'OTHERS') ?? []).slice(1)) {
    if (!blank(r?.[0]) && !mats.has(sval(r[0]))) { mats.add(sval(r[0])); out.materials.push({ material_code: sval(r[0]), product_code: sval(r[1]), customer_name: t(r[5]), customer_code: t(r[6]) }); }
    if (!blank(r?.[5]) && !blank(r[6]) && !cus.has(sval(r[5]))) { cus.add(sval(r[5])); out.customers.push({ customer_name: sval(r[5]), customer_code: sval(r[6]) }); }
  }
  for (const r of (find(sheets, 'CUS-TEM') ?? []).slice(2)) {
    if (!blank(r?.[0]) && !blank(r[3])) out.templateMap.push({ kind: 'aseptic', customer_code: sval(r[0]), customer_name: t(r[1]), template: sval(r[3]) });
    if (!blank(r?.[5]) && !blank(r[8])) out.templateMap.push({ kind: 'strip', customer_code: sval(r[5]), customer_name: t(r[6]), template: sval(r[8]) });
  }
  for (const r of (find(sheets, 'STRIP SPEC') ?? []).slice(3)) {
    if (blank(r?.[0])) continue;
    out.stripSpecs.push({ material_code: sval(r[0]), name: t(r[1]), grammage: t(r[2]), thickness: t(r[3]), width: t(r[4]), tensile: t(r[5]), elongation: t(r[6]), adhesion: t(r[7]) });
  }
  return out;
}
