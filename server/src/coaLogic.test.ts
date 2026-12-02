import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { normalizeMesRows, parseTestWorkbook, resolveOrder, type Lookup, type OrderRow } from './coaLogic.js';

const seed = (n: string) => JSON.parse(fs.readFileSync(new URL(`../seed/${n}.json`, import.meta.url), 'utf8'));
const specs = seed('product_specs'), mats = seed('materials'), custs = seed('customers'), tmap = seed('template_map');
const lookup: Lookup = {
  productCodeByMaterial: async (m) => mats.find((x: any) => x.material_code === m)?.product_code ?? null,
  customerCodeByName: async (n) => custs.find((x: any) => x.customer_name === n)?.customer_code ?? null,
  customerHasSpecs: async (c) => specs.some((s: any) => s.customer_code === c),
  spec: async (p, c) => specs.find((s: any) => s.product_code === p && s.customer_code === c)?.spec ?? null,
  template: async (k, c) => tmap.find((t: any) => t.kind === k && t.customer_code === c)?.template ?? null,
};

test('order 1057000 resolves exactly like the Excel sheet (customer 2000142, template QCS-104, specs from Data)', async () => {
  const order: OrderRow = { order_no: '1057000', design: 'L17630-V3', product_code_raw: '31010278L17630-V3', format: 'LRBA125S', customer: 'PT POLARI LIMUNUSAINTI',
    product_name: 'P57810520 PBA VIDORAN XM UHT STR ICE 110ML ND26/1', produced_date: '2026-11-05', expiry_date: '2027-11-04', po_no: '8300078003', customer_order_no: '1000013759' };
  const r = await resolveOrder(order, lookup);
  assert.equal(r.customer_code, '2000142');
  assert.equal(r.product_code, 'LRBA125S-FP00000CU080-EXPE07EXPE13EXPE15-AL13');
  assert.equal(r.template_aseptic, 'LAMI-FRM-QCS-104');
  assert.equal(r.template_strip, 'LAMI-FRM-QCS-102');
  assert.equal(r.spec?.['12'], '162±0.5');   // web width  (Data col 12)
  assert.equal(r.spec?.['11'], '130±0.3');   // repeat length
  assert.equal(r.spec?.['23'], '≤5');        // microbial load
  assert.deepEqual(r.warnings, []);
});

test('unknown customer falls back to the default templates and reports warnings', async () => {
  const r = await resolveOrder({ order_no: '1', design: null, product_code_raw: '99999999X', format: null, customer: 'NOBODY LTD', product_name: null, produced_date: null, expiry_date: null, po_no: null, customer_order_no: null }, lookup);
  assert.equal(r.template_aseptic, 'LAMI-FRM-QCS-103');
  assert.equal(r.template_strip, 'LAMI-FRM-QCS-096');
  assert.equal(r.warnings.length, 2);
});

test('MES import keeps one row per order and converts dates', () => {
  const head = ['ERP_WO', 'FinishedProductPalletBarcode', 'Design', 'Product_Code', 'Format', 'Customer', 'ProductName', 'CompletionTime', 'Production_Date', 'Expired_Date', 'PO', 'SalesOrder'];
  const rows = [head, [1054907, 'a', 'L1', '31010295L1', 'LRBA200S', 'ACME', 'Drink', '2026-09-27', '2026-09-27T00:00:00', '2027-09-26T00:00:00', 'NA1', '1000015468'], [1054907, 'b', 'L1', '31010295L1', 'LRBA200S', 'ACME', 'Drink', '', '2026-09-27', '2027-09-26', 'NA1', '1000015468']];
  const o = normalizeMesRows(rows);
  assert.equal(o.length, 1);
  assert.deepEqual([o[0].order_no, o[0].produced_date, o[0].expiry_date, o[0].customer_order_no], ['1054907', '2026-09-27', '2027-09-26', '1000015468']);
});

test('testing report parsing follows the Excel formulas (SLITTING/PRINTING/RCS/DAVIS)', () => {
  const m = parseTestWorkbook({
    SLITTING: [['', 1051562, '', 'PIONEER', '', 162.0222], ['', 1051562, '', 'PIONEER', '', 162.0333]],        // last match wins
    PRINTING: [['', '', 1052798, '', 129.9], ['', '', 1052798, '', 130.1]],                                   // first match wins
    RCS: [['', '1052798/1052799', '', '', 73, 84, 120, 128, 5.8]],                                            // E=TC F=LC (G+H)/2=GM I=unit weight
    DAVIS1: [['', '', 1052798, '', '', '', 'Grade 1', 'Grade 2', 26, 431, '', 6.6]],                            // G outside, H lam, I inner PE, J adhesion N, L moisture
  });
  assert.equal(m.get('1051562')?.web_width, 162.0333);
  assert.equal(m.get('1052798')?.repeat_length, 129.9);
  assert.deepEqual([m.get('1052799')?.tc, m.get('1052799')?.lc, m.get('1052799')?.gm, m.get('1052799')?.unit_weight], [73, 84, 124, 5.8]);
  const d = m.get('1052798')!;
  assert.deepEqual([d.adhesion_outside, d.adhesion_lam, d.inner_pe_weight, d.adhesion_inner_al, d.moisture], ['Grade 1', 'Grade 2', 26, 287, 6.6]);
});
