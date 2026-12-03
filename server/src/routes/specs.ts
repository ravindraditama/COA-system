import { Router } from 'express';
import { rows } from '../db.js';
import { resolveProduct } from '../coaLogic.js';
import { dbLookup } from '../repo.js';

export const specsRouter = Router();

/** Type-ahead on the product code (contains-match), with how many customer versions each code has. */
specsRouter.get('/suggest', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) { res.json({ data: [] }); return; }
  res.json({ data: await rows('SELECT product_code, COUNT(*) AS versions FROM product_specs WHERE product_code LIKE ? GROUP BY product_code ORDER BY product_code LIMIT 20', [`%${q.replace(/[\\%_]/g, '\\$&')}%`]) });
});

/** Specification of a product code from the imported Data sheet (optionally for one customer code; "" = standard). */
specsRouter.get('/lookup', async (req, res) => {
  const pc = String(req.query.product_code ?? '').trim();
  const cust = req.query.customer_code === undefined ? null : String(req.query.customer_code);
  res.json(await resolveProduct(pc, cust, dbLookup));
});
