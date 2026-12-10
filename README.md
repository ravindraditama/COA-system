# COA System — Certificate of Analysis

React + TypeScript frontend · Node.js/Express backend · MySQL 8. It reproduces the Excel COA sheets
(`Offline_Make_a_COA.xlsx`) one-to-one and fills them automatically from imported Excel data, then downloads it as a PDF.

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
   - Actual measurements ← testing report by order number (see the mapping table below); the standard values are filled first.
   **Alternative: start from a Product Code.** On the *Aseptic package* tab choose **Product code** instead of *Order number*, type or pick a product code
   (e.g. `LRFDA250-FP00000UB000-EXPE07EXPE13EXPE15-AL13`) and the specification is read from the imported *Data* sheet.
   - Default = the standard (no customer) specification; if the product has customer-specific versions, pick the **customer version** and the specification
     (and the suggested template from *Cus-Tem*) change accordingly.
   - Optionally also enter a production order no. to fill the header and the testing-report values.
   - After re-importing the master data the same product code immediately returns the new specification — nothing is stored on the COA except what you save.
3. **OK / NG** is judged automatically from specification vs. actual (±, ≥, ≤, ranges, `35+0/-0.5`, grades). Choose OK or NG from the drop-down to override. The conclusion is computed (or chosen manually).
4. **Download PDF** — builds the PDF in the browser and downloads it immediately (no print dialog); each COA fits one A4 page. The file is named `Production No._Customer_Customer Order No._Format`, e.g. `1058928_BINH DUONG NUTIFOOD NUTRITION FOOD JOINT STOCK COMPANY_1000016781_LRBA200SL.pdf`. LS strip / inner sealing strip / pulltab sheets have no customer fields, so their name uses the production no. (or the template code if that is empty). Everything on the sheet is editable before downloading.
5. **LS Strip / Inner sealing strip / Pulltab**: choose the template; specs come from *Strip spec*; expiry = production date + 1 year − 1 day (LS Strip: 15 Dec 2026 → 14 Dec 2027, can be changed by hand; a hand-typed date is dropped when the production date changes) — inner sealing strip / pulltab: +12 months − 1 day, calculated.

Templates included: QCS-103, 104, 105, 106 (aseptic), **CAP (QCS-092, listed right after QCS-106)**, QCS-096, 102 (LS strip), QCS-122 (inner sealing strip), QCS-121 (pulltab).
Layouts (merged cells, borders, fonts, logo/signature positions) were extracted from the Excel into `src/coa/layouts.json`.

