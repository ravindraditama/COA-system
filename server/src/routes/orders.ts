import { Router } from 'express';
import { rows, one, HttpError } from '../db.js';
import { resolveOrder, type OrderRow } from '../coaLogic.js';
import { dbLookup } from '../repo.js';

export const ordersRouter = Router();

/** Type-ahead for the order number box. */
ordersRouter.get('/suggest', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) { res.json({ data: [] }); return; }
  res.json({ data: await rows('SELECT order_no, customer, format, produced_date FROM orders WHERE order_no LIKE ? ORDER BY order_no DESC LIMIT 15', [`${q.replace(/[\\%_]/g, '\\$&')}%`]) });
});

/** Everything the Excel's "Select COA template" sheet computes for an order number. */
ordersRouter.get('/:orderNo', async (req, res) => {
  const order = await one<OrderRow>('SELECT * FROM orders WHERE order_no = ?', [req.params.orderNo]);
  if (!order) throw new HttpError(404, `Order ${req.params.orderNo} was not found. Import the MES pack barcode Excel first.`);
  const resolved = await resolveOrder(order, dbLookup);
  const t = await one<{ measures: unknown }>('SELECT measures FROM test_results WHERE order_no = ?', [order.order_no]);
  const measures = t ? (typeof t.measures === 'string' ? JSON.parse(t.measures) : t.measures) : null;
  res.json({ order, resolved, measures });
});
