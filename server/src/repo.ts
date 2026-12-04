import { one, rows } from './db.js';
import type { Lookup } from './coaLogic.js';

/** MySQL-backed implementation of the lookups used by resolveOrder(). */
export const dbLookup: Lookup = {
  productCodeByMaterial: async (m) => (await one<{ product_code: string }>('SELECT product_code FROM materials WHERE material_code = ?', [m]))?.product_code ?? null,
  customerCodeByName: async (n) => (await one<{ customer_code: string }>('SELECT customer_code FROM customers WHERE customer_name = ?', [n]))?.customer_code ?? null,
  customerHasSpecs: async (c) => !!(await one('SELECT 1 FROM product_specs WHERE customer_code = ? LIMIT 1', [c])),
  spec: async (p, c) => {
    const r = await one<{ spec: unknown }>('SELECT spec FROM product_specs WHERE product_code = ? AND customer_code = ? LIMIT 1', [p, c]);
    return r ? (typeof r.spec === 'string' ? JSON.parse(r.spec) : (r.spec as Record<string, string>)) : null;
  },
  variantsByProduct: async (p) => rows<{ customer_code: string; customer_name: string | null }>('SELECT customer_code, customer_name FROM product_specs WHERE product_code = ? ORDER BY id', [p]),
  template: async (k, c) => (await one<{ template: string }>('SELECT template FROM template_map WHERE kind = ? AND customer_code = ?', [k, c]))?.template ?? null,
};
