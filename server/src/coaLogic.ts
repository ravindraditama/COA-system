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
  variantsByProduct(productCode: string): Promise<{ customer_code: string; customer_name: string | null }[]>; // every Data row of a product code (first = priority)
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

// ---------------------------------------------------------------- lookup by product code (no production order)
export interface ProductResolved {
  product_code: string;
  found: boolean;
  customer_code: string;                  // '' = standard (generic) specification
  customer_name: string | null;
  spec_key: string | null;
  spec: Record<string, string> | null;
  variants: { customer_code: string; customer_name: string | null }[];
  template_aseptic: string;
  warnings: string[];
}

/**
 * Specification for a product code taken from the imported "Data" sheet.
 * customerCode === null  -> the standard row (no customer) if there is one, otherwise the only row;
 * customerCode === ''    -> the standard row; any other value -> that customer's own row.
 */
export async function resolveProduct(productCode: string, customerCode: string | null, lk: Lookup): Promise<ProductResolved> {
  const product_code = productCode.trim();
  const warnings: string[] = [];
  const variants = product_code ? await lk.variantsByProduct(product_code) : [];
  const out: ProductResolved = { product_code, found: variants.length > 0, customer_code: '', customer_name: null, spec_key: null, spec: null, variants, template_aseptic: DEFAULT_TEMPLATE.aseptic, warnings };
  if (!variants.length) { warnings.push(`No specification found for product code "${product_code}". Check the code or import the master data (Data sheet).`); return out; }
  const unique = variants.filter((v, i) => variants.findIndex((x) => x.customer_code === v.customer_code) === i);
  out.variants = unique;
  const chosen = customerCode !== null ? unique.find((v) => v.customer_code === customerCode)
    : unique.find((v) => v.customer_code === '') ?? (unique.length === 1 ? unique[0] : undefined);
  if (!chosen) { warnings.push(customerCode ? `This product has no specification for customer ${customerCode}.` : 'Choose a customer to load its specification.'); return out; }
  out.customer_code = chosen.customer_code; out.customer_name = chosen.customer_name;
  out.spec_key = product_code + chosen.customer_code;
  out.spec = await lk.spec(product_code, chosen.customer_code);
  if (chosen.customer_code) out.template_aseptic = ((await lk.template('aseptic', chosen.customer_code))?.trim()) || DEFAULT_TEMPLATE.aseptic;
  return out;
}

// ---------------------------------------------------------------- testing report ("Hasil analisa") import
export type MeasureKey = 'web_width' | 'repeat_length' | 'unit_weight' | 'outer_layer_gram' | 'lam_layer_gram' | 'inner_layer_gram' | 'gm'
  | 'adhesion_inner_al' | 'adhesion_lam' | 'adhesion_outside' | 'moisture' | 'lc' | 'tc';
export const MEASURE_KEYS: MeasureKey[] = ['web_width', 'repeat_length', 'unit_weight', 'outer_layer_gram', 'lam_layer_gram', 'inner_layer_gram', 'gm', 'adhesion_inner_al', 'adhesion_lam', 'adhesion_outside', 'moisture', 'lc', 'tc'];
export type Measures = Partial<Record<MeasureKey, string | number>>;
export type Sheets = Record<string, unknown[][]>; // sheet name -> rows -> cells (0-based columns: A=0 ... L=11)

/** DAVIS1 / DAVIS2 col 69 "Average Inner Layer Adhesion Strength" is divided by 100 to get the COA value (Al-foil and Inside layer / Between Inner PE and Al foil). */
export const ADHESION_DIVISOR = 100;

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === '';
const sval = (v: unknown) => String(v ?? '').trim().replace(/\.0+$/, '');
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = (v: unknown): number | null => { if (blank(v)) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const val = (v: unknown): string | number => (num(v) !== null && typeof v !== 'string' ? (v as number) : typeof v === 'string' && num(v) !== null ? Number(v) : String(v).trim());
const isOrder = (s: string) => /^\d{6,8}$/.test(s);
/** Sheet by name, ignoring case, spaces, "_" and "-": `find(sheets, 'DAVIS1')` also matches "Davis 1" and "davis-1"; `'CUS-TEM'` matches "Cus Tem". */
const sheetKey = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]/g, '');
const find = (sheets: Sheets, name: string) => { const k = Object.keys(sheets).find((n) => sheetKey(n) === sheetKey(name)); return k ? sheets[k] : undefined; };

/** Column of a header (looked up by name in the first 30 rows); falls back to the fixed column number from the Excel when the header is not found. */
export function headerCol(rows: unknown[][], names: string[], fallback: number): number {
  const wanted = names.map(norm);
  for (let r = 0; r < Math.min(rows.length, 30); r++) { const row = rows[r] ?? []; for (let c = 0; c < row.length; c++) { const n = norm(row[c]); if (n && wanted.includes(n)) return c; } }
  return fallback;
}

