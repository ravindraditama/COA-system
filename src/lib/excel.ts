import * as XLSX from 'xlsx';
import type { Sheets } from '../../server/src/coaLogic';

type Cell = { v?: unknown } | undefined;
const hasValue = (c: Cell) => !!c && c.v !== undefined && c.v !== null && c.v !== '';

/**
 * Shrinks a sheet's range to the cells that really hold a value. Some tables declare a huge range (the RCS sheet says 1,048,576 rows),
 * and sheet_to_json would otherwise build a row for every one of them and freeze the browser.
 */
export function trimSheetRange(ws: Record<string, unknown>): void {
  if (!ws['!ref']) return;
  let maxR = -1, maxC = -1;
  const dense = (ws['!data'] as Cell[][] | undefined) ?? (Array.isArray(ws) ? (ws as unknown as Cell[][]) : undefined);
  if (dense) {
    for (let r = 0; r < dense.length; r++) { const row = dense[r]; if (!row) continue; for (let c = row.length - 1; c >= 0; c--) if (hasValue(row[c])) { if (r > maxR) maxR = r; if (c > maxC) maxC = c; break; } }
  } else {
    for (const k of Object.keys(ws)) { if (k[0] === '!') continue; if (!hasValue(ws[k] as Cell)) continue; const a = XLSX.utils.decode_cell(k); if (a.r > maxR) maxR = a.r; if (a.c > maxC) maxC = a.c; }
  }
  if (maxR >= 0 && maxC >= 0) ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } });
}

/** Reads every sheet of an .xlsx in the browser (dates stay as Excel serial numbers; the importers convert them). */
export async function readWorkbook(file: File): Promise<Sheets> {
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', dense: true });
  const out: Sheets = {};
  for (const name of wb.SheetNames) { trimSheetRange(wb.Sheets[name] as unknown as Record<string, unknown>); out[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null }); }
  return out;
}

/** Optional flat template for the testing report (the original "Hasil analisa" layout is also supported). */
export function downloadTestTemplate() {
  const header = ['order_no', 'web_width', 'repeat_length', 'unit_weight', 'outer_layer_gram', 'lam_layer_gram', 'inner_layer_gram', 'gm', 'adhesion_inner_al', 'moisture', 'lc', 'tc'];
  const ws = XLSX.utils.aoa_to_sheet([header, [1057000, 162.0, 129.9, 5.9, 14.2, 25.1, 30.4, 124, 288, 6.0, 84, 73]]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Test Results');
  XLSX.writeFile(wb, 'testing-report-template.xlsx');
}
