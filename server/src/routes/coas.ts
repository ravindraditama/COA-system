import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { exec, one, rows, HttpError } from '../db.js';

export const coasRouter = Router();
const parse = (r: any) => (r ? { ...r, doc: typeof r.doc === 'string' ? JSON.parse(r.doc) : r.doc } : r);

function body(b: any) {
  if (!b?.template_code || typeof b.doc !== 'object' || !b.doc) throw new HttpError(400, 'template_code and doc are required.');
  const v = b.doc.values ?? {};
  return { template_code: String(b.template_code).slice(0, 40), order_no: b.order_no ? String(b.order_no).slice(0, 20) : null,
    production_no: (b.production_no ?? v.production_no ?? null) ? String(b.production_no ?? v.production_no).slice(0, 60) : null, customer: b.customer ? String(b.customer).slice(0, 255) : null, doc: JSON.stringify(b.doc) };
}

coasRouter.get('/', async (req, res) => {
  const q = String(req.query.q ?? '').trim(); const page = Math.max(parseInt(String(req.query.page)) || 1, 1); const size = Math.min(Math.max(parseInt(String(req.query.pageSize)) || 25, 1), 100);
  const where = q ? 'WHERE order_no LIKE ? OR production_no LIKE ? OR customer LIKE ? OR template_code LIKE ?' : ''; const p = q ? Array(4).fill(`%${q.replace(/[\\%_]/g, '\\$&')}%`) : [];
  const total = Number((await one<{ n: number }>(`SELECT COUNT(*) AS n FROM coas ${where}`, p))!.n);
  const data = await rows(`SELECT id, template_code, order_no, production_no, customer, created_at, updated_at FROM coas ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`, [...p, size, (page - 1) * size]);
  res.json({ data, total, page, pageSize: size });
});
coasRouter.get('/:id', async (req, res) => { const r = await one('SELECT * FROM coas WHERE id = ?', [req.params.id]); if (!r) throw new HttpError(404, 'COA not found.'); res.json({ data: parse(r) }); });
coasRouter.post('/', async (req, res) => {
  const b = body(req.body); const id = randomUUID();
  await exec('INSERT INTO coas (id, template_code, order_no, production_no, customer, doc) VALUES (?,?,?,?,?,?)', [id, b.template_code, b.order_no, b.production_no, b.customer, b.doc]);
  res.status(201).json({ data: parse(await one('SELECT * FROM coas WHERE id = ?', [id])) });
});
coasRouter.put('/:id', async (req, res) => {
  const b = body(req.body);
  const r = await exec('UPDATE coas SET template_code=?, order_no=?, production_no=?, customer=?, doc=? WHERE id=?', [b.template_code, b.order_no, b.production_no, b.customer, b.doc, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'COA not found.');
  res.json({ data: parse(await one('SELECT * FROM coas WHERE id = ?', [req.params.id])) });
});
coasRouter.delete('/:id', async (req, res) => { await exec('DELETE FROM coas WHERE id = ?', [req.params.id]); res.json({ ok: true }); });
