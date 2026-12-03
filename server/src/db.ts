import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { config } from './config.js';

export const pool: Pool = mysql.createPool({ ...config.db, waitForConnections: true, connectionLimit: 10, charset: 'utf8mb4', timezone: 'Z', dateStrings: ['DATE'] });
pool.on('connection', (c) => { c.query("SET time_zone = '+00:00'"); });

export async function rows<T = RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[]> { const [r] = await pool.query<RowDataPacket[]>(sql, params); return r as unknown as T[]; }
export async function one<T = RowDataPacket>(sql: string, params: unknown[] = []): Promise<T | null> { return (await rows<T>(sql, params))[0] ?? null; }
export async function exec(sql: string, params: unknown[] = []): Promise<ResultSetHeader> { const [r] = await pool.query<ResultSetHeader>(sql, params); return r; }
export async function tx<T>(fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); const out = await fn(c); await c.commit(); return out; } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
}
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
