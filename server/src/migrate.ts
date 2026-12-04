import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from './config.js';
import { pool, rows } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const seed = <T>(n: string): T[] => JSON.parse(fs.readFileSync(path.resolve(here, `../seed/${n}.json`), 'utf8'));

export async function migrate(): Promise<void> {
  const { database, ...conn } = config.db;
  const c = await mysql.createConnection({ ...conn, multipleStatements: true });
  try {
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await c.query(`USE \`${database}\``);
    await c.query(fs.readFileSync(path.resolve(here, '../sql/schema.sql'), 'utf8'));
  } finally { await c.end(); }
}

const chunk = <T>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Loads the master data exported from "Offline_Make_a_COA.xlsx" the first time (tables empty). */
export async function seedMasterData(force = false): Promise<void> {
  const empty = async (t: string) => Number((await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n) === 0;
  if (force || (await empty('product_specs'))) {
    if (force) await pool.query('DELETE FROM product_specs');
    for (const part of chunk(seed<{ product_code: string; customer_code: string; customer_name: string | null; spec: object }>('product_specs')))
      await pool.query('INSERT IGNORE INTO product_specs (product_code, customer_code, customer_name, spec) VALUES ?', [part.map((s) => [s.product_code, s.customer_code ?? '', s.customer_name, JSON.stringify(s.spec)])]);
  }
  if (force || (await empty('materials'))) {
    if (force) await pool.query('DELETE FROM materials');
    for (const part of chunk(seed<{ material_code: string; product_code: string; customer_name: string; customer_code: string }>('materials')))
      await pool.query('INSERT IGNORE INTO materials (material_code, product_code, customer_name, customer_code) VALUES ?', [part.map((m) => [m.material_code, m.product_code, m.customer_name, m.customer_code])]);
  }
  if (force || (await empty('customers'))) {
    if (force) await pool.query('DELETE FROM customers');
    for (const part of chunk(seed<{ customer_name: string; customer_code: string }>('customers')))
      await pool.query('INSERT IGNORE INTO customers (customer_name, customer_code) VALUES ?', [part.map((m) => [m.customer_name, m.customer_code])]);
  }
  if (force || (await empty('template_map'))) {
    if (force) await pool.query('DELETE FROM template_map');
    await pool.query('INSERT IGNORE INTO template_map (kind, customer_code, customer_name, template) VALUES ?', [seed<{ kind: string; customer_code: string; customer_name: string; template: string }>('template_map').map((t) => [t.kind, t.customer_code, t.customer_name, t.template.trim()])]);
  }
  if (force || (await empty('strip_specs'))) {
    if (force) await pool.query('DELETE FROM strip_specs');
    await pool.query('INSERT IGNORE INTO strip_specs (material_code, name, grammage, thickness, width, tensile, elongation, adhesion) VALUES ?',
      [seed<Record<string, string | null>>('strip_specs').map((s) => [s.material_code, s.name, s.grammage, s.thickness, s.width, s.tensile, s.elongation, s.adhesion])]);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  migrate().then(() => seedMasterData(process.argv.includes('--reseed'))).then(() => { console.log('Schema and master data are ready.'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
}