/**
 * Testing-report workbook, matched by order number:
 *  SLITTING  order B|C        -> web width        ("Slitting Dimension", col F)
 *  PRINTING  order C          -> repeat length    ("Average Repeat Length", col 47)
 *  RCS       order B (a/b/c)  -> unit weight ("Unit Weight"), GM = (GM1+GM2)/2, longitudinal ("AVG-MD"), transversal ("AVG-TC")
 *  DAVIS1/2  order C|J        -> outer/laminated/inner layer grammage (cols 26/42/58), adhesion Al-foil/inner (col 69, divided by 100), moisture (col 80)
 *  (sheet names are matched ignoring case and spaces: "DAVIS1" = "Davis 1")
 */
export function parseTestWorkbook(sheets: Sheets): Map<string, Measures> {
  const out = new Map<string, Measures>();
  const set = (order: string, k: MeasureKey, v: string | number) => { const m = out.get(order) ?? {}; m[k] = v; out.set(order, m); };
  const get = (order: string, k: MeasureKey) => out.get(order)?.[k];

  const slit = find(sheets, 'SLITTING');
  if (slit) {   // last match wins; order in B first, else C
    const vc = headerCol(slit, ['Slitting Dimension'], 5); const byB = new Map<string, string | number>(); const byC = new Map<string, string | number>();
    for (const r of slit) { if (blank(r[vc])) continue; const b = sval(r[1]); const c = sval(r[2]); if (isOrder(b)) byB.set(b, val(r[vc])); if (isOrder(c)) byC.set(c, val(r[vc])); }
    for (const [o, v] of byC) set(o, 'web_width', v);
    for (const [o, v] of byB) set(o, 'web_width', v);
  }
  const prn = find(sheets, 'PRINTING');
  if (prn) {    // first match with a value
    const vc = headerCol(prn, ['Average Repeat Length'], 46);
    for (const r of prn) { const o = sval(r[2]); if (isOrder(o) && !blank(r[vc]) && get(o, 'repeat_length') === undefined) set(o, 'repeat_length', val(r[vc])); }
  }
  const rcs = find(sheets, 'RCS');
  if (rcs) {    // order cell may hold several orders separated by "/"; last match wins
    const uw = headerCol(rcs, ['Unit Weight'], 8); const g1 = headerCol(rcs, ['GM1'], 6); const g2 = headerCol(rcs, ['GM2'], 7);
    const md = headerCol(rcs, ['AVG-MD'], 5); const tc = headerCol(rcs, ['AVG-TC'], 4);
    for (const r of rcs) for (const o of String(r[1] ?? '').split('/').map(sval).filter(isOrder)) {
      if (!blank(r[uw])) set(o, 'unit_weight', val(r[uw]));
      if (num(r[g1]) !== null && num(r[g2]) !== null) set(o, 'gm', (num(r[g1])! + num(r[g2])!) / 2);
      if (!blank(r[md])) set(o, 'lc', val(r[md]));
      if (!blank(r[tc])) set(o, 'tc', val(r[tc]));
    }
  }
  // DAVIS1 then DAVIS2, order in column C (or J): for each value the first source that has it wins, last matching row inside a source
  const dav = ['DAVIS1', 'DAVIS2'].map((n) => find(sheets, n)).filter((x): x is unknown[][] => !!x);
  const metrics: [MeasureKey, string[], number, (v: unknown) => string | number | null][] = [
    ['outer_layer_gram', ['Average Outer Layer Grammage'], 25, val],
    ['lam_layer_gram', ['Average Laminated Layer Grammage'], 41, val],
    ['inner_layer_gram', ['Average Inner Layer Grammage'], 57, val],
    ['adhesion_inner_al', ['Average Inner Layer Adhesion Strength', 'Average Inner Layer Adhesion Strength (N)'], 68, (v) => (num(v) === null ? null : Math.round((num(v)! / ADHESION_DIVISOR) * 10000) / 10000)],
    ['moisture', ['Average Moisture Content'], 79, val],
  ];
  for (const [key, names, fallback, f] of metrics) for (const rows of dav) {
    const vc = headerCol(rows, names, fallback);
    for (const oc of [2, 9]) {
      const last = new Map<string, string | number>();
      for (const r of rows) { const o = sval(r[oc]); if (!isOrder(o) || blank(r[vc])) continue; const v = f(r[vc]); if (v !== null) last.set(o, v); }
      for (const [o, v] of last) if (get(o, key) === undefined) set(o, key, v);
    }
  }
  // Flat sheet: header row containing "order_no" (alternative, simple template)
  for (const [name, rows] of Object.entries(sheets)) {
    const hi = rows.findIndex((r) => (r ?? []).some((c) => norm(c) === 'orderno'));
    if (hi < 0 || ['SLITTING', 'PRINTING', 'RCS', 'DAVIS1', 'DAVIS2'].includes(sheetKey(name))) continue;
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
