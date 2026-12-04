import { Router } from 'express';
import { exec, one, pool, rows, tx, HttpError } from '../db.js';
import { MEASURE_KEYS, type Measures, type OrderRow } from '../coaLogic.js';
import { seedMasterData } from '../migrate.js';

export const importsRouter = Router();
const chunk = <T>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const s = (v: unknown, max = 255): string | null => { const t = v === null || v === undefined ? '' : String(v).trim(); return t ? t.slice(0, max) : null; };
const d = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const log = (kind: string, filename: unknown, rowsIn: number, saved: number) => exec('INSERT INTO import_log (kind, filename, rows_in, rows_saved) VALUES (?,?,?,?)', [kind, s(filename), rowsIn, saved]);

/** MES pack barcode: the browser reads the (large) workbook and sends one row per order. */
importsRouter.post('/orders', async (req, res) => {
  const list: OrderRow[] = Array.isArray(req.body?.orders) ? req.body.orders : [];
  if (!list.length) throw new HttpError(400, 'No orders found in the file.');
  if (list.length > 200000) throw new HttpError(400, 'Too many orders in one upload.');
  const valid = list.filter((o) => /^\d{5,10}$/.test(String(o.order_no)));
  await tx(async (c) => {
    for (const part of chunk(valid)) {
      await c.query(
        `INSERT INTO orders (order_no, design, product_code_raw, format, customer, product_name, produced_date, expiry_date, po_no, customer_order_no) VALUES ?
         ON DUPLICATE KEY UPDATE design = VALUES(design), product_code_raw = VALUES(product_code_raw), format = VALUES(format), customer = VALUES(customer), product_name = VALUES(product_name),
           produced_date = COALESCE(VALUES(produced_date), produced_date), expiry_date = COALESCE(VALUES(expiry_date), expiry_date),
           po_no = VALUES(po_no), customer_order_no = VALUES(customer_order_no), imported_at = CURRENT_TIMESTAMP`,
        [part.map((o) => [String(o.order_no), s(o.design, 120), s(o.product_code_raw, 120), s(o.format, 60), s(o.customer), s(o.product_name), d(o.produced_date), d(o.expiry_date), s(o.po_no, 120), s(o.customer_order_no, 60)])]);
    }
  });
  await log('mes_orders', req.body?.filename, list.length, valid.length);
  res.json({ received: list.length, saved: valid.length });
});

/** Testing report (Hasil analisa): one measures object per order, merged into any earlier values. */
importsRouter.post('/test-results', async (req, res) => {
  const list: { order_no: string; measures: Measures }[] = Array.isArray(req.body?.results) ? req.body.results : [];
  if (!list.length) throw new HttpError(400, 'No test results found in the file.');
  const valid = list.filter((r) => /^\d{6,8}$/.test(String(r.order_no)) && r.measures && typeof r.measures === 'object');
  await tx(async (c) => {
    if (req.body?.replace === true) await c.query('DELETE FROM test_results');   // start from the new file only (values of earlier imports are removed)
    for (const part of chunk(valid, 300)) {
      await c.query('INSERT INTO test_results (order_no, measures) VALUES ? ON DUPLICATE KEY UPDATE measures = JSON_MERGE_PATCH(measures, VALUES(measures)), imported_at = CURRENT_TIMESTAMP',
        [part.map((r) => [String(r.order_no), JSON.stringify(Object.fromEntries(Object.entries(r.measures).filter(([k]) => (MEASURE_KEYS as string[]).includes(k))))])]);
    }
  });
  await log('test_results', req.body?.filename, list.length, valid.length);
  res.json({ received: list.length, saved: valid.length });
});

/** Re-import of the master data (Data / Others / Cus-Tem / Strip spec) from Offline_Make_a_COA.xlsx — replaces the tables. */
importsRouter.post('/master', async (req, res) => {
  const b = req.body ?? {};
  const specs = Array.isArray(b.specs) ? b.specs : [];
  if (!specs.length) throw new HttpError(400, 'The "Data" sheet has no specification rows.');
  await tx(async (c) => {
    await c.query('DELETE FROM product_specs'); await c.query('DELETE FROM materials'); await c.query('DELETE FROM customers'); await c.query('DELETE FROM template_map'); await c.query('DELETE FROM strip_specs');
    for (const p of chunk<{ product_code: string; customer_code?: string; customer_name?: string; spec: object }>(specs)) await c.query('INSERT IGNORE INTO product_specs (product_code, customer_code, customer_name, spec) VALUES ?', [p.map((x) => [x.product_code, x.customer_code ?? '', s(x.customer_name), JSON.stringify(x.spec)])]);
    for (const p of chunk<Record<string, string>>(b.materials ?? [])) await c.query('INSERT IGNORE INTO materials (material_code, product_code, customer_name, customer_code) VALUES ?', [p.map((x) => [x.material_code, x.product_code, s(x.customer_name), s(x.customer_code, 40)])]);
    for (const p of chunk<Record<string, string>>(b.customers ?? [])) await c.query('INSERT IGNORE INTO customers (customer_name, customer_code) VALUES ?', [p.map((x) => [x.customer_name, x.customer_code])]);
    if ((b.templateMap ?? []).length) await c.query('INSERT IGNORE INTO template_map (kind, customer_code, customer_name, template) VALUES ?', [(b.templateMap as Record<string, string>[]).map((x) => [x.kind, x.customer_code, s(x.customer_name), String(x.template).trim()])]);
    if ((b.stripSpecs ?? []).length) await c.query('INSERT IGNORE INTO strip_specs (material_code, name, grammage, thickness, width, tensile, elongation, adhesion) VALUES ?', [(b.stripSpecs as Record<string, string>[]).map((x) => [x.material_code, x.name, x.grammage, x.thickness, x.width, x.tensile, x.elongation, x.adhesion])]);
  });
  await log('master', b.filename, specs.length, specs.length);
  res.json({ specs: specs.length });
});

/** Dashboard numbers for the Import page. */
importsRouter.get('/status', async (_req, res) => {
  const n = async (t: string) => Number((await one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n);
  res.json({
    orders: await n('orders'), testResults: await n('test_results'), productSpecs: await n('product_specs'), customers: await n('customers'), coas: await n('coas'),
    log: await rows('SELECT kind, filename, rows_in, rows_saved, created_at FROM import_log ORDER BY id DESC LIMIT 8'),
  });
});

importsRouter.post('/reseed', async (_req, res) => { await seedMasterData(true); res.json({ ok: true }); });
void pool;
