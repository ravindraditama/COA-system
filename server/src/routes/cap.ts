import { Router } from 'express';
import { CapInputError, cleanCapDoc, cleanProductionNo, cleanText, likeContains, queryText } from '../capLogic.js';
import { HttpError, exec, one, rows } from '../db.js';

/**
 * COA "CAP" (LAMI-FRM-QCS-092): everything is typed by hand, and the typed results are kept per Production No.
 * The Production No. travels in the query string / body (never in the URL path), so numbers with "/", spaces or "." are safe.
 */
export const capRouter = Router();
const bad = <T>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof CapInputError) throw new HttpError(400, e.message); throw e; } };

// GET /api/cap?q=&limit=   saved production numbers, newest first (q = part of the number)
capRouter.get('/', async (req, res) => {
  const q = queryText(req.query.q); const limit = Math.min(Math.max(parseInt(queryText(req.query.limit, 4)) || 12, 1), 50);
  const data = q
    ? await rows('SELECT production_no, customer, product, updated_at FROM cap_results WHERE production_no LIKE ? ORDER BY (production_no = ?) DESC, updated_at DESC LIMIT ?', [likeContains(q), q, limit])
    : await rows('SELECT production_no, customer, product, updated_at FROM cap_results ORDER BY updated_at DESC LIMIT ?', [limit]);
  res.json({ data });
});

// GET /api/cap/item?no=2868421   the saved sheet of one production no. (404 when nothing is saved yet)
capRouter.get('/item', async (req, res) => {
  const no = bad(() => cleanProductionNo(req.query.no));
  const r = await one<{ production_no: string; doc: unknown; updated_at: string }>('SELECT production_no, doc, updated_at FROM cap_results WHERE production_no = ?', [no]);
  if (!r) throw new HttpError(404, 'No saved results for this Production No.');
  res.json({ data: { ...r, doc: typeof r.doc === 'string' ? JSON.parse(r.doc) : r.doc } });
});

// PUT /api/cap   { production_no, customer?, product?, doc: { values, judge?, showSignatures? } }   create or overwrite
capRouter.put('/', async (req, res) => {
  const no = bad(() => cleanProductionNo(req.body?.production_no));
  const doc = JSON.stringify(bad(() => cleanCapDoc(req.body?.doc)));
  const customer = cleanText(req.body?.customer); const product = cleanText(req.body?.product);
  await exec('INSERT INTO cap_results (production_no, customer, product, doc) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE customer = ?, product = ?, doc = ?', [no, customer, product, doc, customer, product, doc]);
  const saved = await one<{ production_no: string; updated_at: string }>('SELECT production_no, updated_at FROM cap_results WHERE production_no = ?', [no]);
  res.json({ data: saved });
});

// DELETE /api/cap?no=2868421
capRouter.delete('/', async (req, res) => {
  const no = bad(() => cleanProductionNo(req.query.no));
  const r = await exec('DELETE FROM cap_results WHERE production_no = ?', [no]);
  res.json({ ok: true, deleted: r.affectedRows });
});
