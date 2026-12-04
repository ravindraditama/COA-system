import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, errMsg } from '../lib/api';
import { downloadTestTemplate, readWorkbook } from '../lib/excel';
import { normalizeMesRows, parseMasterWorkbook, parseTestWorkbook, type OrderRow } from '../../server/src/coaLogic';

const MEASURE_NAMES: [string, string][] = [['web_width', 'Web width'], ['repeat_length', 'Repeat length'], ['unit_weight', 'Unit weight'], ['gm', 'GM'], ['lc', 'Longitudinal creases'], ['tc', 'Transversal creases'],
  ['outer_layer_gram', 'Outside layer PE'], ['lam_layer_gram', 'Lamination layer PE'], ['inner_layer_gram', 'Inner layer / Inner PE weight'], ['adhesion_inner_al', 'Al-foil and Inside layer (adhesion)'], ['moisture', 'Moisture']];

interface Status { orders: number; testResults: number; productSpecs: number; customers: number; coas: number; log: { kind: string; filename: string | null; rows_in: number; rows_saved: number; created_at: string }[] }
type Result = { ok: boolean; text: string };
const KIND: Record<string, string> = { mes_orders: 'MES pack barcode', test_results: 'Testing report', master: 'Master data' };
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

function Drop({ title, desc, sheets, count, countLabel, busy, result, onFile, extra }: { title: string; desc: string; sheets: string; count: number | undefined; countLabel: string; busy: string | null; result: Result | null; onFile: (f: File) => void; extra?: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <section className="card imp">
      <header><h2>{title}</h2><div className="count"><b>{count === undefined ? '—' : count.toLocaleString()}</b><span>{countLabel}</span></div></header>
      <p className="sub">{desc}</p>
      <div className="sheets">Expected sheets: {sheets}</div>
      <div className="drop" role="button" tabIndex={0} onClick={() => ref.current?.click()} onKeyDown={(e) => e.key === 'Enter' && ref.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
        {busy ? <span className="spin">⏳ {busy}</span> : <><span className="big">⬆</span> Click or drop the Excel file here</>}
        <input ref={ref} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      </div>
      {result && <div role="status" className={`alert ${result.ok ? 'ok' : 'err'}`}>{result.text}</div>}
      {extra}
    </section>
  );
}

export default function ImportPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<Record<string, string | null>>({});
  const [res, setRes] = useState<Record<string, Result | null>>({});
  const [replaceTest, setReplaceTest] = useState(true);
  const refresh = useCallback(() => api.get<Status>('/import/status').then(setStatus).catch(() => undefined), []);
  useEffect(() => { refresh(); }, [refresh]);

  async function run(key: string, f: File, job: (sheets: Awaited<ReturnType<typeof readWorkbook>>) => Promise<string>) {
    setBusy((b) => ({ ...b, [key]: 'Reading Excel…' })); setRes((r) => ({ ...r, [key]: null }));
    try { const sheets = await readWorkbook(f); const text = await job(sheets); setRes((r) => ({ ...r, [key]: { ok: true, text } })); refresh(); }
    catch (e) { setRes((r) => ({ ...r, [key]: { ok: false, text: errMsg(e) } })); }
    finally { setBusy((b) => ({ ...b, [key]: null })); }
  }
  const say = (key: string, m: string) => setBusy((b) => ({ ...b, [key]: m }));

  const mes = (f: File) => run('mes', f, async (sheets) => {
    const all = new Map<string, OrderRow>();
    for (const rows of Object.values(sheets)) for (const o of normalizeMesRows(rows)) { const have = all.get(o.order_no); if (!have || (!have.produced_date && o.produced_date)) all.set(o.order_no, { ...have, ...o }); }
    if (!all.size) throw new Error('No order rows found. Expected the columns ERP_WO, Product_Code, Format, Customer, Production_Date, PO, SalesOrder (sheets Sheet2 / LIVE / Sheet1).');
    const parts = chunk([...all.values()], 4000); let saved = 0;
    for (let i = 0; i < parts.length; i++) { say('mes', `Saving ${i + 1} / ${parts.length}…`); saved += (await api.post<{ saved: number }>('/import/orders', { orders: parts[i], filename: f.name })).saved; }
    return `Imported ${saved.toLocaleString()} production orders from ${f.name}.`;
  });
  const test = (f: File) => run('test', f, async (sheets) => {
    const m = parseTestWorkbook(sheets); const list = [...m.entries()].map(([order_no, measures]) => ({ order_no, measures }));
    if (!list.length) throw new Error('No test results found. Expected the sheets SLITTING, PRINTING, RCS, DAVIS1, DAVIS2 (or a flat sheet with an order_no column).');
    const parts = chunk(list, 8000); let saved = 0;       // one request for a normal report, so "replace" is all-or-nothing
    for (let i = 0; i < parts.length; i++) { say('test', `Saving ${i + 1} / ${parts.length}…`); saved += (await api.post<{ saved: number }>('/import/test-results', { results: parts[i], filename: f.name, replace: replaceTest && i === 0 })).saved; }
    const found = MEASURE_NAMES.map(([k, label]) => `${label}: ${list.filter((x) => (x.measures as Record<string, unknown>)[k] !== undefined).length.toLocaleString()}`).join(' · ');
    const missing = MEASURE_NAMES.filter(([k]) => !list.some((x) => (x.measures as Record<string, unknown>)[k] !== undefined)).map(([, l]) => l);
    return `Imported measurements for ${saved.toLocaleString()} orders from ${f.name}${replaceTest ? ' (previous testing-report data replaced)' : ''}. Orders found per value — ${found}.${missing.length ? ` NOT FOUND: ${missing.join(', ')} — check that sheet / column.` : ''}`;
  });
  const master = (f: File) => run('master', f, async (sheets) => {
    const d = parseMasterWorkbook(sheets);
    if (!d.specs.length) throw new Error('The "Data" sheet has no specification rows. Expected the sheets Data, Others, Cus-Tem and Strip spec.');
    if (!window.confirm(`Replace the current master data with ${d.specs.length.toLocaleString()} specifications from ${f.name}?`)) throw new Error('Cancelled.');
    say('master', 'Saving…'); await api.post('/import/master', { ...d, filename: f.name });
    return `Master data replaced: ${d.specs.length.toLocaleString()} specifications, ${d.materials.length.toLocaleString()} materials, ${d.customers.length.toLocaleString()} customers.`;
  });

  return (
    <div className="page">
      <div className="page-head"><div><h1>Import Excel data</h1><p className="sub">Upload the source Excel files once — the data is stored in the database, so the Excel files are no longer needed to make a COA.</p></div></div>
      <div className="grid3">
        <Drop title="1 · MES pack barcode" desc="Customer, PO, customer order no., format, design, product code and production / expiry date for every production order." sheets="Sheet2 · LIVE · Sheet1"
          count={status?.orders} countLabel="orders" busy={busy.mes ?? null} result={res.mes ?? null} onFile={mes} />
        <Drop title="2 · Testing report" desc="Measured values (web width, repeat length, unit weight, GM, adhesion, moisture, creases…) matched by order number. Al-foil adhesion = DAVIS col 69 ÷ 100; GM = (GM1 + GM2) / 2. Import again to refresh values of existing orders." sheets="SLITTING · PRINTING · RCS · DAVIS1 · DAVIS2 (sheet names ignore case / spaces; columns found by their Column label or header name)"
          count={status?.testResults} countLabel="orders with results" busy={busy.test ?? null} result={res.test ?? null} onFile={test}
          extra={<>
            <label className="check"><input type="checkbox" checked={replaceTest} onChange={(e) => setReplaceTest(e.target.checked)} /> Replace all existing testing-report data (recommended — removes values from earlier imports)</label>
            <button className="btn sm" onClick={downloadTestTemplate}>⬇ Download simple template</button></>} />
        <Drop title="3 · Master data" desc="Product specifications, customer codes and COA template per customer. Already loaded; only re-import after the specs change." sheets="Data · Others · Cus-Tem · Strip spec"
          count={status?.productSpecs} countLabel="specifications" busy={busy.master ?? null} result={res.master ?? null} onFile={master} />
      </div>
      <section className="card log">
        <h2>Recent imports</h2>
        {!status?.log.length ? <div className="empty">Nothing imported yet.</div> : (
          <table className="tbl"><thead><tr><th>When</th><th>Type</th><th>File</th><th className="right">Rows read</th><th className="right">Saved</th></tr></thead>
            <tbody>{status.log.map((l, i) => <tr key={i}><td>{when(l.created_at)}</td><td>{KIND[l.kind] ?? l.kind}</td><td>{l.filename ?? '—'}</td><td className="right">{l.rows_in.toLocaleString()}</td><td className="right">{l.rows_saved.toLocaleString()}</td></tr>)}</tbody></table>)}
      </section>
    </div>
  );
}
