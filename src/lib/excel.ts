import * as XLSX from 'xlsx';
import type { Sheets } from '../../server/src/coaLogic';

/** Reads every sheet of an .xlsx in the browser (dates stay as Excel serial numbers; the importers convert them). */
export async function readWorkbook(file: File): Promise<Sheets> {
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', dense: true });
  const out: Sheets = {};
  for (const name of wb.SheetNames) out[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null });
  return out;
}

/** Optional flat template for the testing report (the original "Hasil analisa" layout is also supported). */
export function downloadTestTemplate() {
  const header = ['order_no', 'web_width', 'repeat_length', 'unit_weight', 'inner_pe_weight', 'gm', 'adhesion_inner_al', 'adhesion_lam', 'adhesion_outside', 'moisture', 'lc', 'tc'];
  const ws = XLSX.utils.aoa_to_sheet([header, [1057000, 162.0, 129.9, 5.9, 26, 124, 288, 'Grade 1', 'Grade 1', 6.0, 84, 73]]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Test Results');
  XLSX.writeFile(wb, 'testing-report-template.xlsx');
}
