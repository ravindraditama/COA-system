import { useCallback, useEffect, useRef, useState } from 'react';
import CoaSheet from '../coa/CoaSheet';
import { applyOrder, applyProduct, applyStrip, newDoc, type CoaDoc, type OrderBundle, type ProductBundle, type StripSpec } from '../coa/model';
import { codesOf, LAYOUTS, TEMPLATE_INFO } from '../coa/templates';
import { api, errMsg } from '../lib/api';
import { downloadCoaPdf } from '../lib/exportPdf';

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
  const [busy, setBusy] = useState<'load' | 'save' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [fmode, setFmode] = useState<'order' | 'product'>('order');       // how an aseptic COA is started
  const [prod, setProd] = useState<ProductBundle | null>(null);
  const [prodInput, setProdInput] = useState('');
  const [prodSuggest, setProdSuggest] = useState<{ product_code: string; versions: number }[]>([]);
  const [optOrder, setOptOrder] = useState('');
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

  useEffect(() => {
    if (fmode !== 'product' || prodInput.trim().length < 2 || prod?.product_code === prodInput.trim()) { setProdSuggest([]); return; }
    const t = setTimeout(() => api.get<{ data: { product_code: string; versions: number }[] }>(`/specs/suggest?q=${encodeURIComponent(prodInput.trim())}`).then((r) => setProdSuggest(r.data)).catch(() => setProdSuggest([])), 250);
    return () => clearTimeout(t);
  }, [prodInput, prod, fmode]);

  const pickGroup = (g: Group) => {
    setGroup(g);
    const code = g === 'aseptic' ? (bundle?.resolved.template_aseptic ?? 'LAMI-FRM-QCS-103') : g === 'strip' ? 'LAMI-FRM-QCS-096' : 'LAMI-FRM-QCS-122';
    changeTemplate(code, g);
  };

  function changeTemplate(code: string, g: Group = group, base: CoaDoc = doc, b: OrderBundle | null = bundle) {
    let next = newDoc(code, base);
    if (g === 'aseptic' && b) next = applyOrder(next, b);
    if (g === 'aseptic' && fmode === 'product' && prod) next = applyProduct(next, prod);   // the chosen product code decides the specification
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

  /** Product code -> specification from the imported Data sheet. customer = null: standard spec; otherwise that customer's version. */
  async function loadProduct(code: string, customer: string | null = null) {
    setBusy('load'); setError(null); setNotice(null); setProdSuggest([]);
    try {
      const q = `/specs/lookup?product_code=${encodeURIComponent(code.trim())}${customer !== null ? `&customer_code=${encodeURIComponent(customer)}` : ''}`;
      const p = await api.get<ProductBundle>(q);
      setProd(p); setProdInput(p.product_code);
      if (!p.found) { setDoc((d) => applyProduct(d, p)); setError(p.warnings[0] ?? 'Product code not found.'); return; }
      const keepGroup: Group = 'aseptic'; setGroup(keepGroup);
      let ob: OrderBundle | null = null; let msg = `Specification loaded for ${p.product_code}${p.customer_code ? ` (customer ${p.customer_code})` : ' (standard)'}.`;
      if (optOrder.trim()) {
        try { ob = await api.get<OrderBundle>(`/orders/${encodeURIComponent(optOrder.trim())}`); setBundle(ob); msg += ` Header and testing-report values taken from order ${ob.order.order_no}.`; }
        catch (e) { setBundle(null); msg += ` Order ${optOrder.trim()} was not found — header left blank.`; void e; }
      } else setBundle(null);
      let next = newDoc(p.template_aseptic, doc);
      if (ob) next = applyOrder(next, ob);
      setDoc(applyProduct(next, p)); setSavedId(undefined); setNotice(msg);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(null); }
  }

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

  /** Builds the PDF in the browser and downloads it straight away (file name: Production No._Customer_Customer Order No._Format). */
  async function downloadPdf() {
    setBusy('pdf'); setError(null); setNotice(null);
    try { const file = await downloadCoaPdf(doc); setNotice(`Downloaded ${file}`); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(null); }
  }

  const L = LAYOUTS[doc.template];
  const suggested = fmode === 'product' ? prod?.template_aseptic : bundle?.resolved.template_aseptic;
  const found = bundle?.measures ?? {};

  return (
    <div className="create">
      <aside className="panel no-print">
        <div className="tabs" role="tablist">
          {([['aseptic', 'Aseptic package'], ['strip', 'LS Strip'], ['other', 'Inner strip / Pulltab']] as const).map(([g, l]) => (
            <button key={g} role="tab" aria-selected={group === g} className={group === g ? 'on' : ''} onClick={() => pickGroup(g)}>{l}</button>))}
        </div>

        {group === 'aseptic' && (
          <div className="seg" role="tablist" aria-label="Start from">
            <button role="tab" aria-selected={fmode === 'order'} className={fmode === 'order' ? 'on' : ''} onClick={() => setFmode('order')}>Order number</button>
            <button role="tab" aria-selected={fmode === 'product'} className={fmode === 'product' ? 'on' : ''} onClick={() => setFmode('product')}>Product code</button>
          </div>
        )}

        {group === 'aseptic' && fmode === 'product' && (
          <section className="box">
            <label className="lbl" htmlFor="pcode">Product code</label>
            <div className="row">
              <input id="pcode" className="inp" placeholder="e.g. LRBA125S-FP00000CU080-EXPE07…" value={prodInput} autoComplete="off" spellCheck={false}
                onChange={(e) => setProdInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && prodInput.trim() && loadProduct(prodInput)} />
              <button className="btn primary" disabled={!prodInput.trim() || busy === 'load'} onClick={() => loadProduct(prodInput)}>{busy === 'load' ? 'Loading…' : 'Load'}</button>
            </div>
            {prodSuggest.length > 0 && <ul className="suggest">{prodSuggest.map((s) => <li key={s.product_code}><button onClick={() => loadProduct(s.product_code)}><b className="mono">{s.product_code}</b> <span>{s.versions > 1 ? `${s.versions} versions` : ''}</span></button></li>)}</ul>}
            <label className="lbl" htmlFor="optorder" style={{ marginTop: 12 }}>Production order no. (optional)</label>
            <input id="optorder" className="inp" inputMode="numeric" placeholder="to also fill header + testing report" value={optOrder} onChange={(e) => setOptOrder(e.target.value)} />
            <p className="hint">The specification comes from the imported <b>Data</b> sheet. Change the product code (or the customer version) and the specification on the sheet changes with it. Everything stays editable.</p>
          </section>
        )}

        {group === 'aseptic' && fmode === 'product' && prod && (
          <section className="box info">
            <dl>
              <dt>Product code</dt><dd className="mono">{prod.product_code}</dd>
              <dt>Customer version</dt>
              <dd><select className="inp" aria-label="Customer version" value={prod.customer_code} onChange={(e) => loadProduct(prod.product_code, e.target.value)} disabled={prod.variants.length < 2}>
                {!prod.variants.some((v) => v.customer_code === prod.customer_code) && <option value={prod.customer_code}>— choose —</option>}
                {prod.variants.map((v) => <option key={v.customer_code} value={v.customer_code}>{v.customer_code ? `${v.customer_code} — ${v.customer_name ?? ''}` : 'Standard (no customer)'}</option>)}
              </select></dd>
              <dt>Specification</dt><dd>{prod.spec ? <b className="okc">✓ {Object.keys(prod.spec).length} values loaded</b> : '—'}</dd>
              <dt>Suggested template</dt><dd><b>{prod.template_aseptic}</b></dd>
            </dl>
            {suggested && doc.template !== suggested && <div className="alert warn">Use wrong template, please use <b>{suggested}</b></div>}
            {prod.warnings.map((w) => <div key={w} className="alert warn">{w}</div>)}
            {bundle && <div className="alert info">Header and testing-report values are from order <b>{bundle.order.order_no}</b>.</div>}
          </section>
        )}

        {group === 'aseptic' && fmode === 'order' && (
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

        {group === 'aseptic' && fmode === 'order' && bundle && (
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
          <button className="btn primary big" onClick={downloadPdf} disabled={busy === 'pdf'}>{busy === 'pdf' ? 'Creating PDF…' : '⬇ Download PDF'}</button>
          <button className="btn big" onClick={save} disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : savedId ? 'Update saved COA' : 'Save COA'}</button>
          <button className="btn ghost" onClick={() => { changeTemplate(doc.template, group, { ...doc, meta: {} }, null); setBundle(null); setOrderNo(''); setProd(null); setProdInput(''); setOptOrder(''); setNotice(null); }}>Clear</button>
        </div>
        <p className="hint">Click any highlighted field on the sheet to edit it. Use the OK / NG drop-downs to choose each judgement and the conclusion (Auto = calculated from the specification). <b>Download PDF</b> saves the COA straight to your browser's download folder as <i>Production No._Customer_Customer Order No._Format</i>.</p>
      </aside>

      <section className="stage" ref={holder}>
        <div className="paper print-area"><CoaSheet doc={doc} edit onChange={setDoc} screenScale={scale} /></div>
        <p className="stage-note no-print">{L.sheet} · A4 portrait · {Math.round(scale * 100)}%</p>
      </section>
    </div>
  );
}
