import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import CoaSheet from '../coa/CoaSheet';
import type { CoaDoc } from '../coa/model';
import { LAYOUTS } from '../coa/templates';

const A4 = { w: 595.28, h: 841.89 };   // pt
const MARGIN = 14.17;                  // 5 mm, same as the print layout
const PIXEL_RATIO = 3;                 // sharpness of the captured sheet

const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();

/** File name: Production No._Customer_Customer Order No._Format  (empty parts are skipped; strip templates only have a production no.). */
export function coaFileName(doc: CoaDoc): string {
  const L = LAYOUTS[doc.template];
  const header = (f: string) => { const c = L?.cells.find((x) => x.bind?.t === 'header' && (x.bind as { f: string }).f === f); return c ? doc.values[c.addr] ?? '' : ''; };
  const prodCell = L?.cells.find((x) => x.bind?.t === 'prodno');
  const prodNo = header('order_no') || (prodCell ? doc.values[prodCell.addr] : '') || doc.meta.order_no || '';
  const parts = [prodNo, header('customer'), header('customer_order_no'), header('format') || header('cap_product')].map((p) => clean(String(p ?? ''))).filter(Boolean);
  const name = parts.length ? parts.join('_') : `COA_${doc.template}`;
  return name.replace(/[. ]+$/, '').slice(0, 180);
}

const waitFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Renders the sheet off-screen (no edit highlights / drop-downs), captures it and downloads it as a one-page A4 PDF. */
export async function downloadCoaPdf(doc: CoaDoc): Promise<string> {
  const [{ toPng }, { PDFDocument }] = await Promise.all([import('html-to-image'), import('pdf-lib')]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;background:#fff;pointer-events:none';
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(<CoaSheet doc={doc} edit={false} screenScale={1} />));
    await (document.fonts?.ready ?? Promise.resolve());
    await waitFrame(); await waitFrame();                          // let the sheet measure its real row heights
    const node = host.querySelector<HTMLElement>('.coa-fit');
    if (!node) throw new Error('Could not render the COA sheet.');
    const w = node.offsetWidth, h = node.offsetHeight;
    const dataUrl = await toPng(node, { pixelRatio: PIXEL_RATIO, backgroundColor: '#ffffff', width: w, height: h });

    const name = coaFileName(doc);
    const pdf = await PDFDocument.create();
    pdf.setTitle(name); pdf.setProducer('COA System');
    const img = await pdf.embedPng(dataUrl);
    const page = pdf.addPage([A4.w, A4.h]);
    const k = Math.min(0.75, (A4.w - 2 * MARGIN) / w, (A4.h - 2 * MARGIN) / h);   // never bigger than natural size, always inside the margins
    page.drawImage(img, { x: (A4.w - w * k) / 2, y: A4.h - MARGIN - h * k, width: w * k, height: h * k });
    const bytes = await pdf.save();

    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = document.createElement('a'); a.href = url; a.download = `${name}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return `${name}.pdf`;
  } finally { root.unmount(); host.remove(); }
}
