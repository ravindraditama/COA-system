import { useCallback, useEffect, useState } from 'react';
import type { CoaDoc } from '../coa/model';
import { api, errMsg } from '../lib/api';

interface Row { id: string; template_code: string; order_no: string | null; production_no: string | null; customer: string | null; updated_at: string }
const fmt = (s: string) => new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function HistoryPage({ onOpen }: { onOpen: (id: string, doc: CoaDoc) => void }) {
  const [q, setQ] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<{ data: Row[]; total: number }>({ data: [], total: 0 });
  const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(true);
  const size = 25;

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get(`/coas?q=${encodeURIComponent(q)}&page=${page}&pageSize=${size}`)); setError(null); } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, [q, page]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  async function open(id: string) { try { const r = await api.get<{ data: { doc: CoaDoc } }>(`/coas/${id}`); onOpen(id, r.data.doc); } catch (e) { setError(errMsg(e)); } }
  async function remove(r: Row) { if (!window.confirm(`Delete the COA for ${r.order_no ?? r.production_no}?`)) return; try { await api.del(`/coas/${r.id}`); load(); } catch (e) { setError(errMsg(e)); } }
  const pages = Math.max(1, Math.ceil(data.total / size));

  return (
    <div className="page">
      <div className="page-head"><div><h1>Saved COAs</h1><p className="sub">{data.total.toLocaleString()} certificate{data.total === 1 ? '' : 's'}</p></div>
        <input className="inp search" placeholder="Search order, production no., customer, template…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search" /></div>
      {error && <div role="alert" className="alert err">{error}</div>}
      <div className="card tablewrap">
        <table className="tbl">
          <thead><tr><th>Order / Production no.</th><th>Customer</th><th>Template</th><th>Last saved</th><th /></tr></thead>
          <tbody>{data.data.map((r) => (
            <tr key={r.id}><td><b>{r.order_no ?? r.production_no ?? '—'}</b></td><td>{r.customer ?? '—'}</td><td><span className="chip">{r.template_code}</span></td><td>{fmt(r.updated_at)}</td>
              <td className="right"><button className="btn sm" onClick={() => open(r.id)}>Open / Print</button> <button className="btn sm danger" onClick={() => remove(r)}>Delete</button></td></tr>))}</tbody>
        </table>
        {!loading && data.data.length === 0 && <div className="empty">No saved certificates yet.</div>}
        <div className="pager"><span>Page {page} / {pages}</span><span><button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Prev</button> <button className="btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next ›</button></span></div>
      </div>
    </div>
  );
}