## CAP certificate (template *CAP*, document no. LAMI-FRM-QCS-092)
Layout copied from `COA_CAP_2868421.xlsx` (sheet `英文`): Cleancap23 with appearance + total weight, lid weight, length, width, height and diameter.
It is **not connected** to the MES order, master-data or testing-report imports — everything is typed on the sheet. The defaults are the ones in the Excel
(specifications, `12 Months`, tester *Rara*, approver *Dheo*, today's date) and every field can be edited.
- **Choose the template**: *Create COA* → *COA template* → **CAP**. The panel on the left asks for the **Production No.**
- **Saved by Production No.** — type or pick a Production No. and press *Open / start* (or type it in the *Production No.* cell of the sheet). From then on everything typed on the sheet
  (customer, results, OK / NG choices, dates, tester …) is **saved automatically** (0.6 s after the last change, and when the page is closed). Open the same number later and the sheet comes back as it was.
  - A new number starts a clean sheet; results of another record are never copied. If you typed results *before* choosing a number they are kept and saved with it.
  - The type-ahead list under the box shows the saved numbers (newest first). *Delete saved results* removes the record.
  - OK / NG is calculated from *Specification* vs *Test result* (`2.60±0.30`), like the other templates; the Appearance row is OK when the result repeats the specification text. Use the drop-down to override.
- **Download PDF** names the file `Production No._Customer_Customer Order No._Product`, e.g. `2868421_PT Indofood_PO-123_Cleancap23.pdf`.
- Storage: table `cap_results` (created automatically when the server starts with `AUTO_MIGRATE=true`, otherwise run `npm run db:migrate`), API `GET/PUT/DELETE /api/cap`.
  *Save COA* (Saved COAs page) still works for CAP as a separate snapshot.

## Standard values and testing-report mapping (aseptic COA)
Every value below is only a *starting value* — it stays editable on the sheet. Testing-report values are found by **order number**
(sheet and header names, with the fixed column number as fallback if a header is not found).

| COA row | Source |
|---|---|
| Registration | default `0.0` |
| Outside PE and Paperboard | default `Grade 1` |
| Paperboard and Lamination layer | default `Grade 1` |
| Al-foil and Inside layer (103: *Between Inner PE and AL foil*) | DAVIS1 → DAVIS2, col 69 *Average Inner Layer Adhesion Strength* **÷ 100** |
| Bending Force GM (103: *Stiffness GM*) | RCS: (GM1 + GM2) / 2 |
| Edge Wicking, LA/23 | default `0.3` |
| Microbial load | default `<1` |
| Moisture | DAVIS1 → DAVIS2, col 80 *Average Moisture Content* |
| Web width | SLITTING, col F *Slitting Dimension* |
| Repeat length | PRINTING, col 47 *Average Repeat Length* |
| Longitudinal creases | RCS *AVG-MD* |
| Transversal creases | RCS *AVG-TC* |
| Surface oxidation — Outside PE / Inside PE | default `0.5` / `0.1` |
| Outside layer PE | DAVIS1 → DAVIS2, col 26 *Average Outer Layer Grammage* |
| Paperboard · Aluminum foil | manual |
| Lamination layer PE | DAVIS1 → DAVIS2, col 42 *Average Laminated Layer Grammage* |
| Inner layer (103: *Inner PE Weight*) | DAVIS1 → DAVIS2, col 58 *Average Inner Layer Grammage* |
| Unit weight | RCS *Unit Weight* |

**How the testing report (`Offline_Hasil analisa.xlsx`) is read** — see `parseTestWorkbook` in `server/src/coaLogic.ts`:
- Columns are found by the table's `ColumnNN` label in row 1 (DAVIS: `Column26` outer, `Column42` laminate, `Column58` inner layer, `Column69` adhesion, `Column80` moisture), then by header name (the `\nAVE` suffix is ignored), then by the fixed column of the wide original sheet.
- Order cells can hold several orders — `1053967/70` = 1053967 + 1053970, `1002433-34`, `1054512,1052513,…` — and every listed order gets the row's values.
- DAVIS1 / DAVIS2: a row counts for the order in column C first, then for orders listed in *Same-Batch Order Number* (column D). If an order has several rows, the last row that has a value is used.
- **Al-foil and Inside layer** = `Column69` ÷ 100 (`ADHESION_DIVISOR`). **Inner PE weight** = `Column58`. **GM** = (GM1 + GM2) / 2 from RCS; the RCS row that has GM (and its unit weight, which is text like `8,35`) wins over earlier rows of the same order.
- "N/A" or `-` never replaces a number. Sheet names ignore case and spaces (`Davis 1` = `DAVIS1`).
- All of this works on every aseptic template (QCS-103, 104, 105, 106); adhesion and GM are shown as whole numbers on the sheet (`formatMeasure` in `src/coa/model.ts`).

**Values are calculated when the testing report is imported.** Import the report again after updating; keep *Replace all existing testing-report data* ticked so values of earlier imports are removed. The result message lists how many orders were found for each value.

Defaults live in `ROW_DEFAULTS` (`src/coa/model.ts`).

## OK / NG
Each judgement and the conclusion has a drop-down: **Auto** (calculated from specification vs. actual), **■OK □NG** or **□OK ■NG**.

## Things to verify with your real files
- The testing-report **sheet names** must be `SLITTING`, `PRINTING`, `RCS`, `DAVIS1`, `DAVIS2` (case and spaces do not matter: `Davis 1` works). Order numbers are read from column B/C (SLITTING), C (PRINTING), B (RCS, several orders separated by `/`) and C or J (DAVIS). If something is not found, check the header spelling or adjust `parseTestWorkbook` (`server/src/coaLogic.ts`, covered by tests). A simple flat template (`order_no`, `web_width`, …) is also accepted — download it on the Import page.
- Orders whose customer name or material code is missing from the *Others* sheet get a warning (the Excel shows `#N/A` too); fill them by hand or add them to the master data.
- No login (open access) — restrict access at network level.

## Tests
`npm test` — lookup/import logic against the real master data (order 1057000 → customer 2000142, template QCS-104, specs) and the OK/NG rules.

## Changes in v3.4 (v3 + v3.3 combined)
The `coa-system-v3` zip contained only 8 files, all identical to the same files in v3.3, so v3.4 = v3.3 plus the fixes below.
- **QCS-106** — the signature now sits inside its own row, clear of the tester / approver names (the tester row and signature row were made taller; signature images were moved down accordingly).
- **QCS-105** — added the *Standard* (`GB/T 18192-2008`) and *Conclusion* rows exactly as in QCS-104; the conclusion is calculated from the OK / NG rows (or chosen manually) like the other templates.
- **QCS-104 / 105 / 106 address** — the address cell now spans the full width and wraps instead of running into *Post Code* or off the sheet.
- **All templates (`CoaSheet.tsx`)** — signatures and logo follow the real table rows instead of fixed Excel coordinates; short rows no longer grow past their Excel height; the A4 print scale is calculated from the real rendered height, so the bottom lines (address / web site / doc. no.) can never be clipped and the page stays one A4 sheet.
- **Download PDF button** — replaces *Print / Save as PDF*. Uses two new dependencies, `html-to-image` and `pdf-lib` (run `npm install` again).
- **Testing-report rules** — Al-foil and Inside layer = DAVIS col 69 ÷ 100 (was × 2/3); Inner PE weight = DAVIS col 58; GM = (GM1 + GM2) / 2 from RCS. Applies to all aseptic templates. DAVIS / RCS sheet names are now matched ignoring case and spaces. **Re-import the testing report** to refresh stored values.
- **Testing-report import rewritten for the real workbook** — finds columns by `ColumnNN` label / header name, expands shorthand order cells (`1053967/70`), reads same-batch orders, decimal-comma unit weight, `AVG-CD`, and shows how many orders were found per value. Old version found no layer weights and only 1 unit weight in this file. The browser no longer expands RCS's 1,048,576 declared rows. New *Replace* option on the import.

## Changes in v3.8
- **New template CAP (QCS-092)** below QCS-106, fully manual, with results saved automatically per Production No. (see *CAP certificate* above). New table `cap_results`, new route `/api/cap`.
- OK / NG: a text result that is identical to the specification text counts as OK (needed for the CAP *Appearance* row; no existing verdict changes).
- `exportPdf.tsx`: small typing fix (`Blob`) so newer TypeScript versions do not stop `npm run build`.

## Changes in v3.9
- **LS Strip (QCS-096, QCS-102) expiry date**: now production date + 1 year − 1 day (15 Dec 2026 → 14 Dec 2027); it was +18 months. It fills in automatically and can be changed by hand in the date field; changing the production date makes it follow the new date again (clear the field to go back to automatic). Inner sealing strip (QCS-122) and Pulltab (QCS-121) are unchanged.

