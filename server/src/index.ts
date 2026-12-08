import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { HttpError, pool } from './db.js';
import { migrate, seedMasterData } from './migrate.js';
import { capRouter } from './routes/cap.js';
import { coasRouter } from './routes/coas.js';
import { importsRouter } from './routes/imports.js';
import { masterRouter } from './routes/master.js';
import { ordersRouter } from './routes/orders.js';
import { specsRouter } from './routes/specs.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'img-src': ["'self'", 'data:'] } } }));
app.use(cors({ origin: config.corsOrigins }));
app.use(express.json({ limit: '30mb' }));

app.get('/api/health', async (_req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });
app.use('/api/orders', ordersRouter);
app.use('/api/specs', specsRouter);
app.use('/api/import', importsRouter);
app.use('/api/cap', capRouter);
app.use('/api/coas', coasRouter);
app.use('/api/master', masterRouter);
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

// Serve the built React app from the same process (npm run build in the project root).
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => { res.sendFile(path.join(dist, 'index.html')); });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
  if ((err as { type?: string }).type === 'entity.too.large') { res.status(413).json({ error: 'File is too large.' }); return; }
  console.error('[error]', err);
  res.status(500).json({ error: 'Internal server error.' });
});

async function main() {
  if (config.autoMigrate) { await migrate(); await seedMasterData(); }
  app.listen(config.port, () => console.log(`COA API listening on :${config.port}`));
}
main().catch((e) => { console.error('Failed to start:', e); process.exit(1); });
