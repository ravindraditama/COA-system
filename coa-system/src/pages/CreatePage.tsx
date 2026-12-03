import { useCallback, useEffect, useRef, useState } from 'react';
import CoaSheet from '../coa/CoaSheet';
import { applyOrder, applyStrip, newDoc, type CoaDoc, type OrderBundle, type StripSpec } from '../coa/model';
import { codesOf, LAYOUTS, TEMPLATE_INFO } from '../coa/templates';
import { api, errMsg } from '../lib/api';

export interface Initial { id?: string; doc: CoaDoc; nonce: number }
type Group = 'aseptic' | 'strip' | 'other';
const MEASURE_LABELS: [string, string][] = [['web_width', 'Web width'], ['repeat_length', 'Repeat length'], ['unit_weight', 'Unit weight'], ['outer_layer_gram', 'Outside layer PE'], ['lam_layer_gram', 'Lamination layer PE'], ['inner_layer_gram', 'Inner layer'],
  ['gm', 'Bending force GM'], ['adhesion_inner_al', 'Adhesion Al-foil / inside'], ['moisture', 'Moisture'], ['lc', 'Longitudinal creases'], ['tc', 'Transversal creases']];

export default function CreatePage({ initial }: { initial: Initial | null }) {
  const [group, setGroup] = useState<Group>('aseptic');
  const [doc, setDoc] = useState<CoaDoc>(() => newDoc('LAMI-FRM-QCS-103'));
  const [savedId, setSavedId] = useState<string | undefined>();
  const [orderNo, setOrderNo] = useState('');
  const [bundle, setBundle] = useState<OrderBundle | null>(null);
  const [suggest, setSuggest] = useState<{ order_no: string; customer: string }[]>([]);
  const [strips, setStrips] = useState<StripSpec[]>([]);
  const [busy, setBusy] = useState<'load' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const holder = useRef<HTMLDivElement>(null);

  // open a saved COA
  useEffect(() => {
    if (!initial) return;
    setDoc(initial.doc); setSavedId(initial.id); setGroup(TEMPLATE_INFO[initial.doc.template]?.group ?? 'aseptic'); setOrderNo(initial.doc.meta.order_no ?? ''); setBundle(null);
  }, [initial]);

  useEffect(() => { api.get<{ data: StripSpec[] }>('/master/strip-specs').then((r) => setStrips(r.data)).catch(() => undefined); }, []);

  // fit the sheet to the available width on screen
  useEffect(() => {
    const el = holder.current; if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 24) / LAYOUTS[doc.template].widthPx));
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [doc.template]);

  // type-ahead
  useEffect(() => {
    if (orderNo.trim().length < 2 || bundle?.order.order_no === orderNo.trim()) { setSuggest([]); return; }
    const t = setTimeout(() => api.get<{ data: { order_no: string; customer: string }[] }>(`/orders/suggest?q=${encodeURIComponent(orderNo.trim())}`).then((r) => setSuggest(r.data)).catch(() => setSuggest([])), 250);
    return () => clearTimeout(t);
  }, [orderNo, bundle]);

  const pickGroup = (g: Group) => {
    setGroup(g);
    const code = g === 'aseptic' ? (bundle?.resolved.template_aseptic ?? 'LAMI-FRM-QCS-103') : g === 'strip' ? 'LAMI-FRM-QCS-096' : 'LAMI-FRM-QCS-122';
    changeTemplate(code, g);
  };

  function changeTemplate(code: string, g: Group = group, base: CoaDoc = doc, b: OrderBundle | null = bundle) {
    let next = newDoc(code, base);
    if (g === 'aseptic' && b) next = applyOrder(next, b);
    if (g === 'strip') next = applyStrip(next, strips.find((s) => s.material_code === (base.meta.strip_material ?? strips[0]?.material_code)) ?? strips[0]);
    setDoc(next); setSavedId(undefined);
  }

  const loadOrder = useCallback(async (no: string) => {
    setBusy('load'); setError(null); setNotice(null); setSuggest([]);
    try {
      const b = await api.get<OrderBundle>(`/orders/${encodeURIComponent(no.trim())}`);
      setBundle(b); setOrderNo(b.order.order_no);
      const code = b.resolved.template_aseptic;
      setGroup('aseptic'); setDoc(applyOrder(newDoc(code, doc), b)); setSavedId(undefined);
      setNotice(`Order ${b.order.order_no} loaded — template ${code} selected automatically.`);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(null); }
  }, [doc]);

  async function save() {
    setBusy('save'); setError(null); setNotice(null);
    try {
      const L = LAYOUTS[doc.template]; const first = (t: string) => { const c = L.cells.find((x) => x.bind?.t === 'header' && (x.bind as { f: string }).f === t); return c ? doc.values[c.addr] : undefined; };
      const prodNo = L.cells.find((x) => x.bind?.t === 'prodno'); const customer = first('customer');
      const payload = { template_code: doc.template, order_no: doc.meta.order_no ?? null, production_no: prodNo ? doc.values[prodNo.addr] : doc.meta.order_no ?? null, customer: customer ?? null, doc };
      const r = savedId ? await api.put<{ data: { id: string } }>(`/coas/${savedId}`, payload) : await api.post<{ data: { id: string } }>('/coas', payload);
      setSavedId(r.data.id); setNotice('COA saved.');
    } catch (e) { setError(errMsg(e)); } finally { setBusy(null); }
  }

  function printPdf() {
    const prev = document.title;
    document.title = `COA-${doc.meta.order_no ?? 'strip'}-${doc.template}`;
    window.print(); setTimeout(() => { document.title = prev; }, 500);
  }

  const L = LAYOUTS[doc.template];
  const suggested = bundle?.resolved.template_aseptic;
  const found = bundle?.measures ?? {};

  return (
    <div className="create">
      <aside className="panel no-print">
        <div className="tabs" role="tablist">
          {([['aseptic', 'Aseptic package'], ['strip', 'LS Strip'], ['other', 'Inner strip / Pulltab']] as const).map(([g, l]) => (
            <button key={g} role="tab" aria-selected={group === g} className={group === g ? 'on' : ''} onClick={() => pickGroup(g)}>{l}</button>))}
        </div>

        {group === 'aseptic' && (
          <section className="box">
            <label className="lbl" htmlFor="order">Production order number</label>
            <div className="row">
              <input id="order" className="inp" inputMode="numeric" placeholder="e.g. 1057000" value={orderNo} autoComplete="off"
                onChange={(e) => setOrderNo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && orderNo.trim() && loadOrder(orderNo)} />
              <button className="btn primary" disabled={!orderNo.trim() || busy === 'load'} onClick={() => loadOrder(orderNo)}>{busy === 'load' ? 'Loading…' : 'Load'}</button>
            </div>
            {suggest.length > 0 && <ul className="suggest">{suggest.map((s) => <li key={s.order_no}><button onClick={() => loadOrder(s.order_no)}><b>{s.order_no}</b> <span>{s.customer}</span></button></li>)}</ul>}
            <p className="hint">Header, specifications and measurements are filled automatically from the imported MES, master-data and testing-report Excel files.</p>
          </section>
        )}

        {group === 'aseptic' && bundle && (
          <section className="box info">
            <dl>
              <dt>Customer</dt><dd>{bundle.order.customer}</dd>
              <dt>Customer code</dt><dd>{bundle.resolved.customer_code ?? '—'}</dd>
              <dt>Product code</dt><dd className="mono">{bundle.resolved.product_code ?? '—'}</dd>
              <dt>Suggested template</dt><dd><b>{suggested}</b></dd>
            </dl>
            {suggested && doc.template !== suggested && <div className="alert warn">Use wrong template, please use <b>{suggested}</b></div>}
            {bundle.resolved.warnings.map((w) => <div key={w} className="alert warn">{w}</div>)}
            <div className="measures">
              <div className="lbl">Testing report values</div>
              {Object.keys(found).length === 0 && <div className="alert info">No testing-report data imported for this order yet — enter the actual values on the sheet.</div>}
              <ul>{MEASURE_LABELS.map(([k, l]) => <li key={k} className={found[k] !== undefined ? 'ok' : ''}>{l}{found[k] !== undefined && <b>{String(found[k]).slice(0, 8)}</b>}</li>)}</ul>
            </div>
          </section>
        )}

        {group === 'strip' && (
          <section className="box">
            <label className="lbl" htmlFor="mat">LS strip material code</label>
            <select id="mat" className="inp" value={doc.meta.strip_material ?? strips[0]?.material_code ?? ''} onChange={(e) => { const s = strips.find((x) => x.material_code === e.target.value); setDoc(applyStrip(doc, s)); }}>
              {strips.map((s) => <option key={s.material_code} value={s.material_code}>{s.material_code} — {s.name}</option>)}
            </select>
            <p className="hint">Specifications come from the Strip spec table. Enter the production number and production date on the sheet; the expiry date is calculated (+18 months − 1 day).</p>
          </section>
        )}

        <section className="box">
          <label className="lbl" htmlFor="tpl">COA template</label>
          <select id="tpl" className="inp" value={doc.template} onChange={(e) => changeTemplate(e.target.value)}>
            {codesOf(group).map((c) => <option key={c} value={c}>{TEMPLATE_INFO[c].title}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={doc.showSignatures} onChange={(e) => setDoc({ ...doc, showSignatures: e.target.checked })} /> Print signature images</label>
        </section>

        {error && <div role="alert" className="alert err">{error}</div>}
        {notice && <div role="status" className="alert ok">{notice}</div>}

        <div className="actions">
          <button className="btn primary big" onClick={printPdf}>🖨 Print / Save as PDF</button>
          <button className="btn big" onClick={save} disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : savedId ? 'Update saved COA' : 'Save COA'}</button>
          <button className="btn ghost" onClick={() => { changeTemplate(doc.template, group, { ...doc, meta: {} }, null); setBundle(null); setOrderNo(''); setNotice(null); }}>Clear</button>
        </div>
        <p className="hint">Click any highlighted field on the sheet to edit it. Use the OK / NG drop-downs to choose each judgement and the conclusion (Auto = calculated from the specification). In the print dialog choose <b>Save as PDF</b>.</p>
      </aside>

      <section className="stage" ref={holder}>
        <div className="paper print-area"><CoaSheet doc={doc} edit onChange={setDoc} screenScale={scale} /></div>
        <p className="stage-note no-print">{L.sheet} · A4 portrait · {Math.round(scale * 100)}%</p>
      </section>
    </div>
  );
}
