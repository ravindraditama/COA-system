import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { autoConclusion, cellValue, verdicts, type CoaDoc } from './model';
import { IMAGE_URL, LAYOUTS, SIGNATURE_FILES, type Cell, type Layout } from './templates';
import { fmtDmy } from '../lib/dates';
import { verdictText } from '../lib/judge';
import './coa.css';

const BORDER: Record<string, string> = { thin: '1px solid #000', medium: '2px solid #000', thick: '3px solid #000', hair: '1px dotted #000', dotted: '1px dotted #000', dashed: '1px dashed #000', double: '3px double #000', mediumDashed: '2px dashed #000' };
const pt = (n: number) => `${Math.round(((n * 96) / 72) * 10) / 10}px`;

type Slot = { cell: Cell } | { empty: true };
const gridCache = new WeakMap<Layout, Slot[][]>();
function gridOf(L: Layout): Slot[][] {
  const hit = gridCache.get(L); if (hit) return hit;
  const nr = L.rows.length, nc = L.cols.length;
  const occ = Array.from({ length: nr }, () => Array<boolean>(nc).fill(false));
  const starts = new Map<string, Cell>(); L.cells.forEach((c) => starts.set(`${c.r},${c.c}`, c));
  const out: Slot[][] = [];
  for (let r = 0; r < nr; r++) {
    const row: Slot[] = [];
    for (let c = 0; c < nc; c++) {
      if (occ[r][c]) continue;
      const cell = starts.get(`${r},${c}`);
      if (cell) { for (let i = 0; i < cell.rs; i++) for (let j = 0; j < cell.cs; j++) if (r + i < nr && c + j < nc) occ[r + i][c + j] = true; row.push({ cell }); }
      else { occ[r][c] = true; row.push({ empty: true }); }
    }
    out.push(row);
  }
  gridCache.set(L, out); return out;
}

function cellCss(c: Cell, clip: boolean, rowH: number): CSSProperties {
  const s = c.st;
  // Rows shorter than a normal text line (e.g. 14-19px address / web-site rows) would otherwise grow past their Excel height.
  const compact = c.rs === 1 && rowH < 20;
  return {
    ...(compact ? { padding: '0 3px', lineHeight: rowH < 16.5 ? 1 : undefined } : {}),
    ...(clip && !s.wrap ? { overflow: 'hidden', textOverflow: 'clip', maxWidth: 0 } : {}),
    fontFamily: `"${s.font}", "Times New Roman", serif`, fontSize: pt(s.size), fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal', textDecoration: s.underline ? 'underline' : 'none',
    color: s.color ?? '#000', textAlign: (s.h === 'center' || s.h === 'right' || s.h === 'justify' ? s.h : 'left') as CSSProperties['textAlign'],
    verticalAlign: s.v === 'center' ? 'middle' : s.v === 'top' ? 'top' : 'bottom', background: s.fill ?? undefined,
    borderLeft: s.bl ? BORDER[s.bl] ?? BORDER.thin : undefined, borderTop: s.bt ? BORDER[s.bt] ?? BORDER.thin : undefined,
    borderRight: s.br ? BORDER[s.br] ?? BORDER.thin : undefined, borderBottom: s.bb ? BORDER[s.bb] ?? BORDER.thin : undefined,
    whiteSpace: s.wrap ? 'pre-wrap' : 'pre',
  };
}

/** Click-to-edit text. The value is committed on blur, so typing is never interrupted by re-renders. */
function Ed({ value, onCommit, edit, multiline }: { value: string; onCommit: (v: string) => void; edit: boolean; multiline?: boolean }) {
  if (!edit) return <span>{value}</span>;
  return (
    <span className="ed" contentEditable suppressContentEditableWarning spellCheck={false}
      onKeyDown={(e) => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); (e.target as HTMLElement).blur(); } }}
      onBlur={(e) => { const v = e.currentTarget.innerText.replace(/\n+$/, ''); if (v !== value) onCommit(v); }}>{value}</span>
  );
}

function DateField({ iso, fmt, onCommit, edit }: { iso: string; fmt: 'iso' | 'dmy'; onCommit: (v: string) => void; edit: boolean }) {
  const shown = fmt === 'iso' ? iso : fmtDmy(iso);
  if (!edit) return <span>{shown}</span>;
  return (<><input className="date-in screen-only" type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : ''} onChange={(e) => onCommit(e.target.value)} /><span className="print-only">{shown}</span></>);
}

