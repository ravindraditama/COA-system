import { Router } from 'express';
import { rows } from '../db.js';
export const masterRouter = Router();
masterRouter.get('/strip-specs', async (_req, res) => { res.json({ data: await rows('SELECT * FROM strip_specs ORDER BY material_code') }); });
