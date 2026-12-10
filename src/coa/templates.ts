import layouts from './layouts.json';
import logo from '../assets/img/dc00efb4b8.jpg';
import sigA from '../assets/img/ae54b45f5cr.png';
import sigB from '../assets/img/30fd77d1bb.jpg';
import sigC from '../assets/img/ea66b4902ar.png';
import sigD from '../assets/img/e43575ac23.jpg';
import capTester from '../assets/img/cap-tester.png';
import capApprover from '../assets/img/cap-approver.png';

export interface CellStyle { font: string; size: number; bold: boolean; italic: boolean; underline: boolean; color: string | null; h: string | null; v: string | null; wrap: boolean; bl: string | null; bt: string | null; br: string | null; bb: string | null; fill: string | null }
export type Bind =
  | { t: 'header'; f: string } | { t: 'spec'; col: number } | { t: 'strip'; col: number } | { t: 'expiry'; from: string; months: number; editable?: boolean }
  | { t: 'date' } | { t: 'sameas'; ref: string } | { t: 'actual'; key: string | null; label: string } | { t: 'judge'; label: string }
  | { t: 'tester' } | { t: 'approver' } | { t: 'remark' } | { t: 'prodno' } | { t: 'proddate' } | { t: 'specinput' };
export interface Cell { r: number; c: number; rs: number; cs: number; text: string | null; default: string | null; bind: Bind | null; st: CellStyle; addr: string; fmt: 'iso' | 'dmy' }
export interface LayoutImage { file: string; x: number; y: number; w: number; h: number }
export interface Layout {
  code: string; sheet: string; kind: 'aseptic' | 'strip' | 'other' | 'cap'; cols: number[]; rows: number[]; cells: Cell[]; images: LayoutImage[];
  hdrRow: number | null; specCol: number | null; actualCol: number | null; judgeCol: number | null; bodyEnd: number; widthPx: number; heightPx: number; area: string;
}

export const LAYOUTS = layouts as unknown as Record<string, Layout>;
export const IMAGE_URL: Record<string, string> = {
  'dc00efb4b8.jpg': logo, 'ae54b45f5cr.png': sigA, '30fd77d1bb.jpg': sigB, 'ea66b4902ar.png': sigC, 'e43575ac23.jpg': sigD,
  'cap-tester.png': capTester, 'cap-approver.png': capApprover,
};
export const SIGNATURE_FILES = new Set(['ae54b45f5cr.png', '30fd77d1bb.jpg', 'ea66b4902ar.png', 'e43575ac23.jpg', 'cap-tester.png', 'cap-approver.png']);

/** The CAP certificate is typed by hand (no MES / testing-report link); its results are stored per Production No. */
export const CAP_CODE = 'LAMI-FRM-QCS-092';
export const isCapTemplate = (code: string | undefined) => !!code && LAYOUTS[code]?.kind === 'cap';

export const TEMPLATE_INFO: Record<string, { title: string; group: 'aseptic' | 'strip' | 'other' }> = {
  'LAMI-FRM-QCS-103': { title: 'Aseptic package — QCS-103 (default)', group: 'aseptic' },
  'LAMI-FRM-QCS-104': { title: 'Aseptic package — QCS-104', group: 'aseptic' },
  'LAMI-FRM-QCS-105': { title: 'Aseptic package — QCS-105 (FrieslandCampina)', group: 'aseptic' },
  'LAMI-FRM-QCS-106': { title: 'Aseptic package — QCS-106', group: 'aseptic' },
  [CAP_CODE]: { title: 'CAP — QCS-092 (manual input, saved by Production No.)', group: 'aseptic' },
  'LAMI-FRM-QCS-096': { title: 'LS Strip — QCS-096 (default)', group: 'strip' },
  'LAMI-FRM-QCS-102': { title: 'LS Strip — QCS-102 (with grammage)', group: 'strip' },
  'LAMI-FRM-QCS-122': { title: 'Inner sealing strip — QCS-122', group: 'other' },
  'LAMI-FRM-QCS-121': { title: 'Pulltab — QCS-121', group: 'other' },
};
export const codesOf = (g: 'aseptic' | 'strip' | 'other') => Object.keys(TEMPLATE_INFO).filter((c) => TEMPLATE_INFO[c].group === g);
