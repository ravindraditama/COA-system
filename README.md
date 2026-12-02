# COA System — Certificate of Analysis

React + TypeScript frontend · Node.js/Express backend · MySQL 8. It reproduces the Excel COA sheets
(`Offline_Make_a_COA.xlsx`) one-to-one and fills them automatically from imported Excel data, then prints to PDF.

## Quick start
```bash
docker run -d --name coa-mysql -e MYSQL_ROOT_PASSWORD=root_pass -e MYSQL_DATABASE=coa_system \
  -e MYSQL_USER=coa -e MYSQL_PASSWORD=coa_pass -p 3306:3306 mysql:8.0     # or use your own MySQL 8
npm run setup                       # installs frontend + server
cp server/.env.example server/.env
npm run server:dev                  # API :4000 — creates tables and loads the master data (specs, templates) on first start
npm run dev                         # web app :5173
```
Production: `npm run start:prod` (builds everything; Express serves the site and the API on `PORT`).

## How a COA is made (same logic as the Excel formulas)
1. **Import once** (menu *Import Excel*):
   | File | Sheets used | Stored in |
   |---|---|---|
   | `Offline_MESpackbarcode.xlsx` | Sheet2 / LIVE / Sheet1 | `orders` (one row per production order) |
   | Testing report (`Offline_Hasil analisa.xlsx`) | SLITTING, PRINTING, RCS, DAVIS1, DAVIS2 | `test_results` |
   | `Offline_Make_a_COA.xlsx` (already loaded at install) | Data, Others, Cus-Tem, Strip spec | `product_specs`, `materials`, `customers`, `template_map`, `strip_specs` |
   After that the Excel files are no longer needed.
2. **Create COA → Aseptic package**: type the production order number.
   - Header (customer, customer order no., PO no., format, design no., produced/expiry date) comes from the MES order.
   - Customer code ← customer name (Others F:G); product code ← first 8 characters of the MES product code (Others A:B).
   - Specification ← Data sheet, key = product code (+ customer code when that customer has its own specs).
   - Template ← Cus-Tem by customer code (default QCS-103). A warning shows if you pick a different template.
   - Actual measurements ← testing report by order number (web width, repeat length, unit weight, inner PE weight, GM = (G+H)/2, adhesion, moisture, creases).
3. **OK / NG** is judged automatically from specification vs. actual (±, ≥, ≤, ranges, `35+0/-0.5`, grades). Click a judgement to override. The conclusion is computed.
4. **Print / Save as PDF** — uses the browser print dialog (choose *Save as PDF*); each COA fits one A4 page. Everything on the sheet is editable before printing.
5. **LS Strip / Inner sealing strip / Pulltab**: choose the template; specs come from *Strip spec*; expiry = production date + 18 months − 1 day (strip) or +12 months − 1 day.

Templates included: QCS-103, 104, 105, 106 (aseptic), QCS-096, 102 (LS strip), QCS-122 (inner sealing strip), QCS-121 (pulltab).
Layouts (merged cells, borders, fonts, logo/signature positions) were extracted from the Excel into `src/coa/layouts.json`.

## Things to verify with your real files
- **Testing-report column positions** were derived from the formulas in the COA workbook (SLITTING B/C→F, PRINTING C→E, RCS B,E–I, DAVIS1/2 C|J, G–L). If your real file differs, adjust `parseTestWorkbook` in `server/src/coaLogic.ts` (covered by `server/src/coaLogic.test.ts`). A simple flat template (`order_no`, `web_width`, …) is also accepted — download it on the Import page.
- Orders whose customer name or material code is missing from the *Others* sheet get a warning (the Excel shows `#N/A` too); fill them by hand on the sheet or add them to the master data.
- No login (open access) — restrict access at network level.

## Tests
`npm test` — lookup/import logic against the real master data (order 1057000 → customer 2000142, template QCS-104, specs) and the OK/NG rules.
