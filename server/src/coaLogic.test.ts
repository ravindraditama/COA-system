import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { expandOrders, normalizeMesRows, parseTestWorkbook, resolveOrder, resolveProduct, type Lookup, type OrderRow } from './coaLogic.js';

const seed = (n: string) => JSON.parse(fs.readFileSync(new URL(`../seed/${n}.json`, import.meta.url), 'utf8'));
const specs = seed('product_specs'), mats = seed('materials'), custs = seed('customers'), tmap = seed('template_map');
const lookup: Lookup = {
  productCodeByMaterial: async (m) => mats.find((x: any) => x.material_code === m)?.product_code ?? null,
  customerCodeByName: async (n) => custs.find((x: any) => x.customer_name === n)?.customer_code ?? null,
  customerHasSpecs: async (c) => specs.some((s: any) => s.customer_code === c),
  spec: async (p, c) => specs.find((s: any) => s.product_code === p && s.customer_code === c)?.spec ?? null,
  variantsByProduct: async (p) => specs.filter((s: any) => s.product_code === p).map((s: any) => ({ customer_code: s.customer_code, customer_name: s.customer_name })),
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

const row = (len: number, cells: Record<number, unknown>) => { const r: unknown[] = Array(len).fill(null); for (const [i, v] of Object.entries(cells)) r[Number(i)] = v; return r; };

test('testing report: values are found by header name (user list of 20 rows), averages and conversions applied', () => {
  const m = parseTestWorkbook({
    SLITTING: [row(8, { 1: 'Order', 5: 'Slitting Dimension' }), row(8, { 1: 1051562, 5: 162.0222 }), row(8, { 1: 1051562, 5: 162.0333 })],         // last match wins
    PRINTING: [row(50, { 2: 'Order', 46: 'Average Repeat Length' }), row(50, { 2: 1052798, 46: 129.9 }), row(50, { 2: 1052798, 46: 130.1 })],    // first match wins
    RCS: [row(12, { 1: 'Order', 3: 'AVG-TC', 4: 'x', 5: 'AVG-MD', 6: 'GM1', 7: 'GM2', 9: 'Unit Weight' }), row(12, { 1: '1052798/1052799', 3: 73, 5: 84, 6: 120, 7: 128, 9: 5.8 })],
    DAVIS1: [row(85, { 2: 'Order', 25: 'Average Outer Layer Grammage', 41: 'Average Laminated Layer Grammage', 57: 'Average Inner Layer Grammage', 68: 'Average Inner Layer Adhesion Strength (N)', 79: 'Average Moisture Content' }),
      row(85, { 2: 1052798, 25: 14.2, 41: 25.1, 57: 30.4, 68: 28800, 79: 6.6 })],
    DAVIS2: [row(85, { 2: 'Order', 79: 'Average Moisture Content' }), row(85, { 2: 1052798, 79: 9.9 })],   // DAVIS1 is checked first
  });
  assert.equal(m.get('1051562')?.web_width, 162.0333);
  assert.equal(m.get('1052798')?.repeat_length, 129.9);
  assert.deepEqual([m.get('1052799')?.tc, m.get('1052799')?.lc, m.get('1052799')?.gm, m.get('1052799')?.unit_weight], [73, 84, 124, 5.8]);   // GM = (GM1+GM2)/2
  const d = m.get('1052798')!;
  assert.deepEqual([d.outer_layer_gram, d.lam_layer_gram, d.inner_layer_gram, d.adhesion_inner_al, d.moisture], [14.2, 25.1, 30.4, 288, 6.6]);   // adhesion = col 69 / 100
});

test('testing report: falls back to the fixed column numbers when a header is missing', () => {
  const m = parseTestWorkbook({ DAVIS1: [row(85, { 2: 1052798, 25: 14, 41: 25, 57: 30, 68: 30000, 79: 6 })], PRINTING: [row(50, { 2: 1052798, 46: 130 })], SLITTING: [row(8, { 2: 1052798, 5: 162 })] });
  assert.deepEqual([m.get('1052798')?.outer_layer_gram, m.get('1052798')?.adhesion_inner_al, m.get('1052798')?.moisture, m.get('1052798')?.repeat_length, m.get('1052798')?.web_width], [14, 300, 6, 130, 162]);
});

const PC = 'LRBA125S-FP00000CU080-EXPE07EXPE13EXPE15-AL13';
test('lookup by product code: standard spec by default, customer spec on request, template from the customer', async () => {
  const std = await resolveProduct(PC, null, lookup);
  assert.equal(std.found, true); assert.equal(std.customer_code, ''); assert.equal(std.spec_key, PC);
  assert.equal(std.template_aseptic, 'LAMI-FRM-QCS-103');
  assert.ok(std.variants.length > 20);                       // standard row + many customers
  assert.ok(std.spec && std.spec['12']);                     // web width spec present
  const polari = await resolveProduct(PC, '2000142', lookup);
  assert.equal(polari.customer_name, 'PT POLARI LIMUNUSAINTI'); assert.equal(polari.template_aseptic, 'LAMI-FRM-QCS-104');
  assert.equal(polari.spec?.['12'], '162±0.5');               // same values the order path gives for order 1057000
  assert.equal(polari.spec_key, PC + '2000142');
});

test('lookup by product code: unknown code and unknown customer give warnings, not errors', async () => {
  const none = await resolveProduct('NOT-A-CODE', null, lookup);
  assert.equal(none.found, false); assert.equal(none.spec, null); assert.equal(none.warnings.length, 1);
  const bad = await resolveProduct(PC, '9999999', lookup);
  assert.equal(bad.found, true); assert.equal(bad.spec, null); assert.match(bad.warnings[0], /no specification for customer/i);
});

test('testing report rules: Al-foil/inside adhesion = col 69 / 100, Inner PE weight = col 58, GM = (GM1+GM2)/2 — sheet names may be written "Davis 1", "Rcs"', () => {
  const m = parseTestWorkbook({
    'Rcs': [row(12, { 1: 'Order', 6: 'GM 1', 7: 'GM 2' }), row(12, { 1: 1060001, 6: 120, 7: 127 })],                      // (120 + 127) / 2 = 123.5
    'Davis 1': [row(85, { 2: 'Order', 57: 'Average Inner Layer Grammage', 68: 'Average Inner Layer Adhesion Strength' }),    // header without "(N)"
      row(85, { 2: 1060001, 57: 28.5, 68: 25000 }), row(85, { 2: 1060002 })],                                                // order 1060002 has no value in Davis 1
    'DAVIS 2': [row(85, { 2: 'Order', 57: 'Average Inner Layer Grammage', 68: 'Average Inner Layer Adhesion Strength' }),
      row(85, { 2: 1060002, 57: 31, 68: 23800 })],                                                                           // ... so it is taken from Davis 2
  });
  const a = m.get('1060001')!, b = m.get('1060002')!;
  assert.equal(a.gm, 123.5); assert.equal(a.inner_layer_gram, 28.5); assert.equal(a.adhesion_inner_al, 250);
  assert.equal(b.inner_layer_gram, 31); assert.equal(b.adhesion_inner_al, 238);
});

test('testing report rules: adhesion keeps decimals of the division and ignores empty / text cells', () => {
  const m = parseTestWorkbook({ DAVIS1: [row(85, { 2: 'Order', 68: 'Average Inner Layer Adhesion Strength (N)' }), row(85, { 2: 1060003, 68: 28775 }), row(85, { 2: 1060003, 68: '-' }), row(85, { 2: 1060003, 68: null })] });
  assert.equal(m.get('1060003')?.adhesion_inner_al, 287.75);   // '-' and empty rows do not replace the value
});

// ---- layout of the real "Offline_Hasil analisa.xlsx": filtered tables (DAVIS = 12 columns, row 1 = "ColumnNN" labels, real header on row 3)
const davisSheet = (rows: unknown[][]) => [
  row(12, { 0: 'Column1', 1: 'Column2', 2: 'Column3', 3: 'Column10', 4: 'Column11', 5: 'Column12', 6: 'Column26', 7: 'Column42', 8: 'Column58', 9: 'Column65', 10: 'Column69', 11: 'Column80' }),
  row(12, { 0: 'Aseptic packaging Lamination test form' }),
  row(12, { 0: 'Test date', 2: '检验订单号\nOrder no.', 3: 'Same-Batch Order Number', 6: 'Average Outer Layer Grammage\nAVE', 7: 'Average Laminate Layer Grammage\nAVE', 8: 'Average Inner Layer Grammage\nAVE',
    9: 'Average Inner Layer Adhesion Strength（N)', 10: 'Average Inner Layer Adhesion Strength', 11: 'Average Moisture Content' }),
  ...rows,
];

test('order cells: shorthand, ranges, lists and numbers all expand to full order numbers', () => {
  assert.deepEqual(expandOrders('1053967/70'), ['1053967', '1053970']);
  assert.deepEqual(expandOrders('1054008/035/010/013/014'), ['1054008', '1054035', '1054010', '1054013', '1054014']);
  assert.deepEqual(expandOrders('1055346/452'), ['1055346', '1055452']);
  assert.deepEqual(expandOrders('1002433-34'), ['1002433', '1002434']);
  assert.deepEqual(expandOrders('1054512,1052513, 1052514'), ['1054512', '1052513', '1052514']);
  assert.deepEqual(expandOrders('1053967/1053970'), ['1053967', '1053970']);
  assert.deepEqual(expandOrders(1054860.1054674), ['1054860', '1054674']);
  assert.deepEqual(expandOrders(1053001), ['1053001']); assert.deepEqual(expandOrders('1053001.0'), ['1053001']);
  assert.deepEqual(expandOrders('NEW FORMAT'), []); assert.deepEqual(expandOrders(null), []);
});

test('real layout, DAVIS: Column69 / 100 (not the "(N)" column 65), Column58 inner layer, "Laminate" + "\\nAVE" headers, shorthand and same-batch orders, last row wins', () => {
  const m = parseTestWorkbook({
    'Davis 1': davisSheet([
      row(12, { 2: 1053001, 3: '1053001', 6: 14.5, 7: 28.5, 8: 37.0, 9: 431, 10: 28733.33, 11: 7.8 }),
      row(12, { 2: 1053001, 3: '1053001', 6: 14.7, 7: 28.7, 8: 37.3, 9: 466, 10: 31066.67 }),           // last row with a value wins
      row(12, { 2: '1053967/70', 3: '1053967/70', 6: 14.6, 7: 28.6, 8: 36.5, 9: 492, 10: 32800 }),       // shorthand order
      row(12, { 2: 1054512, 3: '1054512,1052513, 1052514', 8: 25.8, 10: 25756 }),                       // same-batch list
      row(12, { 2: 1052513, 8: 30, 10: 30000 }),                                                          // this order's own row beats the same-batch credit
      row(12, { 2: 1054504, 10: 'N/A', 11: 'N/A' }),
    ]),
    'DAVIS 2': davisSheet([row(12, { 2: 1055099, 3: '1055100', 7: 14.556 })]),
  });
  const a = m.get('1053001')!;
  assert.deepEqual([a.outer_layer_gram, a.lam_layer_gram, a.inner_layer_gram, a.adhesion_inner_al, a.moisture], [14.7, 28.7, 37.3, 310.6667, 7.8]);
  const s = m.get('1053970')!; assert.deepEqual([s.inner_layer_gram, s.adhesion_inner_al], [36.5, 328]); assert.deepEqual(m.get('1053967')?.adhesion_inner_al, 328);
  assert.deepEqual([m.get('1052514')?.inner_layer_gram, m.get('1052514')?.adhesion_inner_al], [25.8, 257.56]);
  assert.deepEqual([m.get('1052513')?.inner_layer_gram, m.get('1052513')?.adhesion_inner_al], [30, 300]);
  assert.equal(m.get('1054504')?.adhesion_inner_al, undefined);                                           // "N/A" is not a value
  assert.equal(m.get('1055100')?.lam_layer_gram, 14.556);                                                  // order only in DAVIS 2, as same-batch
});

test('real layout, RCS: GM = (GM1+GM2)/2, unit weight with decimal comma, AVG-CD = transversal, the row with GM wins, shorthand orders', () => {
  const head = row(9, { 0: 'Prod Date', 1: '\nOrder no.', 2: 'Customer', 3: '\nFormat', 4: 'AVG-CD', 5: 'AVG-MD', 6: 'GM1', 7: 'GM2', 8: 'Unit weight' });
  const m = parseTestWorkbook({ RCS: [head,
    row(9, { 1: '1058653', 4: 68.57, 5: 64.7 }),
    row(9, { 1: '1058653', 4: 80.57, 5: 86.27, 6: 132, 7: 131, 8: '8,35' }),
    row(9, { 1: '1058653', 4: 61, 5: 62 }),                                                                 // a later row without GM must not replace the finished-pack test
    row(9, { 1: 'NEW FORMAT', 2: '1L NEW FORMAT VALIDATION', 4: 64, 5: 65 }),
    row(9, { 1: '1002568/69/71', 4: 65.3, 5: 63.7 }),
  ] });
  const r = m.get('1058653')!;
  assert.deepEqual([r.gm, r.unit_weight, r.lc, r.tc], [131.5, 8.35, 86.27, 80.57]);
  assert.deepEqual([m.get('1002569')?.lc, m.get('1002571')?.tc, m.get('1002568')?.tc], [63.7, 65.3, 65.3]);
  assert.equal(m.has('NEW FORMAT'), false);
});

test('real layout, PRINTING and SLITTING: "N/A" never beats a number, "Order no._1" lists extra orders, long slitting header found', () => {
  const m = parseTestWorkbook({
    PRINTING: [row(5, { 0: 'Column1', 2: 'Column3', 4: 'Column47' }), row(5, { 0: 'Test date', 2: '检验订单号\nOrder no.', 4: 'Average Repeat Length' }),
      row(5, { 2: 1054099, 4: 'N/A' }), row(5, { 2: 1054099, 4: 129.9 }), row(5, { 2: '1055104/05/19', 4: 'N/A' })],
    SLITTING: [row(6, { 1: '检验订单号\nOrder no.', 2: '检验订单号\nOrder no._1', 5: 'Slitting Dimension / Average OS-Side Edge Trim Value of Metallized Film Semi-Finished Product' }),
      row(6, { 1: 1053001, 2: '1053967/1053970', 5: 304.97 }), row(6, { 1: 1053967, 5: 300.1 })],
  });
  assert.equal(m.get('1054099')?.repeat_length, 129.9);
  assert.deepEqual(['1055104', '1055105', '1055119'].map((o) => m.get(o)?.repeat_length), ['N/A', 'N/A', 'N/A']);
  assert.deepEqual([m.get('1053001')?.web_width, m.get('1053970')?.web_width, m.get('1053967')?.web_width], [304.97, 304.97, 300.1]);   // own row (B) beats the extra-orders cell (C)
});