export interface CoaSheetProps {
  doc: CoaDoc; edit?: boolean; onChange?: (next: CoaDoc) => void;
  /** Scale on screen (1 = natural size). Printing always fits the page. */
  screenScale?: number;
}

/** Real (rendered) geometry of the table, in sheet pixels. The browser can make a row a little taller than the Excel height, so everything
 *  that depends on position (signatures, logo) and the A4 fit is taken from what is actually on screen instead of the Excel numbers. */
interface Geo { tops: number[]; tableH: number }
const r1 = (n: number) => Math.round(n * 10) / 10;
const sameGeo = (a: Geo | null, b: Geo) => !!a && a.tableH === b.tableH && a.tops.length === b.tops.length && a.tops.every((t, i) => t === b.tops[i]);

export default function CoaSheet({ doc, edit = false, onChange, screenScale = 1 }: CoaSheetProps) {
  const L = LAYOUTS[doc.template];
  const sheetRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const measure = useCallback(() => {
    const sheet = sheetRef.current, table = tableRef.current; if (!sheet || !table || !sheet.offsetWidth) return;
    const sr = sheet.getBoundingClientRect(); const k = sr.width / sheet.offsetWidth || 1;      // current CSS scale (screen zoom / print fit)
    const next: Geo = { tops: Array.from(table.rows, (tr: HTMLTableRowElement) => r1((tr.getBoundingClientRect().top - sr.top) / k)), tableH: r1(table.offsetHeight) };
    setGeo((prev) => (sameGeo(prev, next) ? prev : next));
  }, []);
  useLayoutEffect(() => { measure(); });                                                      // every render: edited text can change row heights
  useEffect(() => {
    const table = tableRef.current; if (!table) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null; ro?.observe(table);
    void document.fonts?.ready.then(measure);                                                 // web fonts change text widths after first paint
    return () => ro?.disconnect();
  }, [measure, L]);
  const nomTops = useMemo(() => { const t = [0]; (L?.rows ?? []).forEach((h) => t.push(t[t.length - 1] + h)); return t; }, [L]);
  /** Row an image belongs to (the row holding its vertical centre): the image keeps its Excel offset from that row, so it moves with it. */
  const anchorRow = (im: { y: number; h: number }): number | null => { const cy = im.y + im.h / 2; const r = nomTops.findIndex((t, i) => i < nomTops.length - 1 && cy >= t && cy < nomTops[i + 1]); return r < 0 ? null : r; };
  const grid = useMemo(() => gridOf(L), [L]);
  const verdictMap = useMemo(() => verdicts(doc, L), [doc, L]);                           // effective (manual choice wins)
  const autoMap = useMemo(() => verdicts({ ...doc, judge: {} }, L), [doc, L]);               // what the automatic rule says
  const autoConc = useMemo(() => autoConclusion({ ...doc, judge: doc.judge }, L), [doc, L]);
  const conclusion = doc.conclusion ?? autoConc;
  const startsAt = useMemo(() => new Map(L.cells.map((c) => [`${c.r},${c.c}`, c] as const)), [L]);
  if (!L) return <div className="coa-missing">Unknown template {doc.template}</div>;

  const isClipped = (c: Cell) => { const n = startsAt.get(`${c.r},${c.c + c.cs}`); return !!n && !!(n.text?.trim() || n.bind || n.default); };
  const setVal = (addr: string, v: string) => {
    const values = { ...doc.values, [addr]: v };
    // an expiry date typed by hand is dropped when the date it is calculated from changes, so it follows the new date again
    for (const e of L.cells) if (e.bind?.t === 'expiry' && e.bind.editable && e.bind.from === addr) delete values[e.addr];
    onChange?.({ ...doc, values });
  };
  const setJudge = (addr: string, v: string) => { const j = { ...doc.judge }; if (v === 'auto') delete j[addr]; else j[addr] = v as 'OK' | 'NG'; onChange?.({ ...doc, judge: j }); };
  const setConclusion = (v: string) => onChange?.({ ...doc, conclusion: v === 'auto' ? undefined : (v as 'OK' | 'NG') });
  const optText = (v: 'OK' | 'NG' | null) => verdictText(v);

  const content = (c: Cell): ReactNode => {
    const b = c.bind;
    if (!b) {
      if (c.text?.trim().startsWith('Conclusion')) {
        const head = c.text.split('：')[0]; const shown = conclusion === 'OK' ? '■OK    □NG' : conclusion === 'NG' ? '□OK    ■NG' : '□OK    □NG';
        if (!edit) return `${head}：${shown}`;
        return (<>{head}：<select className={`judge-sel screen-only ${doc.conclusion ? 'manual' : ''}`} aria-label="Conclusion" value={doc.conclusion ?? 'auto'} onChange={(e) => setConclusion(e.target.value)}>
          <option value="auto">{`Auto: ${optText(autoConc)}`}</option><option value="OK">{optText('OK')}</option><option value="NG">{optText('NG')}</option></select><span className="print-only">{shown}</span></>);
      }
      return c.st.h === 'right' ? c.text?.trimStart() : c.text;   // Excel lets right-aligned text spill left; the padding spaces are not needed
    }
    switch (b.t) {
      case 'judge': return edit
        ? (<><select className={`judge-sel screen-only ${doc.judge[c.addr] ? 'manual' : ''}`} aria-label="Judgment" value={doc.judge[c.addr] ?? 'auto'} onChange={(e) => setJudge(c.addr, e.target.value)}>
            <option value="auto">{`Auto: ${optText(autoMap[c.addr])}`}</option><option value="OK">{optText('OK')}</option><option value="NG">{optText('NG')}</option></select>
          <span className="print-only">{verdictText(verdictMap[c.addr])}</span></>)
        : verdictText(verdictMap[c.addr]);
      case 'expiry': { const v = cellValue(doc, L, c.addr); if (b.editable) return <DateField iso={v} fmt={c.fmt} edit={edit} onCommit={(nv) => setVal(c.addr, nv)} />; return c.fmt === 'iso' ? v : fmtDmy(v); }
      case 'sameas': return fmtDmy(cellValue(doc, L, c.addr));
      case 'date': case 'proddate': return <DateField iso={doc.values[c.addr] ?? ''} fmt={c.fmt} edit={edit} onCommit={(v) => setVal(c.addr, v)} />;
      case 'header': if (b.f === 'produced_date' || b.f === 'expiry_date') return <DateField iso={doc.values[c.addr] ?? ''} fmt="iso" edit={edit} onCommit={(v) => setVal(c.addr, v)} />;
      // falls through
      default: return <Ed value={doc.values[c.addr] ?? ''} edit={edit} multiline={b.t === 'remark'} onCommit={(v) => setVal(c.addr, v)} />;
    }
  };

  // Never shorter than the Excel size, but grows with the real content so nothing at the bottom is clipped and the A4 fit always covers the whole sheet.
  const W = L.widthPx, H = Math.max(L.heightPx, geo?.tableH ?? 0);
  const css = { '--w': `${W}px`, '--h': `${H}px`, '--screen-k': screenScale, '--print-k': Math.min(1, 752 / W, 1075 / H) } as CSSProperties;
  return (
    <div className="coa-fit" style={css}>
      <div ref={sheetRef} className={`coa-sheet ${edit ? 'is-edit' : ''}`} data-template={doc.template}>
        <table ref={tableRef} style={{ width: L.widthPx }}>
          <colgroup>{L.cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <tbody>
            {grid.map((row, r) => (
              <tr key={r} style={{ height: L.rows[r] }}>
                {row.map((slot, i) => 'empty' in slot ? <td key={i} /> : (
                  <td key={i} rowSpan={slot.cell.rs} colSpan={slot.cell.cs} style={cellCss(slot.cell, isClipped(slot.cell), L.rows[r])}>{content(slot.cell)}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
        {L.images.filter((im) => doc.showSignatures || !SIGNATURE_FILES.has(im.file)).map((im, i) => {
          const r = anchorRow(im); const top = geo && r !== null && geo.tops[r] !== undefined ? geo.tops[r] + (im.y - nomTops[r]) : im.y;
          return <img key={i} className="coa-img" alt="" src={IMAGE_URL[im.file]} style={{ left: im.x, top, width: im.w, height: im.h }} />;
        })}
      </div>
    </div>
  );
}
