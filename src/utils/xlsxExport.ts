import type {
  ComputedPayslip,
  Employee,
  Loan,
  ManualSalaryPayment,
  MonthlyTimesheet,
  ParametricAlignment,
  ParametricSheetDirection,
  PayrollReport,
  PayrollSettings,
} from '../types/payroll';
import type { ParametricTableData } from './parametricReport';
import {
  OVERTIME_BASE_MODE_LABELS,
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  SALARY_TIER_LABELS,
  buildPayslipLineItems,
  calculateSalaryDurationSinceHire,
  formatPeriodLabel,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  getJalaliMonthAndYear,
  getMonthFromPeriodKey,
  getPeriodDays,
  isEmployeeDecreeRegistered,
  isWorkDaysApplicableContract,
  normalizeCustomTierAmounts,
  normalizeManualSalaries,
  resolveEmployeeContractBaseSalary,
  resolveEmployeeDecreeWorkDayRate,
  resolveEmployeeNameParts,
  resolveEmployeeSeniority,
  resolveManualSalaryUnitType,
  splitPersianFullName,
  sumCustomTierAmounts,
  toEnglishDigits,
  toPersianDigits,
} from './payroll';

export interface ThreeColumnExcelRow {
  code: string;
  title: string;
  amount: number;
}

export type ThreeColumnExportSource =
  | 'net-payroll'
  | 'salary-tiers-breakdown'
  | 'manual-payments';

export const THREE_COLUMN_SOURCE_LABELS: Record<
  ThreeColumnExportSource,
  string
> = {
  'net-payroll': 'خالص پرداختی هر کارمند',
  'salary-tiers-breakdown': 'تفکیک حقوق‌های چندگانه و پرداخت‌های دستی (کد-۱، کد-۲...)',
  'manual-payments': 'پرداخت‌های حقوق دستی دوره',
};

export interface BuildThreeColumnRowsParams {
  source: ThreeColumnExportSource;
  report: PayrollReport;
  employees: Employee[];
  manualPayments: ManualSalaryPayment[];
  periodKey: string;
}

export function buildThreeColumnRows({
  source,
  report,
  employees,
  manualPayments,
  periodKey,
}: BuildThreeColumnRowsParams): ThreeColumnExcelRow[] {
  if (source === 'net-payroll') {
    return report.payslips.map((slip) => ({
      code: toEnglishDigits(slip.employee.personnelCode.trim()),
      title: slip.isManualOverride
        ? `${slip.employee.fullName} (حقوق دستی توافقی)`
        : slip.employee.fullName,
      amount: Math.round(slip.netPayable),
    }));
  }

  if (source === 'manual-payments') {
    const empMap = new Map<string, Employee>();
    for (const emp of employees) {
      empMap.set(emp.id, emp);
    }

    const periodItems = manualPayments.filter((p) => {
      if (p.periodKey !== periodKey || !Number.isFinite(p.amount) || p.amount <= 0) {
        return false;
      }
      const emp = empMap.get(p.employeeId);
      return !emp || emp.isActive;
    });

    const perEmployeeCounter = new Map<string, number>();
    return periodItems.map((item) => {
      const emp = empMap.get(item.employeeId);
      const baseCode = toEnglishDigits(
        (emp?.personnelCode || item.referenceCode || item.employeeId).trim()
      );
      const seenCount = perEmployeeCounter.get(item.employeeId) ?? 0;
      perEmployeeCounter.set(item.employeeId, seenCount + 1);
      const code = seenCount === 0 ? baseCode : `${baseCode}-${seenCount}`;
      const defaultDesc =
        item.mode === 'override' ? 'حقوق دستی توافقی' : 'پرداخت حقوق دستی';
      const detail = item.description.trim() || defaultDesc;
      const title = emp ? `${emp.fullName} - ${detail}` : detail;
      return {
        code,
        title,
        amount: Math.round(item.amount),
      };
    });
  }

  // 'salary-tiers-breakdown':
  // Emits active employees' non-zero manual tiers (حقوق اول..پنجم) + period manual payments
  // using Excel sub-code convention matching Screenshot (e.g. 1001, 1001-1, 1001-2).
  const activeEmployees = employees.filter((e) => e.isActive);
  const rows: ThreeColumnExcelRow[] = [];

  for (const emp of activeEmployees) {
    const baseCode = toEnglishDigits(emp.personnelCode.trim());
    const tiers = normalizeManualSalaries(
      emp.manualSalaries,
      emp.baseMonthlySalary
    );
    let subIndex = 0;

    for (let i = 0; i < tiers.length; i += 1) {
      const tierAmount = Math.round(tiers[i]);
      if (tierAmount <= 0) continue;
      const code = subIndex === 0 ? baseCode : `${baseCode}-${subIndex}`;
      rows.push({
        code,
        title: `${emp.fullName} - ${SALARY_TIER_LABELS[i]}`,
        amount: tierAmount,
      });
      subIndex += 1;
    }

    const empManualPayments = manualPayments.filter(
      (p) =>
        p.employeeId === emp.id &&
        p.periodKey === periodKey &&
        Number.isFinite(p.amount) &&
        p.amount > 0
    );
    for (const mp of empManualPayments) {
      const code = subIndex === 0 ? baseCode : `${baseCode}-${subIndex}`;
      const detail =
        mp.description.trim() ||
        (mp.mode === 'override' ? 'حقوق دستی توافقی' : 'پرداخت حقوق دستی مجزا');
      rows.push({
        code,
        title: `${emp.fullName} - ${detail}`,
        amount: Math.round(mp.amount),
      });
      subIndex += 1;
    }
  }

  return rows;
}

export interface RtlXlsxOptions {
  includeHeaderRow?: boolean;
  sheetName?: string;
  headers?: [string, string, string];
}

function escapeXml(raw: string): string {
  // Strip XML 1.0 invalid control characters and escape special entities.
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC32_TABLE = makeCrc32Table();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

export function buildZipStore(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  // Fixed valid DOS time/date (2026-01-01 00:00:00)
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = entry.data;
    const checksum = crc32(dataBytes);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true); // Local file header signature
    lView.setUint16(4, 20, true); // Version needed to extract (2.0)
    lView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lView.setUint16(8, 0, true); // Compression method: 0 (STORE)
    lView.setUint16(10, dosTime, true);
    lView.setUint16(12, dosDate, true);
    lView.setUint32(14, checksum, true);
    lView.setUint32(18, dataBytes.length, true); // Compressed size
    lView.setUint32(22, dataBytes.length, true); // Uncompressed size
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cView = new DataView(centralHeader.buffer);
    cView.setUint32(0, 0x02014b50, true); // Central directory signature
    cView.setUint16(4, 20, true); // Version made by
    cView.setUint16(6, 20, true); // Version needed
    cView.setUint16(8, 0x0800, true); // UTF-8 flag
    cView.setUint16(10, 0, true); // Compression method: 0 (STORE)
    cView.setUint16(12, dosTime, true);
    cView.setUint16(14, dosDate, true);
    cView.setUint32(16, checksum, true);
    cView.setUint32(20, dataBytes.length, true);
    cView.setUint32(24, dataBytes.length, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint16(30, 0, true); // Extra field length
    cView.setUint16(32, 0, true); // File comment length
    cView.setUint16(34, 0, true); // Disk number start
    cView.setUint16(36, 0, true); // Internal file attributes
    cView.setUint32(38, 0, true); // External file attributes
    cView.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true); // End of central directory signature
  eView.setUint16(4, 0, true); // Disk number
  eView.setUint16(6, 0, true); // Central dir start disk
  eView.setUint16(8, entries.length, true);
  eView.setUint16(10, entries.length, true);
  eView.setUint32(12, centralSize, true);
  eView.setUint32(16, offset, true);
  eView.setUint16(20, 0, true); // Comment length

  const totalSize = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

/**
 * Generates a genuine OOXML (.xlsx) workbook with:
 * - Sheet1 in RTL layout (rightToLeft="1": Col A on right, Col B middle, Col C left)
 * - Calibri 11pt typography
 * - Real Excel numeric cells formatted as "#,##0" (e.g. 6,417,600)
 */
export function buildRtlThreeColumnXlsx(
  rows: ReadonlyArray<ThreeColumnExcelRow>,
  options: RtlXlsxOptions = {}
): Uint8Array {
  const includeHeaderRow = options.includeHeaderRow ?? false;
  const rawSheetName = (options.sheetName ?? 'Sheet1').trim() || 'Sheet1';
  // Excel sheet names cannot contain : \ / ? * [ ] and max length 31
  const sheetName = rawSheetName.replace(/[:\\/?*[\]]/g, '').slice(0, 31) || 'Sheet1';
  const headers: [string, string, string] = options.headers ?? [
    'کد',
    'نام / شرح',
    'مبلغ',
  ];

  // Auto-calculate generous column widths matching Excel appearance
  const maxCodeLen = Math.max(
    10,
    includeHeaderRow ? headers[0].length : 0,
    ...rows.map((r) => r.code.length + 2)
  );
  const maxTitleLen = Math.max(
    28,
    includeHeaderRow ? headers[1].length + 4 : 0,
    ...rows.map((r) => r.title.length + 6)
  );
  const maxAmountLen = Math.max(
    16,
    includeHeaderRow ? headers[2].length + 4 : 0,
    ...rows.map((r) => Math.round(r.amount).toLocaleString('en-US').length + 4)
  );

  const colAWidth = Math.min(28, maxCodeLen);
  const colBWidth = Math.min(60, maxTitleLen);
  const colCWidth = Math.min(26, maxAmountLen);

  const sheetRowsXml: string[] = [];
  let rowIndex = 1;

  if (includeHeaderRow) {
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="22" customHeight="1">` +
        `<c r="A${rowIndex}" s="4" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          headers[0]
        )}</t></is></c>` +
        `<c r="B${rowIndex}" s="5" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          headers[1]
        )}</t></is></c>` +
        `<c r="C${rowIndex}" s="4" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          headers[2]
        )}</t></is></c>` +
        `</row>`
    );
    rowIndex += 1;
  }

  for (const row of rows) {
    const safeAmount = Number.isFinite(row.amount) ? Math.round(row.amount) : 0;
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="20" customHeight="1">` +
        `<c r="A${rowIndex}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          row.code
        )}</t></is></c>` +
        `<c r="B${rowIndex}" s="2" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          row.title
        )}</t></is></c>` +
        `<c r="C${rowIndex}" s="3" t="n"><v>${safeAmount}</v></c>` +
        `</row>`
    );
    rowIndex += 1;
  }

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews>` +
    `<workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000"/>` +
    `</bookViews>` +
    `<sheets>` +
    `<sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  // Styles:
  // 0: default Calibri 11
  // 1: Col A (Code) - Calibri 11, left-aligned
  // 2: Col B (Description/Title) - Calibri 11, right-aligned, RTL readingOrder="2"
  // 3: Col C (Numeric Amount) - Calibri 11, numFmtId="164" (#,##0), right-aligned
  // 4: Header (Code/Amount) - Calibri 11 Bold, gray fill, center-aligned
  // 5: Header (Title) - Calibri 11 Bold, gray fill, right-aligned RTL
  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1">` +
    `<numFmt numFmtId="164" formatCode="#,##0"/>` +
    `</numFmts>` +
    `<fonts count="2">` +
    `<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="1">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `</borders>` +
    `<cellStyleXfs count="1">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    `</cellStyleXfs>` +
    `<cellXfs count="6">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1">` +
    `<cellStyle name="Normal" xfId="0" builtinId="0"/>` +
    `</cellStyles>` +
    `</styleSheet>`;

  const lastRowNum = Math.max(1, rowIndex - 1);
  const dimensionRef = sheetRowsXml.length > 0 ? `A1:C${lastRowNum}` : 'A1';

  const sheet1Xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="${dimensionRef}"/>` +
    `<sheetViews>` +
    `<sheetView showGridLines="1" tabSelected="1" rightToLeft="1" workbookViewId="0">` +
    `<selection activeCell="A1" sqref="A1"/>` +
    `</sheetView>` +
    `</sheetViews>` +
    `<sheetFormatPr defaultRowHeight="20"/>` +
    `<cols>` +
    `<col min="1" max="1" width="${colAWidth}" customWidth="1"/>` +
    `<col min="2" max="2" width="${colBWidth}" customWidth="1"/>` +
    `<col min="3" max="3" width="${colCWidth}" customWidth="1"/>` +
    `</cols>` +
    `<sheetData>${sheetRowsXml.join('')}</sheetData>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`;

  const encoder = new TextEncoder();
  return buildZipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(workbookRelsXml),
    },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Xml) },
  ]);
}

export function triggerXlsxDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 2500);
}

export function downloadRtlThreeColumnXlsx(
  rows: ReadonlyArray<ThreeColumnExcelRow>,
  filename: string,
  options?: RtlXlsxOptions
): void {
  const bytes = buildRtlThreeColumnXlsx(rows, options);
  triggerXlsxDownload(bytes, filename);
}

export function colIndexToExcelLetter(colIndex: number): string {
  let n = colIndex + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
}

export interface ParametricXlsxOptions {
  sheetDirection?: ParametricSheetDirection; // default 'ltr' (چپ‌چین)
  cellAlignment?: ParametricAlignment; // default 'left' (چپ‌چین)
  includeHeaderRow?: boolean; // default true
  sheetName?: string; // default 'ParametricReport'
  fitToOnePage?: boolean; // default false; fits all columns & rows onto 1 printed page
  orientation?: 'portrait' | 'landscape'; // default 'landscape' when fitToOnePage is true
}

/**
 * Builds an arbitrary-column OOXML (.xlsx) spreadsheet from parametric report data.
 * Defaults to LTR sheet layout (rightToLeft="0") and left-aligned cells (horizontal="left").
 */
export function buildParametricXlsx(
  tableData: ParametricTableData,
  options: ParametricXlsxOptions = {}
): Uint8Array {
  const sheetDirection: ParametricSheetDirection = options.sheetDirection ?? 'rtl';
  const cellAlignment: ParametricAlignment = options.cellAlignment ?? 'right';
  const includeHeaderRow = options.includeHeaderRow ?? true;
  const fitToOnePage = Boolean(options.fitToOnePage);
  const orientation =
    options.orientation ?? (fitToOnePage ? 'landscape' : 'portrait');
  const rawSheetName = (options.sheetName ?? 'Report').trim() || 'Report';
  const sheetName =
    rawSheetName.replace(/[:\\/?*[\]]/g, '').slice(0, 31) || 'Report';

  const cols = tableData.columns;
  const readingOrderAttr =
    sheetDirection === 'rtl' ? ' readingOrder="2"' : ' readingOrder="1"';
  const rtlAttr = sheetDirection === 'rtl' ? '1' : '0';
  const maxColWidth = fitToOnePage ? 36 : 48;

  // Auto-fit column widths across header, rows, and totals row
  const colWidths = cols.map((col, colIdx) => {
    let maxLen = Math.max(10, includeHeaderRow ? col.header.length + 4 : 0);
    for (const row of tableData.rows) {
      const val = row.cells[colIdx];
      const text =
        typeof val === 'number'
          ? col.format === 'money'
            ? Math.round(val).toLocaleString('en-US')
            : String(val)
          : String(val ?? '');
      maxLen = Math.max(maxLen, text.length + 4);
    }
    if (tableData.totalsRow) {
      const totVal = tableData.totalsRow[colIdx];
      const totText =
        typeof totVal === 'number'
          ? col.format === 'money'
            ? Math.round(totVal).toLocaleString('en-US')
            : String(totVal)
          : String(totVal ?? '');
      maxLen = Math.max(maxLen, totText.length + 4);
    }
    return Math.min(maxColWidth, maxLen);
  });

  const colsXml =
    cols.length > 0
      ? `<cols>${colWidths
          .map(
            (w, idx) =>
              `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
          )
          .join('')}</cols>`
      : '';

  // Style indices:
  // 0: Normal
  // 1: Text/Code cell (alignment, Calibri 11, thin border)
  // 2: Money numeric cell (alignment, Calibri 11, #,##0, thin border)
  // 3: Plain numeric cell (alignment, Calibri 11, General, thin border)
  // 4: Header cell (alignment, Calibri 11 Bold, #E2E8F0 fill, thin border)
  // 5: Totals text cell (alignment, Calibri 11 Bold, #ECFDF5 fill, thin border)
  // 6: Totals money cell (alignment, Calibri 11 Bold, #ECFDF5 fill, #,##0, thin border)
  // 7: Totals plain numeric cell (alignment, Calibri 11 Bold, #ECFDF5 fill, thin border)
  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1">` +
    `<numFmt numFmtId="164" formatCode="#,##0"/>` +
    `</numFmts>` +
    `<fonts count="2">` +
    `<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `</fonts>` +
    `<fills count="4">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border>` +
    `<left style="thin"><color rgb="FFCBD5E1"/></left>` +
    `<right style="thin"><color rgb="FFCBD5E1"/></right>` +
    `<top style="thin"><color rgb="FFCBD5E1"/></top>` +
    `<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>` +
    `<diagonal/>` +
    `</border>` +
    `</borders>` +
    `<cellStyleXfs count="1">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    `</cellStyleXfs>` +
    `<cellXfs count="8">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"${readingOrderAttr}/></xf>` +
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"${readingOrderAttr}/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"${readingOrderAttr}/></xf>` +
    `<xf numFmtId="164" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${cellAlignment}" vertical="center"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1">` +
    `<cellStyle name="Normal" xfId="0" builtinId="0"/>` +
    `</cellStyles>` +
    `</styleSheet>`;

  const sheetRowsXml: string[] = [];
  let rowIndex = 1;

  if (includeHeaderRow && cols.length > 0) {
    const headerCells = cols
      .map((col, colIdx) => {
        const ref = `${colIndexToExcelLetter(colIdx)}${rowIndex}`;
        return `<c r="${ref}" s="4" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          col.header
        )}</t></is></c>`;
      })
      .join('');
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="24" customHeight="1">${headerCells}</row>`
    );
    rowIndex += 1;
  }

  for (const row of tableData.rows) {
    const rowCells = cols
      .map((col, colIdx) => {
        const ref = `${colIndexToExcelLetter(colIdx)}${rowIndex}`;
        const val = row.cells[colIdx] ?? '';
        if (
          typeof val === 'number' &&
          Number.isFinite(val) &&
          (col.format === 'money' || col.format === 'number')
        ) {
          const styleId = col.format === 'money' ? '2' : '3';
          const numVal = col.format === 'money' ? Math.round(val) : val;
          return `<c r="${ref}" s="${styleId}" t="n"><v>${numVal}</v></c>`;
        }
        return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          String(val)
        )}</t></is></c>`;
      })
      .join('');
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="20" customHeight="1">${rowCells}</row>`
    );
    rowIndex += 1;
  }

  if (tableData.totalsRow && cols.length > 0) {
    const totalCells = cols
      .map((col, colIdx) => {
        const ref = `${colIndexToExcelLetter(colIdx)}${rowIndex}`;
        const val = tableData.totalsRow![colIdx] ?? '';
        if (
          typeof val === 'number' &&
          Number.isFinite(val) &&
          (col.format === 'money' || col.format === 'number')
        ) {
          const styleId = col.format === 'money' ? '6' : '7';
          const numVal = col.format === 'money' ? Math.round(val) : val;
          return `<c r="${ref}" s="${styleId}" t="n"><v>${numVal}</v></c>`;
        }
        return `<c r="${ref}" s="5" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          String(val)
        )}</t></is></c>`;
      })
      .join('');
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="22" customHeight="1">${totalCells}</row>`
    );
  }

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const lastRowNum = Math.max(
    1,
    tableData.totalsRow && cols.length > 0 ? rowIndex : rowIndex - 1
  );
  const dimensionRef =
    sheetRowsXml.length > 0 && cols.length > 0
      ? `A1:${colIndexToExcelLetter(cols.length - 1)}${lastRowNum}`
      : 'A1';

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews>` +
    `<workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000"/>` +
    `</bookViews>` +
    `<sheets>` +
    `<sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const sheetPrXml = fitToOnePage
    ? `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
    : '';
  const pageMarginsXml = fitToOnePage
    ? `<pageMargins left="0.25" right="0.25" top="0.35" bottom="0.35" header="0.15" footer="0.15"/>`
    : `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>`;
  const pageSetupXml = fitToOnePage
    ? `<pageSetup paperSize="9" orientation="${orientation}" fitToWidth="1" fitToHeight="1"/>`
    : '';

  const sheet1Xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    sheetPrXml +
    `<dimension ref="${dimensionRef}"/>` +
    `<sheetViews>` +
    `<sheetView showGridLines="1" tabSelected="1" rightToLeft="${rtlAttr}" workbookViewId="0">` +
    `<selection activeCell="A1" sqref="A1"/>` +
    `</sheetView>` +
    `</sheetViews>` +
    `<sheetFormatPr defaultRowHeight="20"/>` +
    colsXml +
    `<sheetData>${sheetRowsXml.join('')}</sheetData>` +
    pageMarginsXml +
    pageSetupXml +
    `</worksheet>`;

  const encoder = new TextEncoder();
  return buildZipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(workbookRelsXml),
    },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Xml) },
  ]);
}

export function downloadParametricXlsx(
  tableData: ParametricTableData,
  filename: string,
  options?: ParametricXlsxOptions
): void {
  const bytes = buildParametricXlsx(tableData, options);
  triggerXlsxDownload(bytes, filename);
}

/**
 * Exports the exact 8-tier Manual Salary Table in RTL (rightToLeft="1") .xlsx format,
 * matching the on-screen columns so the exported file can be edited in Excel and re-imported.
 */
export function buildSalaryTiersTableXlsx(
  employees: ReadonlyArray<Employee>,
  draftOverrides?: Record<string, ReadonlyArray<number>>,
  customTierLabels: ReadonlyArray<string> = [],
  customDraftOverrides?: Record<string, Record<string, number>>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'firstName', header: 'نام', format: 'text', summable: false },
    { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
    { key: 'department', header: 'دپارتمان', format: 'text', summable: false },
    { key: 'workLocation', header: 'محل خدمت', format: 'text', summable: false },
    { key: 'employmentType', header: 'نوع قرارداد', format: 'text', summable: false },
    { key: 'salaryMode', header: 'روش محاسبه حقوق', format: 'text', summable: false },
    ...SALARY_TIER_LABELS.map((label, idx) => ({
      key: `tier_${idx}`,
      header: label,
      format: 'money' as const,
      summable: true,
    })),
    ...customTierLabels.map((label, idx) => ({
      key: `custom_tier_${idx}`,
      header: label,
      format: 'money' as const,
      summable: true,
    })),
    { key: 'total', header: 'جمع کل حقوق', format: 'money', summable: true },
  ];

  const activeEmployees = employees.filter((e) => e.isActive);
  const rows = activeEmployees.map((emp) => {
    const { firstName, lastName } = resolveEmployeeNameParts(emp);
    const departmentLabel = emp.department?.trim() || '—';
    const workLocationLabel =
      emp.workLocation?.trim() || emp.department?.trim() || '—';
    const customMap = normalizeCustomTierAmounts(
      customDraftOverrides?.[emp.id] ?? emp.customTierAmounts
    );
    const tiers =
      draftOverrides?.[emp.id] ??
      normalizeManualSalaries(
        emp.manualSalaries,
        emp.baseMonthlySalary,
        customMap
      );
    const tierVals = SALARY_TIER_LABELS.map((_, idx) =>
      Math.max(0, Math.round(Number(tiers[idx]) || 0))
    );
    const customVals = customTierLabels.map((lbl) =>
      Math.max(0, Math.round(Number(customMap[lbl]) || 0))
    );
    const total =
      tierVals.reduce((s, n) => s + n, 0) +
      customVals.reduce((s, n) => s + n, 0);
    const modeLabel =
      emp.salaryCalculationMode === 'manual'
        ? 'دستی (توافقی)'
        : emp.salaryCalculationMode === 'fixed'
          ? 'حقوق ثابت'
          : 'تقسیم پایه / روزانه';
    const contractLabel =
      emp.employmentType === 'custom' && emp.customContractTitle?.trim()
        ? emp.customContractTitle.trim()
        : emp.employmentType === 'article-28'
          ? 'ماده ۲۸'
          : emp.employmentType === 'article-38'
            ? 'ماده ۳۸'
            : emp.employmentType === 'sherkati-soroush'
              ? 'شرکتی سروش'
              : emp.employmentType === 'retired'
                ? 'بازنشسته'
                : 'رسمی (شاغل)';

    return {
      employeeId: emp.id,
      cells: [
        toEnglishDigits(emp.personnelCode.trim()),
        firstName,
        lastName,
        departmentLabel,
        workLocationLabel,
        contractLabel,
        modeLabel,
        ...tierVals,
        ...customVals,
        total,
      ],
    };
  });

  const totalsRow: Array<string | number> = columns.map((col, idx) => {
    if (idx === 0) return `جمع کل (${rows.length} نفر)`;
    if (!col.summable) return '';
    return rows.reduce(
      (sum, r) => sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
      0
    );
  });

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow: rows.length > 0 ? totalsRow : null,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualSalaries8Tiers',
      fitToOnePage: true,
      orientation: 'landscape',
    }
  );
}

export function downloadSalaryTiersTableXlsx(
  employees: ReadonlyArray<Employee>,
  filename: string,
  draftOverrides?: Record<string, ReadonlyArray<number>>,
  customTierLabels: ReadonlyArray<string> = [],
  customDraftOverrides?: Record<string, Record<string, number>>
): void {
  const bytes = buildSalaryTiersTableXlsx(
    employees,
    draftOverrides,
    customTierLabels,
    customDraftOverrides
  );
  triggerXlsxDownload(bytes, filename);
}

export interface ManualSalary2ExcelEntry {
  amount: number;
  mode: 'additional' | 'override';
  unitType?: string;
  description: string;
}

/**
 * Exports the Manual Salary 2 employee table in RTL .xlsx format so users can
 * edit employees' manual salaries in Excel and re-import them back cleanly.
 */
export function buildManualSalary2TableXlsx(
  employees: ReadonlyArray<Employee>,
  draftEntries: Record<string, ManualSalary2ExcelEntry>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
    { key: 'contract', header: 'قرارداد', format: 'text', summable: false },
    { key: 'unitType', header: 'نوع استخدام', format: 'text', summable: false },
    { key: 'baseMonthlySalary', header: 'حقوق پایه', format: 'money', summable: true },
    { key: 'mode', header: 'نحوه محاسبه', format: 'text', summable: false },
    { key: 'manualSalary', header: 'مبلغ حقوق دستی', format: 'money', summable: true },
    { key: 'description', header: 'شرح / بابت', format: 'text', summable: false },
  ];

  const activeEmployees = employees.filter((e) => e.isActive);
  const rows = activeEmployees.map((emp) => {
    const entry = draftEntries[emp.id];
    const manualAmount = Math.max(0, Math.round(Number(entry?.amount) || 0));
    const modeLabel =
      (entry?.mode ?? 'override') === 'override'
        ? 'جایگزین فیش ماه'
        : 'پرداخت مجزا';
    return {
      employeeId: emp.id,
      cells: [
        toEnglishDigits(emp.personnelCode.trim()),
        emp.fullName,
        getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle),
        resolveManualSalaryUnitType(emp, entry?.unitType),
        Math.max(0, Math.round(emp.baseMonthlySalary)),
        modeLabel,
        manualAmount,
        entry?.description?.trim() ?? '',
      ],
    };
  });

  const totalsRow: Array<string | number> = columns.map((col, idx) => {
    if (idx === 0) return `جمع کل (${rows.length} نفر)`;
    if (!col.summable) return '';
    return rows.reduce(
      (sum, r) => sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
      0
    );
  });

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow: rows.length > 0 ? totalsRow : null,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualSalary2',
    }
  );
}

export function downloadManualSalary2TableXlsx(
  employees: ReadonlyArray<Employee>,
  draftEntries: Record<string, ManualSalary2ExcelEntry>,
  filename: string
): void {
  const bytes = buildManualSalary2TableXlsx(employees, draftEntries);
  triggerXlsxDownload(bytes, filename);
}

export interface ManualSalaryListExportRow {
  fullName: string;
  amount: number;
  contractLabel: string;
  unitType: string;
}

/**
 * Exports the streamlined 5-column Manual Salary list (ردیف | نام و نام خانوادگی | مبلغ | قرارداد | نوع استخدام)
 * in RTL .xlsx with totals row.
 */
export function buildManualSalaryListTableXlsx(
  rows: ReadonlyArray<ManualSalaryListExportRow>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
    { key: 'amount', header: 'مبلغ', format: 'money', summable: true },
    { key: 'contract', header: 'قرارداد', format: 'text', summable: false },
    { key: 'unitType', header: 'نوع استخدام', format: 'text', summable: false },
  ];

  const mappedRows = rows.map((r, idx) => ({
    employeeId: `row-${idx}`,
    cells: [
      idx + 1,
      r.fullName,
      Math.max(0, Math.round(r.amount)),
      r.contractLabel,
      r.unitType,
    ],
  }));

  const totalAmount = rows.reduce(
    (sum, r) => sum + Math.max(0, Math.round(r.amount)),
    0
  );

  return buildParametricXlsx(
    {
      columns,
      rows: mappedRows,
      totalsRow:
        mappedRows.length > 0
          ? ['جمع کل', `${toPersianDigits(mappedRows.length)} ردیف`, totalAmount, '', '']
          : null,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualSalaryList',
    }
  );
}

export function downloadManualSalaryListTableXlsx(
  rows: ReadonlyArray<ManualSalaryListExportRow>,
  filename: string
): void {
  const bytes = buildManualSalaryListTableXlsx(rows);
  triggerXlsxDownload(bytes, filename);
}

export interface ShiftPayExportRow {
  fullName: string;
  nationalId: string;
  personnelCode: string;
  amount: number;
}

export function buildShiftAllowanceTitle(periodKey: string): string {
  const { monthName, persianYear } = getJalaliMonthAndYear(periodKey);
  return `لیست اضافه شیفت دریافتی کارکنان رسمی آذربایجانی — ${monthName} ماه سال ${persianYear}`;
}

/**
 * Generates an RTL OOXML (.xlsx) workbook for Official & Retired employees' shift allowance:
 * - Row 1 (merged A1:E1): Dynamic title with extracted Jalali month & year
 * - Row 2: ردیف | نام و نام خانوادگی | کد ملی | کد پرسنلی | مبلغ حق الزحمه
 * - Rows 3..N: Employee shift pay records
 * - Final Row: جمع کل with formatted numeric total
 */
export function buildOfficialShiftAllowanceXlsx(
  rows: ReadonlyArray<ShiftPayExportRow>,
  periodKey: string
): Uint8Array {
  const titleText = buildShiftAllowanceTitle(periodKey);
  const headers = [
    'ردیف',
    'نام و نام خانوادگی',
    'کد ملی',
    'کد پرسنلی',
    'مبلغ حق الزحمه',
  ] as const;

  const safeRows = rows.map((r) => ({
    fullName: String(r.fullName ?? '').trim(),
    nationalId: toEnglishDigits(String(r.nationalId ?? '').trim()),
    personnelCode: toEnglishDigits(String(r.personnelCode ?? '').trim()),
    amount:
      typeof r.amount === 'number' && Number.isFinite(r.amount)
        ? Math.max(0, Math.round(r.amount))
        : 0,
  }));

  const safeTotalAmount = safeRows.reduce((sum, r) => sum + r.amount, 0);

  const colAWidth = 10;
  const colBWidth = Math.min(
    42,
    Math.max(24, ...safeRows.map((r) => r.fullName.length + 6))
  );
  const colCWidth = 18;
  const colDWidth = 16;
  const colEWidth = Math.min(
    32,
    Math.max(20, safeTotalAmount.toLocaleString('en-US').length + 6)
  );

  // Styles matching buildParametricXlsx + banner row style:
  // 0: Normal
  // 1: Center text/code with border (ردیف / کد ملی / کد پرسنلی)
  // 2: Right-aligned RTL text with border (نام و نام خانوادگی)
  // 3: Money numeric cell (#,##0), right-aligned with border
  // 4: Table header cell (Bold, #E2E8F0 fill, center, border)
  // 5: Totals label cell (Bold, #ECFDF5 fill, center, border)
  // 6: Totals money cell (Bold, #ECFDF5 fill, #,##0, border)
  // 7: Merged top banner title cell (Bold 12pt, #0F766E fill, white text, center, RTL, border)
  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1">` +
    `<numFmt numFmtId="164" formatCode="#,##0"/>` +
    `</numFmts>` +
    `<fonts count="3">` +
    `<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>` +
    `</fonts>` +
    `<fills count="5">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border>` +
    `<left style="thin"><color rgb="FFCBD5E1"/></left>` +
    `<right style="thin"><color rgb="FFCBD5E1"/></right>` +
    `<top style="thin"><color rgb="FFCBD5E1"/></top>` +
    `<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>` +
    `<diagonal/>` +
    `</border>` +
    `</borders>` +
    `<cellStyleXfs count="1">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    `</cellStyleXfs>` +
    `<cellXfs count="8">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="164" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1">` +
    `<cellStyle name="Normal" xfId="0" builtinId="0"/>` +
    `</cellStyles>` +
    `</styleSheet>`;

  const sheetRowsXml: string[] = [];

  // Row 1: Merged Title Banner (A1:E1)
  sheetRowsXml.push(
    `<row r="1" ht="28" customHeight="1">` +
      `<c r="A1" s="7" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
        titleText
      )}</t></is></c>` +
      `<c r="B1" s="7"/>` +
      `<c r="C1" s="7"/>` +
      `<c r="D1" s="7"/>` +
      `<c r="E1" s="7"/>` +
      `</row>`
  );

  // Row 2: Column Headers
  sheetRowsXml.push(
    `<row r="2" ht="24" customHeight="1">` +
      headers
        .map(
          (h, idx) =>
            `<c r="${colIndexToExcelLetter(idx)}2" s="4" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
              h
            )}</t></is></c>`
        )
        .join('') +
      `</row>`
  );

  // Data Rows (Row 3 .. Row 2 + safeRows.length)
  let rowIndex = 3;
  safeRows.forEach((row, idx) => {
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="20" customHeight="1">` +
        `<c r="A${rowIndex}" s="1" t="n"><v>${idx + 1}</v></c>` +
        `<c r="B${rowIndex}" s="2" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          row.fullName
        )}</t></is></c>` +
        `<c r="C${rowIndex}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          row.nationalId
        )}</t></is></c>` +
        `<c r="D${rowIndex}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
          row.personnelCode
        )}</t></is></c>` +
        `<c r="E${rowIndex}" s="3" t="n"><v>${row.amount}</v></c>` +
        `</row>`
    );
    rowIndex += 1;
  });

  // Final Totals Row (cached plain numeric value matching buildParametricXlsx)
  sheetRowsXml.push(
    `<row r="${rowIndex}" ht="24" customHeight="1">` +
      `<c r="A${rowIndex}" s="5" t="inlineStr"><is><t xml:space="preserve">جمع کل</t></is></c>` +
      `<c r="B${rowIndex}" s="5" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
        `${toPersianDigits(safeRows.length)} نفر`
      )}</t></is></c>` +
      `<c r="C${rowIndex}" s="5" t="inlineStr"><is><t xml:space="preserve"></t></is></c>` +
      `<c r="D${rowIndex}" s="5" t="inlineStr"><is><t xml:space="preserve"></t></is></c>` +
      `<c r="E${rowIndex}" s="6" t="n"><v>${safeTotalAmount}</v></c>` +
      `</row>`
  );

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews>` +
    `<workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000"/>` +
    `</bookViews>` +
    `<sheets>` +
    `<sheet name="OfficialShiftAllowance" sheetId="1" r:id="rId1"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const sheet1Xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:E${rowIndex}"/>` +
    `<sheetViews>` +
    `<sheetView showGridLines="1" tabSelected="1" rightToLeft="1" workbookViewId="0">` +
    `<selection activeCell="A2" sqref="A2"/>` +
    `</sheetView>` +
    `</sheetViews>` +
    `<sheetFormatPr defaultRowHeight="20"/>` +
    `<cols>` +
    `<col min="1" max="1" width="${colAWidth}" customWidth="1"/>` +
    `<col min="2" max="2" width="${colBWidth}" customWidth="1"/>` +
    `<col min="3" max="3" width="${colCWidth}" customWidth="1"/>` +
    `<col min="4" max="4" width="${colDWidth}" customWidth="1"/>` +
    `<col min="5" max="5" width="${colEWidth}" customWidth="1"/>` +
    `</cols>` +
    `<sheetData>${sheetRowsXml.join('')}</sheetData>` +
    `<mergeCells count="1"><mergeCell ref="A1:E1"/></mergeCells>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`;

  const encoder = new TextEncoder();
  return buildZipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(workbookRelsXml),
    },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Xml) },
  ]);
}

export function downloadOfficialShiftAllowanceXlsx(
  rows: ReadonlyArray<ShiftPayExportRow>,
  periodKey: string,
  filename: string
): void {
  const bytes = buildOfficialShiftAllowanceXlsx(rows, periodKey);
  triggerXlsxDownload(bytes, filename);
}

export interface ManualSalaryDetailedExportRow {
  firstName: string;
  lastName: string;
  contractClause: string;
  nationalIdOrPassport: string;
  jobTitle: string;
  hazardPay: number;
  nonCalloutPay: number;
  totalPaid: number;
  hireDate: string;
  terminationDate: string;
  description: string;
  secondSalaryBonus: number;
  deduction1: number;
  commuteAllowance: number;
}

/**
 * Generates the comprehensive 14-column RTL OOXML (.xlsx) workbook for Manual Salary exports:
 * 1. نام | 2. نام خانوادگی | 3. ماده قرارداد | 4. کد ملی / شماره پاسپورت |
 * 5. سمت / شغل | 6. زیان آور | 7. غیر آفیش | 8. مجموع پرداختی |
 * 9. تاریخ آغاز کار | 10. تاریخ ترک کار | 11. توضیحات |
 * 12. حقوق دوم / پاداش غیر مستمر | 13. کسورات ۱ | 14. حق ایاب و ذهاب
 */
export function buildManualSalaryDetailedXlsx(
  rows: ReadonlyArray<ManualSalaryDetailedExportRow>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'firstName', header: 'نام', format: 'text', summable: false },
    { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
    { key: 'contractClause', header: 'ماده قرارداد', format: 'text', summable: false },
    {
      key: 'nationalIdOrPassport',
      header: 'کد ملی / شماره پاسپورت',
      format: 'code',
      summable: false,
    },
    { key: 'jobTitle', header: 'سمت / شغل', format: 'text', summable: false },
    { key: 'hazardPay', header: 'زیان آور', format: 'money', summable: true },
    { key: 'nonCalloutPay', header: 'غیر آفیش', format: 'money', summable: true },
    { key: 'totalPaid', header: 'مجموع پرداختی', format: 'money', summable: true },
    { key: 'hireDate', header: 'تاریخ آغاز کار', format: 'code', summable: false },
    { key: 'terminationDate', header: 'تاریخ ترک کار', format: 'code', summable: false },
    { key: 'description', header: 'توضیحات', format: 'text', summable: false },
    {
      key: 'secondSalaryBonus',
      header: 'حقوق دوم / پاداش غیر مستمر',
      format: 'money',
      summable: true,
    },
    { key: 'deduction1', header: 'کسورات ۱', format: 'money', summable: true },
    {
      key: 'commuteAllowance',
      header: 'حق ایاب و ذهاب',
      format: 'money',
      summable: true,
    },
  ];

  const mappedRows = rows.map((r, idx) => ({
    employeeId: `det-${idx}`,
    cells: [
      r.firstName,
      r.lastName,
      r.contractClause,
      toEnglishDigits(r.nationalIdOrPassport.trim()),
      r.jobTitle,
      Math.max(0, Math.round(r.hazardPay)),
      Math.max(0, Math.round(r.nonCalloutPay)),
      Math.max(0, Math.round(r.totalPaid)),
      toEnglishDigits(r.hireDate.trim()),
      toEnglishDigits(r.terminationDate.trim()),
      r.description,
      Math.max(0, Math.round(r.secondSalaryBonus)),
      Math.max(0, Math.round(r.deduction1)),
      Math.max(0, Math.round(r.commuteAllowance)),
    ],
  }));

  const totalsRow: Array<string | number> = columns.map((col, idx) => {
    if (idx === 0) return 'جمع کل';
    if (idx === 1) return `${toPersianDigits(mappedRows.length)} نفر`;
    if (!col.summable) return '';
    return mappedRows.reduce(
      (sum, row) =>
        sum + (typeof row.cells[idx] === 'number' ? (row.cells[idx] as number) : 0),
      0
    );
  });

  return buildParametricXlsx(
    {
      columns,
      rows: mappedRows,
      totalsRow: mappedRows.length > 0 ? totalsRow : null,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualSalaryDetailed',
    }
  );
}

export function downloadManualSalaryDetailedXlsx(
  rows: ReadonlyArray<ManualSalaryDetailedExportRow>,
  filename: string
): void {
  const bytes = buildManualSalaryDetailedXlsx(rows);
  triggerXlsxDownload(bytes, filename);
}

export interface ManualSalaryImportModelRow {
  lastNameOrFullName: string;
  amount: number;
  unitType: string;
}

/**
 * Returns the employee's last name if unique across employees, otherwise their full name,
 * so 4-column Excel exports can be cleanly round-tripped back via «ورود اکسل».
 */
export function resolveExportNameForImportModel(
  empFullName: string,
  employees: ReadonlyArray<Pick<Employee, 'fullName'>>
): string {
  const { lastName } = splitPersianFullName(empFullName);
  const normLast = toEnglishDigits(lastName)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!normLast) return empFullName.trim();

  let count = 0;
  for (const emp of employees) {
    const curLast = toEnglishDigits(splitPersianFullName(emp.fullName).lastName)
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (curLast === normLast) count += 1;
  }
  return count === 1 ? lastName : empFullName.trim();
}

/**
 * Generates an RTL OOXML (.xlsx) file matching the exact 4-column Manual Salary import model:
 * ردیف | نام خانوادگی | مبلغ | محل خدمت
 */
export function buildManualSalaryImportModelXlsx(
  rows: ReadonlyArray<ManualSalaryImportModelRow>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
    { key: 'amount', header: 'مبلغ', format: 'money', summable: false },
    { key: 'unitType', header: 'محل خدمت', format: 'text', summable: false },
  ];

  const mappedRows = rows.map((r, idx) => ({
    employeeId: `imp-${idx}`,
    cells: [
      idx + 1,
      r.lastNameOrFullName,
      Math.max(0, Math.round(r.amount)),
      r.unitType,
    ],
  }));

  return buildParametricXlsx(
    {
      columns,
      rows: mappedRows,
      totalsRow: null,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualImportModel',
    }
  );
}

export function downloadManualSalaryImportModelXlsx(
  rows: ReadonlyArray<ManualSalaryImportModelRow>,
  filename: string
): void {
  const bytes = buildManualSalaryImportModelXlsx(rows);
  triggerXlsxDownload(bytes, filename);
}

export interface ManualSalaryDefaultImportRow {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  amount: number;
  unitType: string;
}

/**
 * Generates the default 4-column Manual Salary import/export workbook:
 * ردیف | حوزه | نام و نام خانوادگی | جمع کل
 */
export function buildManualSalaryDefaultImportXlsx(
  rows: ReadonlyArray<ManualSalaryDefaultImportRow>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'unitType', header: 'حوزه', format: 'text', summable: false },
    {
      key: 'fullName',
      header: 'نام و نام خانوادگی',
      format: 'text',
      summable: false,
    },
    { key: 'amount', header: 'جمع کل', format: 'money', summable: true },
  ];

  const mappedRows = rows.map((r, idx) => {
    const combinedName =
      r.fullName?.trim() || `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim();
    return {
      employeeId: `def-${idx}`,
      cells: [
        idx + 1,
        r.unitType,
        combinedName,
        Math.max(0, Math.round(r.amount)),
      ],
    };
  });

  const totalAmount = rows.reduce(
    (sum, r) => sum + Math.max(0, Math.round(r.amount)),
    0
  );
  const totalsRow: Array<string | number> | null =
    rows.length > 0 ? [`جمع کل (${rows.length} نفر)`, '', '', totalAmount] : null;

  return buildParametricXlsx(
    {
      columns,
      rows: mappedRows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualSalaryDefault',
    }
  );
}

export function downloadManualSalaryDefaultImportXlsx(
  rows: ReadonlyArray<ManualSalaryDefaultImportRow>,
  filename: string
): void {
  const bytes = buildManualSalaryDefaultImportXlsx(rows);
  triggerXlsxDownload(bytes, filename);
}

/**
 * Generates the 4-column Manual Salary import/export workbook:
 * ردیف | نام و نام خانوادگی | مبلغ | محل خدمت
 */
export function buildManualSalaryNameAmountUnitXlsx(
  rows: ReadonlyArray<ManualSalaryDefaultImportRow>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    {
      key: 'fullName',
      header: 'نام و نام خانوادگی',
      format: 'text',
      summable: false,
    },
    { key: 'amount', header: 'مبلغ', format: 'money', summable: true },
    { key: 'unitType', header: 'محل خدمت', format: 'text', summable: false },
  ];

  const mappedRows = rows.map((r, idx) => {
    const combinedName =
      r.fullName?.trim() || `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim();
    return {
      employeeId: `ms4-${idx}`,
      cells: [
        idx + 1,
        combinedName,
        Math.max(0, Math.round(r.amount)),
        r.unitType,
      ],
    };
  });

  const totalAmount = rows.reduce(
    (sum, r) => sum + Math.max(0, Math.round(r.amount)),
    0
  );
  const totalsRow: Array<string | number> | null =
    rows.length > 0 ? [`جمع کل (${rows.length} نفر)`, '', totalAmount, ''] : null;

  return buildParametricXlsx(
    {
      columns,
      rows: mappedRows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'ManualSalarySheet',
    }
  );
}

export function downloadManualSalaryNameAmountUnitXlsx(
  rows: ReadonlyArray<ManualSalaryDefaultImportRow>,
  filename: string
): void {
  const bytes = buildManualSalaryNameAmountUnitXlsx(rows);
  triggerXlsxDownload(bytes, filename);
}

export type ManualSalaryCustomFieldKey =
  | 'personnelCode'
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'nationalId'
  | 'contractLabel'
  | 'department'
  | 'unitType'
  | 'jobTitle'
  | 'bankName'
  | 'bankAccount'
  | 'baseMonthlySalary'
  | 'amount'
  | 'modeLabel'
  | 'hazardPay'
  | 'nonCalloutPay'
  | 'secondSalaryBonus'
  | 'deduction1'
  | 'commuteAllowance'
  | 'hireDate'
  | 'terminationDate'
  | 'description';

export interface ManualSalaryCustomFieldDefinition {
  key: ManualSalaryCustomFieldKey;
  header: string;
  format: 'text' | 'code' | 'money' | 'number';
  summable: boolean;
}

export const MANUAL_SALARY_CUSTOM_EXPORT_FIELDS: ReadonlyArray<ManualSalaryCustomFieldDefinition> = [
  { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
  { key: 'firstName', header: 'نام', format: 'text', summable: false },
  { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
  { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
  { key: 'nationalId', header: 'کد ملی', format: 'code', summable: false },
  { key: 'contractLabel', header: 'نوع قرارداد', format: 'text', summable: false },
  { key: 'department', header: 'دپارتمان', format: 'text', summable: false },
  { key: 'unitType', header: 'محل خدمت', format: 'text', summable: false },
  { key: 'jobTitle', header: 'سمت / شغل', format: 'text', summable: false },
  { key: 'bankName', header: 'نام بانک', format: 'text', summable: false },
  { key: 'bankAccount', header: 'شماره حساب / شبا', format: 'code', summable: false },
  { key: 'baseMonthlySalary', header: 'حقوق پایه', format: 'money', summable: true },
  { key: 'amount', header: 'مبلغ', format: 'money', summable: true },
  { key: 'modeLabel', header: 'نحوه محاسبه', format: 'text', summable: false },
  { key: 'hazardPay', header: 'زیان آور', format: 'money', summable: true },
  { key: 'nonCalloutPay', header: 'غیر آفیش', format: 'money', summable: true },
  { key: 'secondSalaryBonus', header: 'حقوق دوم / پاداش', format: 'money', summable: true },
  { key: 'deduction1', header: 'کسورات ۱', format: 'money', summable: true },
  { key: 'commuteAllowance', header: 'حق ایاب و ذهاب', format: 'money', summable: true },
  { key: 'hireDate', header: 'تاریخ آغاز کار', format: 'code', summable: false },
  { key: 'terminationDate', header: 'تاریخ ترک کار', format: 'code', summable: false },
  { key: 'description', header: 'توضیحات', format: 'text', summable: false },
];

export const MANUAL_SALARY_CUSTOM_FIELD_MAP: Record<
  ManualSalaryCustomFieldKey,
  ManualSalaryCustomFieldDefinition
> = Object.fromEntries(
  MANUAL_SALARY_CUSTOM_EXPORT_FIELDS.map((def) => [def.key, def])
) as Record<ManualSalaryCustomFieldKey, ManualSalaryCustomFieldDefinition>;

export const MANUAL_SALARY_DEFAULT_CUSTOM_KEYS: ReadonlyArray<ManualSalaryCustomFieldKey> = [
  'firstName',
  'lastName',
  'amount',
  'unitType',
];

export interface ManualSalaryCustomExportRow {
  employeeId: string;
  personnelCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  nationalId: string;
  contractLabel: string;
  department: string;
  unitType: string;
  jobTitle: string;
  bankName: string;
  bankAccount: string;
  baseMonthlySalary: number;
  amount: number;
  modeLabel: string;
  hazardPay: number;
  nonCalloutPay: number;
  secondSalaryBonus: number;
  deduction1: number;
  commuteAllowance: number;
  hireDate: string;
  terminationDate: string;
  description: string;
}

export interface ManualSalaryCustomXlsxOptions {
  includeRowIndex?: boolean;
  includeTotalsRow?: boolean;
  sheetName?: string;
}

export function buildManualSalaryCustomXlsx(
  rows: ReadonlyArray<ManualSalaryCustomExportRow>,
  selectedKeys: ReadonlyArray<ManualSalaryCustomFieldKey>,
  options: ManualSalaryCustomXlsxOptions = {}
): Uint8Array {
  const validKeys = selectedKeys.filter((k) => Boolean(MANUAL_SALARY_CUSTOM_FIELD_MAP[k]));
  const effectiveKeys =
    validKeys.length > 0 ? validKeys : MANUAL_SALARY_DEFAULT_CUSTOM_KEYS;
  const includeRowIndex = options.includeRowIndex !== false;
  const includeTotalsRow = options.includeTotalsRow !== false;

  const columns: ParametricTableData['columns'] = [
    ...(includeRowIndex
      ? [
          {
            key: 'rowIndex',
            header: 'ردیف',
            format: 'number' as const,
            summable: false,
          },
        ]
      : []),
    ...effectiveKeys.map((key) => {
      const def = MANUAL_SALARY_CUSTOM_FIELD_MAP[key];
      return {
        key: def.key,
        header: def.header,
        format: def.format,
        summable: def.summable,
      };
    }),
  ];

  const mappedRows = rows.map((row, idx) => ({
    employeeId: row.employeeId,
    cells: [
      ...(includeRowIndex ? [idx + 1] : []),
      ...effectiveKeys.map((key) => {
        const val = row[key];
        if (typeof val === 'number') {
          return Math.max(0, Math.round(val));
        }
        if (
          key === 'personnelCode' ||
          key === 'nationalId' ||
          key === 'bankAccount' ||
          key === 'hireDate' ||
          key === 'terminationDate'
        ) {
          return toEnglishDigits(String(val ?? '').trim());
        }
        return String(val ?? '').trim();
      }),
    ],
  }));

  const totalsRow: Array<string | number> | null =
    includeTotalsRow && mappedRows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1 && includeRowIndex) {
            return `${toPersianDigits(mappedRows.length)} ردیف`;
          }
          if (!col.summable) return '';
          return mappedRows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows: mappedRows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: options.sheetName || 'CustomManualSalary',
    }
  );
}

export function downloadManualSalaryCustomXlsx(
  rows: ReadonlyArray<ManualSalaryCustomExportRow>,
  selectedKeys: ReadonlyArray<ManualSalaryCustomFieldKey>,
  filename: string,
  options: ManualSalaryCustomXlsxOptions = {}
): void {
  const bytes = buildManualSalaryCustomXlsx(rows, selectedKeys, options);
  triggerXlsxDownload(bytes, filename);
}

export type EmployeeExportFieldKey =
  | 'personnelCode'
  | 'firstName'
  | 'lastName'
  | 'gender'
  | 'birthDate'
  | 'birthPlace'
  | 'birthCertificateNumber'
  | 'mobileNumber'
  | 'bankAccount'
  | 'workLocation'
  | 'serviceProvince'
  | 'fatherName'
  | 'nationalId'
  | 'insuranceNumber'
  | 'department'
  | 'jobTitle'
  | 'homePhone'
  | 'workPhone'
  | 'postalCode'
  | 'address'
  | 'employmentType'
  | 'salaryCalculationMode'
  | 'baseMonthlySalary'
  | 'seniorityAllowance'
  | 'overtimeEligible'
  | 'overtimeCalculationBase'
  | 'customOvertimeBase'
  | 'insuranceBaseCap'
  | 'maritalStatus'
  | 'childrenCount'
  | 'bankName'
  | 'secondaryBankName'
  | 'secondaryBankAccount'
  | 'hireDate'
  | 'salaryDurationSinceHire'
  | 'dailySalaryBasis'
  | 'workDaysBasis'
  | 'isActive';

export type EmployeeExportCategory = 'input' | 'identity' | 'contact' | 'salary';

export interface EmployeeExportContext {
  periodKey?: string;
  periodDays: number;
}

export interface EmployeeExportFieldDefinition {
  key: EmployeeExportFieldKey;
  header: string;
  category: EmployeeExportCategory;
  format: 'text' | 'code' | 'money' | 'number';
  summable: boolean;
  getValue: (emp: Employee, ctx?: EmployeeExportContext) => string | number;
}

export const EMPLOYEE_EXPORT_CATEGORY_LABELS: Record<
  EmployeeExportCategory,
  string
> = {
  input: 'فیلدهای اصلی ورودی کارمندان',
  identity: 'هویتی و سازمانی',
  contact: 'تماس و سکونت',
  salary: 'قرارداد، حقوق و بانک',
};

export const EMPLOYEE_INPUT_EXPORT_FIELD_KEYS: ReadonlyArray<EmployeeExportFieldKey> = [
  'personnelCode',
  'firstName',
  'lastName',
  'gender',
  'birthDate',
  'birthPlace',
  'mobileNumber',
  'bankName',
  'bankAccount',
  'workLocation',
  'serviceProvince',
  'employmentType',
];

function getEffectiveEmployeeBaseForExport(emp: Employee): number {
  if (!emp.isActive) return 0;
  return Math.max(
    0,
    Math.round(
      Number.isFinite(emp.baseMonthlySalary)
        ? emp.baseMonthlySalary
        : sumCustomTierAmounts(emp.customTierAmounts)
    )
  );
}

export const EMPLOYEE_EXPORT_FIELD_DEFS: ReadonlyArray<EmployeeExportFieldDefinition> = [
  {
    key: 'personnelCode',
    header: 'شماره کارمندی',
    category: 'input',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits((emp.personnelCode ?? '').trim()),
  },
  {
    key: 'firstName',
    header: 'نام',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => resolveEmployeeNameParts(emp).firstName,
  },
  {
    key: 'lastName',
    header: 'نام خانوادگی',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => resolveEmployeeNameParts(emp).lastName,
  },
  {
    key: 'gender',
    header: 'جنسیت',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => (emp.gender === 'female' ? 'زن' : 'مرد'),
  },
  {
    key: 'birthDate',
    header: 'تاریخ تولد',
    category: 'input',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.birthDate?.trim() ?? ''),
  },
  {
    key: 'birthPlace',
    header: 'محل تولد',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.birthPlace?.trim() ?? '',
  },
  {
    key: 'mobileNumber',
    header: 'تلفن همراه',
    category: 'input',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.mobileNumber?.trim() ?? ''),
  },
  {
    key: 'bankName',
    header: 'نوع بانک',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.bankName || 'بانک ملی ایران',
  },
  {
    key: 'bankAccount',
    header: 'شماره حساب',
    category: 'input',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.bankAccount?.trim() ?? ''),
  },
  {
    key: 'workLocation',
    header: 'محل خدمت',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.workLocation?.trim() ?? '',
  },
  {
    key: 'serviceProvince',
    header: 'مرکز محل خدمت',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.serviceProvince?.trim() || 'آذربایجان غربی',
  },
  {
    key: 'employmentType',
    header: 'نوع قرارداد',
    category: 'input',
    format: 'text',
    summable: false,
    getValue: (emp) =>
      getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle),
  },
  {
    key: 'fatherName',
    header: 'نام پدر',
    category: 'identity',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.fatherName?.trim() ?? '',
  },
  {
    key: 'birthCertificateNumber',
    header: 'شماره شناسنامه',
    category: 'identity',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits((emp.birthCertificateNumber ?? '').trim()),
  },
  {
    key: 'nationalId',
    header: 'کد ملی',
    category: 'identity',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits((emp.nationalId ?? '').trim()),
  },
  {
    key: 'insuranceNumber',
    header: 'شماره بیمه',
    category: 'identity',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits((emp.insuranceNumber ?? '').trim()),
  },
  {
    key: 'department',
    header: 'دپارتمان / واحد',
    category: 'identity',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.department,
  },
  {
    key: 'jobTitle',
    header: 'عنوان شغلی',
    category: 'identity',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.jobTitle,
  },
  {
    key: 'maritalStatus',
    header: 'وضعیت تاهل',
    category: 'identity',
    format: 'text',
    summable: false,
    getValue: (emp) => (emp.maritalStatus === 'married' ? 'متاهل' : 'مجرد'),
  },
  {
    key: 'childrenCount',
    header: 'تعداد فرزند',
    category: 'identity',
    format: 'number',
    summable: false,
    getValue: (emp) => Math.max(0, Math.round(emp.childrenCount ?? 0)),
  },
  {
    key: 'hireDate',
    header: 'تاریخ استخدام',
    category: 'identity',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.hireDate?.trim() ?? ''),
  },
  {
    key: 'salaryDurationSinceHire',
    header: 'مدت زمان دریافت حقوق از زمان استخدام',
    category: 'identity',
    format: 'text',
    summable: false,
    getValue: (emp, ctx) =>
      calculateSalaryDurationSinceHire(emp.hireDate, ctx?.periodKey).formatted,
  },
  {
    key: 'isActive',
    header: 'وضعیت',
    category: 'identity',
    format: 'text',
    summable: false,
    getValue: (emp) => (emp.isActive ? 'فعال' : 'غیرفعال'),
  },
  {
    key: 'homePhone',
    header: 'تلفن منزل',
    category: 'contact',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.homePhone?.trim() ?? ''),
  },
  {
    key: 'workPhone',
    header: 'تلفن محل کار',
    category: 'contact',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.workPhone?.trim() ?? ''),
  },
  {
    key: 'postalCode',
    header: 'کد پستی',
    category: 'contact',
    format: 'code',
    summable: false,
    getValue: (emp) =>
      toEnglishDigits((emp.postalCode ?? '').replace(/[\s-]/g, '').trim()),
  },
  {
    key: 'address',
    header: 'آدرس',
    category: 'contact',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.address?.trim() ?? '',
  },

  {
    key: 'salaryCalculationMode',
    header: 'روش محاسبه حقوق',
    category: 'salary',
    format: 'text',
    summable: false,
    getValue: (emp) => {
      const mode = getEffectiveSalaryMode(emp);
      return mode === 'manual'
        ? 'دستی (توافقی)'
        : mode === 'fixed'
          ? 'حقوق ثابت'
          : 'تقسیم پایه / روزانه';
    },
  },
  {
    key: 'baseMonthlySalary',
    header: 'حقوق پایه',
    category: 'salary',
    format: 'money',
    summable: true,
    getValue: (emp) => getEffectiveEmployeeBaseForExport(emp),
  },
  {
    key: 'seniorityAllowance',
    header: 'پایه سنوات',
    category: 'salary',
    format: 'money',
    summable: true,
    getValue: (emp) =>
      emp.isActive ? Math.max(0, Math.round(emp.seniorityAllowance ?? 0)) : 0,
  },
  {
    key: 'dailySalaryBasis',
    header: 'مبنای حقوق روزانه',
    category: 'salary',
    format: 'money',
    summable: false,
    getValue: (emp, ctx) =>
      emp.isActive
        ? resolveEmployeeDecreeWorkDayRate(emp, ctx?.periodDays ?? 30).oneDayRate
        : 0,
  },
  {
    key: 'workDaysBasis',
    header: 'مبنای محاسبه کارکرد',
    category: 'salary',
    format: 'money',
    summable: false,
    getValue: (emp, ctx) =>
      emp.isActive
        ? resolveEmployeeDecreeWorkDayRate(emp, ctx?.periodDays ?? 30)
            .calculatedOneDayRate
        : 0,
  },
  {
    key: 'overtimeEligible',
    header: 'شامل اضافه‌کار',
    category: 'salary',
    format: 'text',
    summable: false,
    getValue: (emp) => (emp.overtimeEligible !== false ? 'بله' : 'خیر'),
  },
  {
    key: 'overtimeCalculationBase',
    header: 'مبنای اضافه‌کار',
    category: 'salary',
    format: 'text',
    summable: false,
    getValue: (emp) => OVERTIME_BASE_MODE_LABELS[getEffectiveOvertimeBaseMode(emp)],
  },
  {
    key: 'customOvertimeBase',
    header: 'مبنای جایگزین اضافه‌کار',
    category: 'salary',
    format: 'money',
    summable: false,
    getValue: (emp) =>
      emp.isActive ? Math.max(0, Math.round(emp.customOvertimeBase ?? 0)) : 0,
  },
  {
    key: 'insuranceBaseCap',
    header: 'سقف بیمه',
    category: 'salary',
    format: 'money',
    summable: false,
    getValue: (emp) =>
      emp.isActive ? Math.max(0, Math.round(emp.insuranceBaseCap ?? 0)) : 0,
  },
  {
    key: 'secondaryBankName',
    header: 'نام بانک دوم (ثانویه)',
    category: 'salary',
    format: 'text',
    summable: false,
    getValue: (emp) => emp.secondaryBankName?.trim() ?? '',
  },
  {
    key: 'secondaryBankAccount',
    header: 'شماره حساب دوم (ثانویه)',
    category: 'salary',
    format: 'code',
    summable: false,
    getValue: (emp) => toEnglishDigits(emp.secondaryBankAccount?.trim() ?? ''),
  },
];

export const EMPLOYEE_EXPORT_FIELD_MAP: Record<
  EmployeeExportFieldKey,
  EmployeeExportFieldDefinition
> = EMPLOYEE_EXPORT_FIELD_DEFS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<EmployeeExportFieldKey, EmployeeExportFieldDefinition>
);

export const EMPLOYEE_FULL_EXPORT_FIELD_KEYS: ReadonlyArray<EmployeeExportFieldKey> = [
  'personnelCode',
  'firstName',
  'lastName',
  'fatherName',
  'birthCertificateNumber',
  'nationalId',
  'insuranceNumber',
  'gender',
  'maritalStatus',
  'childrenCount',
  'birthDate',
  'birthPlace',
  'address',
  'postalCode',
  'homePhone',
  'mobileNumber',
  'bankName',
  'bankAccount',
  'workLocation',
  'serviceProvince',
  'jobTitle',
  'employmentType',
];

export const EMPLOYEE_ALL_CUSTOM_EXPORT_FIELD_KEYS: ReadonlyArray<EmployeeExportFieldKey> =
  EMPLOYEE_EXPORT_FIELD_DEFS.map((d) => d.key);

export interface CustomEmployeesXlsxOptions {
  includeRowIndex?: boolean;
  includeTotalsRow?: boolean;
  sheetName?: string;
  periodKey?: string;
}

/**
 * Generates an RTL OOXML (.xlsx) workbook containing only the user-selected employee columns
 * in the requested order.
 */
export function buildCustomEmployeesXlsx(
  employees: ReadonlyArray<Employee>,
  selectedKeys: ReadonlyArray<EmployeeExportFieldKey>,
  options: CustomEmployeesXlsxOptions = {}
): Uint8Array {
  const effectiveKeys =
    selectedKeys.length > 0 ? selectedKeys : EMPLOYEE_INPUT_EXPORT_FIELD_KEYS;
  const defs = effectiveKeys
    .map((key) => EMPLOYEE_EXPORT_FIELD_MAP[key])
    .filter((d): d is EmployeeExportFieldDefinition => Boolean(d));

  const exportCtx: EmployeeExportContext = {
    periodKey: options.periodKey,
    periodDays: options.periodKey
      ? getPeriodDays(getMonthFromPeriodKey(options.periodKey))
      : 30,
  };

  const includeRowIndex = Boolean(options.includeRowIndex);
  const columns: ParametricTableData['columns'] = [];
  if (includeRowIndex) {
    columns.push({
      key: '__rowIndex',
      header: 'ردیف',
      format: 'number',
      summable: false,
    });
  }
  for (const def of defs) {
    columns.push({
      key: def.key,
      header: def.header,
      format: def.format,
      summable: def.summable,
    });
  }

  const rows = employees.map((emp, idx) => {
    const cells: Array<string | number> = [];
    if (includeRowIndex) {
      cells.push(idx + 1);
    }
    for (const def of defs) {
      cells.push(def.getValue(emp, exportCtx));
    }
    return {
      employeeId: emp.id,
      cells,
    };
  });

  const hasSummableColumn = columns.some((c) => c.summable);
  const shouldIncludeTotals =
    (options.includeTotalsRow ?? hasSummableColumn) &&
    rows.length > 0 &&
    columns.length > 0;

  const totalsRow: Array<string | number> | null = shouldIncludeTotals
    ? columns.map((col, idx) => {
        if (idx === 0) return 'جمع کل';
        if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
        if (!col.summable) return '';
        return rows.reduce(
          (sum, r) =>
            sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
          0
        );
      })
    : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: options.sheetName || 'Employees',
    }
  );
}

/**
 * Generates an RTL OOXML (.xlsx) workbook with complete employee profiles for backup/editing
 * and clean round-trip re-import into «مشخصات کارمندان».
 */
export function buildEmployeesXlsx(
  employees: ReadonlyArray<Employee>
): Uint8Array {
  return buildCustomEmployeesXlsx(employees, EMPLOYEE_FULL_EXPORT_FIELD_KEYS, {
    includeRowIndex: true,
    includeTotalsRow: false,
    sheetName: 'Employees',
  });
}

export function downloadCustomEmployeesXlsx(
  employees: ReadonlyArray<Employee>,
  selectedKeys: ReadonlyArray<EmployeeExportFieldKey>,
  filename: string,
  options: CustomEmployeesXlsxOptions = {}
): void {
  const bytes = buildCustomEmployeesXlsx(employees, selectedKeys, options);
  triggerXlsxDownload(bytes, filename);
}

export function downloadEmployeesXlsx(
  employees: ReadonlyArray<Employee>,
  filename: string
): void {
  downloadCustomEmployeesXlsx(
    employees,
    EMPLOYEE_FULL_EXPORT_FIELD_KEYS,
    filename,
    {
      includeRowIndex: true,
      includeTotalsRow: false,
      sheetName: 'Employees',
    }
  );
}

export interface FinalPaymentExportRow {
  employeeId: string;
  personnelCode: string;
  fullName: string;
  nationalId: string;
  department: string;
  contractLabel: string;
  bankName: string;
  bankAccount: string;
  calculationLabel: string;
  unitSummary: string;
  grossAmount: number;
  deductionsAmount: number;
  netPayableAmount: number;
}

export function buildFinalPaymentsXlsx(
  entries: ReadonlyArray<FinalPaymentExportRow>
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
    { key: 'nationalId', header: 'کد ملی', format: 'code', summable: false },
    { key: 'department', header: 'دپارتمان / واحد', format: 'text', summable: false },
    { key: 'contractLabel', header: 'قرارداد', format: 'text', summable: false },
    { key: 'bankName', header: 'نام بانک', format: 'text', summable: false },
    { key: 'bankAccount', header: 'شماره حساب / شبا', format: 'code', summable: false },
    { key: 'calculationLabel', header: 'نحوه محاسبه', format: 'text', summable: false },
    { key: 'unitSummary', header: 'بخش‌های پرداختی', format: 'text', summable: false },
    { key: 'grossAmount', header: 'حقوق و مزایا / ناخالص', format: 'money', summable: true },
    { key: 'deductionsAmount', header: 'جمع کسورات', format: 'money', summable: true },
    { key: 'netPayableAmount', header: 'پرداخت نهایی', format: 'money', summable: true },
  ];

  const rows = entries.map((item) => ({
    employeeId: item.employeeId,
    cells: [
      toEnglishDigits(item.personnelCode.trim()),
      item.fullName,
      toEnglishDigits(item.nationalId.trim()),
      item.department,
      item.contractLabel,
      item.bankName,
      toEnglishDigits(item.bankAccount.trim()),
      item.calculationLabel,
      item.unitSummary || '—',
      Math.max(0, Math.round(item.grossAmount)),
      Math.max(0, Math.round(item.deductionsAmount)),
      Math.max(0, Math.round(item.netPayableAmount)),
    ],
  }));

  const totalsRow: Array<string | number> = columns.map((col, idx) => {
    if (idx === 0) return 'جمع کل';
    if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
    if (!col.summable) return '';
    return rows.reduce(
      (sum, r) => sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
      0
    );
  });

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow: rows.length > 0 ? totalsRow : null,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'FinalPayments',
    }
  );
}

export function downloadFinalPaymentsXlsx(
  entries: ReadonlyArray<FinalPaymentExportRow>,
  filename: string
): void {
  const bytes = buildFinalPaymentsXlsx(entries);
  triggerXlsxDownload(bytes, filename);
}

export type FinalPaymentParametricFieldKey =
  | 'personnelCode'
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'nationalId'
  | 'department'
  | 'workLocation'
  | 'serviceProvince'
  | 'contractLabel'
  | 'bankName'
  | 'bankAccount'
  | 'secondaryBankName'
  | 'secondaryBankAccount'
  | 'calculationLabel'
  | 'unitSummary'
  | 'effectiveDays'
  | 'baseSalaryEarned'
  | 'seniorityEarned'
  | 'statutoryAllowances'
  | 'overtimePay'
  | 'grossAmount'
  | 'employeeInsurance'
  | 'incomeTax'
  | 'loanDeduction'
  | 'otherDeductionsTotal'
  | 'deductionsAmount'
  | 'netPayableAmount'
  | 'employerInsurance'
  | 'totalEmployerCost';

export interface FinalPaymentParametricEntry {
  employeeId: string;
  personnelCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  nationalId: string;
  department: string;
  workLocation: string;
  serviceProvince: string;
  contractLabel: string;
  bankName: string;
  bankAccount: string;
  secondaryBankName: string;
  secondaryBankAccount: string;
  calculationLabel: string;
  unitSummary: string;
  effectiveDays: number;
  baseSalaryEarned: number;
  seniorityEarned: number;
  statutoryAllowances: number;
  overtimePay: number;
  grossAmount: number;
  employeeInsurance: number;
  incomeTax: number;
  loanDeduction: number;
  otherDeductionsTotal: number;
  deductionsAmount: number;
  netPayableAmount: number;
  employerInsurance: number;
  totalEmployerCost: number;
}

export type FinalPaymentParametricCategory = 'identity' | 'bank' | 'earnings' | 'deductions' | 'summary';

export interface FinalPaymentParametricFieldDef {
  key: FinalPaymentParametricFieldKey;
  header: string;
  category: FinalPaymentParametricCategory;
  format: 'text' | 'code' | 'money' | 'number';
  summable: boolean;
}

export const FINAL_PAYMENT_PARAMETRIC_CATEGORY_LABELS: Record<
  FinalPaymentParametricCategory,
  string
> = {
  identity: 'مشخصات پرسنلی و شغلی',
  bank: 'اطلاعات بانکی (حساب اول و دوم)',
  earnings: 'اقلام حقوق و مزایا (بستانکار)',
  deductions: 'اقلام کسورات (بدهکار)',
  summary: 'جمع نهایی و بهای کارفرما',
};

export const FINAL_PAYMENT_PARAMETRIC_FIELDS: ReadonlyArray<FinalPaymentParametricFieldDef> = [
  { key: 'personnelCode', header: 'کد پرسنلی', category: 'identity', format: 'code', summable: false },
  { key: 'firstName', header: 'نام', category: 'identity', format: 'text', summable: false },
  { key: 'lastName', header: 'نام خانوادگی', category: 'identity', format: 'text', summable: false },
  { key: 'fullName', header: 'نام و نام خانوادگی', category: 'identity', format: 'text', summable: false },
  { key: 'nationalId', header: 'کد ملی', category: 'identity', format: 'code', summable: false },
  { key: 'department', header: 'دپارتمان / واحد', category: 'identity', format: 'text', summable: false },
  { key: 'workLocation', header: 'محل خدمت', category: 'identity', format: 'text', summable: false },
  { key: 'serviceProvince', header: 'مرکز محل خدمت (استان)', category: 'identity', format: 'text', summable: false },
  { key: 'contractLabel', header: 'نوع قرارداد', category: 'identity', format: 'text', summable: false },
  { key: 'bankName', header: 'نام بانک اول (اصلی)', category: 'bank', format: 'text', summable: false },
  { key: 'bankAccount', header: 'شماره حساب اول / شبا (اصلی)', category: 'bank', format: 'code', summable: false },
  { key: 'secondaryBankName', header: 'نام بانک دوم (ثانویه)', category: 'bank', format: 'text', summable: false },
  { key: 'secondaryBankAccount', header: 'شماره حساب دوم / شبا (ثانویه)', category: 'bank', format: 'code', summable: false },
  { key: 'calculationLabel', header: 'نحوه محاسبه', category: 'earnings', format: 'text', summable: false },
  { key: 'unitSummary', header: 'بخش‌های پرداختی', category: 'earnings', format: 'text', summable: false },
  { key: 'effectiveDays', header: 'کارکرد موثر (روز)', category: 'earnings', format: 'number', summable: false },
  { key: 'baseSalaryEarned', header: 'حقوق پایه کارکرد', category: 'earnings', format: 'money', summable: true },
  { key: 'seniorityEarned', header: 'پایه سنوات', category: 'earnings', format: 'money', summable: true },
  { key: 'statutoryAllowances', header: 'مزایای مستمر و قانونی', category: 'earnings', format: 'money', summable: true },
  { key: 'overtimePay', header: 'مبلغ اضافه‌کاری', category: 'earnings', format: 'money', summable: true },
  { key: 'grossAmount', header: 'حقوق و مزایا (ناخالص)', category: 'summary', format: 'money', summable: true },
  { key: 'employeeInsurance', header: 'بیمه سهم کارگر', category: 'deductions', format: 'money', summable: true },
  { key: 'incomeTax', header: 'مالیات حقوق', category: 'deductions', format: 'money', summable: true },
  { key: 'loanDeduction', header: 'قسط وام', category: 'deductions', format: 'money', summable: true },
  { key: 'otherDeductionsTotal', header: 'مساعده و سایر کسورات', category: 'deductions', format: 'money', summable: true },
  { key: 'deductionsAmount', header: 'جمع کسورات', category: 'summary', format: 'money', summable: true },
  { key: 'netPayableAmount', header: 'پرداخت نهایی (خالص)', category: 'summary', format: 'money', summable: true },
  { key: 'employerInsurance', header: 'بیمه سهم کارفرما', category: 'summary', format: 'money', summable: true },
  { key: 'totalEmployerCost', header: 'بهای تمام‌شده کارفرما', category: 'summary', format: 'money', summable: true },
];

export const FINAL_PAYMENT_PARAMETRIC_FIELD_MAP: Record<
  FinalPaymentParametricFieldKey,
  FinalPaymentParametricFieldDef
> = FINAL_PAYMENT_PARAMETRIC_FIELDS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<FinalPaymentParametricFieldKey, FinalPaymentParametricFieldDef>
);

export const FINAL_PAYMENT_DEFAULT_PARAMETRIC_KEYS: ReadonlyArray<FinalPaymentParametricFieldKey> = [
  'personnelCode',
  'fullName',
  'nationalId',
  'contractLabel',
  'bankName',
  'bankAccount',
  'calculationLabel',
  'unitSummary',
  'grossAmount',
  'deductionsAmount',
  'netPayableAmount',
];

export interface FinalPaymentsParametricXlsxOptions {
  includeRowIndex?: boolean;
  includeTotalsRow?: boolean;
  sheetDirection?: 'rtl' | 'ltr';
  sheetName?: string;
}

export function buildFinalPaymentsParametricXlsx(
  entries: ReadonlyArray<FinalPaymentParametricEntry>,
  selectedKeys: ReadonlyArray<FinalPaymentParametricFieldKey>,
  options: FinalPaymentsParametricXlsxOptions = {}
): Uint8Array {
  const effectiveKeys =
    selectedKeys.length > 0
      ? selectedKeys
      : FINAL_PAYMENT_DEFAULT_PARAMETRIC_KEYS;
  const defs = effectiveKeys
    .map((k) => FINAL_PAYMENT_PARAMETRIC_FIELD_MAP[k])
    .filter((d): d is FinalPaymentParametricFieldDef => Boolean(d));

  const includeRowIndex = options.includeRowIndex !== false;
  const includeTotalsRow = options.includeTotalsRow !== false;
  const sheetDirection = options.sheetDirection ?? 'rtl';

  const columns: ParametricTableData['columns'] = [];
  if (includeRowIndex) {
    columns.push({
      key: '__rowIndex',
      header: 'ردیف',
      format: 'number',
      summable: false,
    });
  }
  for (const def of defs) {
    columns.push({
      key: def.key,
      header: def.header,
      format: def.format,
      summable: def.summable,
    });
  }

  const rows = entries.map((entry, idx) => {
    const cells: Array<string | number> = [];
    if (includeRowIndex) {
      cells.push(idx + 1);
    }
    for (const def of defs) {
      const raw = entry[def.key];
      if (def.format === 'code') {
        cells.push(toEnglishDigits(String(raw ?? '').trim()));
      } else if (def.format === 'money' || def.format === 'number') {
        cells.push(Math.max(0, Math.round(Number(raw) || 0)));
      } else {
        cells.push(String(raw ?? '').trim());
      }
    }
    return {
      employeeId: entry.employeeId,
      cells,
    };
  });

  const totalsRow: Array<string | number> | null =
    includeTotalsRow && rows.length > 0 && columns.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection,
      cellAlignment: sheetDirection === 'rtl' ? 'right' : 'left',
      includeHeaderRow: true,
      sheetName: options.sheetName || 'FinalPaymentsParametric',
    }
  );
}

export function downloadFinalPaymentsParametricXlsx(
  entries: ReadonlyArray<FinalPaymentParametricEntry>,
  selectedKeys: ReadonlyArray<FinalPaymentParametricFieldKey>,
  filename: string,
  options: FinalPaymentsParametricXlsxOptions = {}
): void {
  const bytes = buildFinalPaymentsParametricXlsx(entries, selectedKeys, options);
  triggerXlsxDownload(bytes, filename);
}

/**
 * Generates an RTL OOXML (.xlsx) workbook for an individual employee's formal payslip:
 * - Row 1 (merged A1:D1): Company name, Payslip title, and Jalali period label
 * - Rows 2..4: Employee metadata (name, codes, department/job, contract, working days, daily rate)
 * - Row 5 (merged A5:B5 & C5:D5): Section headers (بستانکار / بدهکار)
 * - Row 6: Column headers
 * - Rows 7..K: Paired earnings and deductions rows
 * - Totals Row: جمع کل حقوق و مزایا | ناخالص | جمع کل کسورات | کل کسورات
 * - Summary Rows: خالص قابل پرداخت، بیمه سهم کارفرما، بهای تمام‌شده، بانک و مانده وام
 */
export function buildEmployeePayslipXlsx(
  payslip: ComputedPayslip,
  settings: PayrollSettings
): Uint8Array {
  const { employee, timesheet } = payslip;
  const { earningsRows, deductionRows } = buildPayslipLineItems(payslip, settings);
  const salaryMode = getEffectiveSalaryMode(employee);
  const contractLabel = getEmploymentTypeLabel(
    employee.employmentType,
    employee.customContractTitle
  );
  const periodLabel = formatPeriodLabel(payslip.periodKey);
  const currency = settings.currency || 'ریال';
  const bannerText = `${settings.companyName} — فیش حقوق و دستمزد (${periodLabel})`;

  // Styles:
  // 0: Normal
  // 1: Banner title (Bold 12pt, #0F766E fill, white text, center, RTL, border)
  // 2: Metadata label (Bold, #F8FAFC fill, right RTL, border)
  // 3: Metadata value (Regular, #FFFFFF fill, right RTL, border)
  // 4: Section header (Bold, #E2E8F0 fill, center, RTL, border)
  // 5: Column header (Bold, #F1F5F9 fill, center, RTL, border)
  // 6: Line item label (Regular, right RTL, border)
  // 7: Line item money (#,##0, right, border)
  // 8: Totals label (Bold, #F8FAFC fill, right RTL, border)
  // 9: Totals money (Bold, #F8FAFC fill, #,##0, border)
  // 10: Net payable label (Bold, #ECFDF5 fill, right RTL, border)
  // 11: Net payable money (Bold, #ECFDF5 fill, #,##0, border)
  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1">` +
    `<numFmt numFmtId="164" formatCode="#,##0"/>` +
    `</numFmts>` +
    `<fonts count="3">` +
    `<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>` +
    `<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>` +
    `</fonts>` +
    `<fills count="6">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border>` +
    `<left style="thin"><color rgb="FFCBD5E1"/></left>` +
    `<right style="thin"><color rgb="FFCBD5E1"/></right>` +
    `<top style="thin"><color rgb="FFCBD5E1"/></top>` +
    `<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>` +
    `<diagonal/>` +
    `</border>` +
    `</borders>` +
    `<cellStyleXfs count="1">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    `</cellStyleXfs>` +
    `<cellXfs count="12">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="164" fontId="1" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>` +
    `<xf numFmtId="164" fontId="1" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1">` +
    `<cellStyle name="Normal" xfId="0" builtinId="0"/>` +
    `</cellStyles>` +
    `</styleSheet>`;

  const strCell = (ref: string, style: number, text: string) =>
    `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
      text
    )}</t></is></c>`;
  const numCell = (ref: string, style: number, value: number) =>
    `<c r="${ref}" s="${style}" t="n"><v>${
      Number.isFinite(value) ? Math.round(value) : 0
    }</v></c>`;

  const sheetRowsXml: string[] = [];
  const mergeRefs: string[] = ['A1:D1', 'A5:B5', 'C5:D5'];

  // Row 1: Top Banner
  sheetRowsXml.push(
    `<row r="1" ht="28" customHeight="1">` +
      strCell('A1', 1, bannerText) +
      `<c r="B1" s="1"/>` +
      `<c r="C1" s="1"/>` +
      `<c r="D1" s="1"/>` +
      `</row>`
  );

  // Rows 2..4: Employee Identity & Attendance Metadata
  sheetRowsXml.push(
    `<row r="2" ht="22" customHeight="1">` +
      strCell('A2', 2, 'نام و نام خانوادگی') +
      strCell('B2', 3, employee.fullName) +
      strCell('C2', 2, 'کد پرسنلی / کد ملی') +
      strCell(
        'D2',
        3,
        `${toEnglishDigits(employee.personnelCode)} / ${toEnglishDigits(
          employee.nationalId
        )}`
      ) +
      `</row>`
  );

  sheetRowsXml.push(
    `<row r="3" ht="22" customHeight="1">` +
      strCell('A3', 2, 'دپارتمان / سمت / محل خدمت') +
      strCell(
        'B3',
        3,
        `${employee.department} · ${employee.jobTitle}${
          employee.workLocation ? ` (${employee.workLocation})` : ''
        }`
      ) +
      strCell('C3', 2, 'قرارداد و روش محاسبه') +
      strCell(
        'D3',
        3,
        `${contractLabel} — ${SALARY_CALCULATION_MODE_SHORT_LABELS[salaryMode]}`
      ) +
      `</row>`
  );

  const usesManualDecreeDaily =
    employee.decreeRegistered !== false &&
    Math.max(0, Math.round(Number(employee.manualOneDayPay) || 0)) > 0;

  sheetRowsXml.push(
    `<row r="4" ht="22" customHeight="1">` +
      strCell('A4', 2, 'کارکرد مؤثر دوره') +
      strCell(
        'B4',
        3,
        isWorkDaysApplicableContract(employee.employmentType)
          ? `${toPersianDigits(payslip.effectiveDays)} روز (از ${toPersianDigits(
              payslip.periodDays
            )} روز)`
          : `${toPersianDigits(0)} روز`
      ) +
      strCell('C4', 2, 'نرخ روزانه / واحد پولی') +
      strCell(
        'D4',
        3,
        payslip.dailyWage > 0
          ? `${payslip.dailyWage.toLocaleString('en-US')} ${currency}${
              usesManualDecreeDaily ? ' (محاسبه حقوق روزانه دستی حکم)' : ''
            }`
          : currency
      ) +
      `</row>`
  );

  // Row 5: Ledger Section Titles
  sheetRowsXml.push(
    `<row r="5" ht="24" customHeight="1">` +
      strCell('A5', 4, 'حقوق و مزایا (بستانکار)') +
      `<c r="B5" s="4"/>` +
      strCell('C5', 4, 'کسورات قانونی و توافقی (بدهکار)') +
      `<c r="D5" s="4"/>` +
      `</row>`
  );

  // Row 6: Column Headers
  sheetRowsXml.push(
    `<row r="6" ht="22" customHeight="1">` +
      strCell('A6', 5, 'شرح حقوق و مزایا') +
      strCell('B6', 5, `مبلغ (${currency})`) +
      strCell('C6', 5, 'شرح کسورات') +
      strCell('D6', 5, `مبلغ (${currency})`) +
      `</row>`
  );

  const ledgerCount = Math.max(earningsRows.length, deductionRows.length, 1);
  let rowIndex = 7;

  for (let i = 0; i < ledgerCount; i += 1) {
    const earn = earningsRows[i];
    const ded = deductionRows[i];
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="20" customHeight="1">` +
        strCell(`A${rowIndex}`, 6, earn ? earn.label : '') +
        (earn
          ? numCell(`B${rowIndex}`, 7, earn.value)
          : strCell(`B${rowIndex}`, 6, '')) +
        strCell(
          `C${rowIndex}`,
          6,
          ded
            ? ded.label
            : i === 0 && deductionRows.length === 0
              ? 'کسوراتی در این دوره ثبت نشده است'
              : ''
        ) +
        (ded
          ? numCell(`D${rowIndex}`, 7, ded.value)
          : strCell(`D${rowIndex}`, 6, '')) +
        `</row>`
    );
    rowIndex += 1;
  }

  // Totals Row
  sheetRowsXml.push(
    `<row r="${rowIndex}" ht="24" customHeight="1">` +
      strCell(`A${rowIndex}`, 8, 'جمع کل حقوق و مزایا (ناخالص)') +
      numCell(`B${rowIndex}`, 9, payslip.grossSalary) +
      strCell(`C${rowIndex}`, 8, 'جمع کل کسورات') +
      numCell(`D${rowIndex}`, 9, payslip.totalDeductions) +
      `</row>`
  );
  rowIndex += 1;

  // Net Payable & Employer Summary Row
  sheetRowsXml.push(
    `<row r="${rowIndex}" ht="26" customHeight="1">` +
      strCell(`A${rowIndex}`, 10, `خالص قابل پرداخت (${currency})`) +
      numCell(`B${rowIndex}`, 11, payslip.netPayable) +
      strCell(
        `C${rowIndex}`,
        8,
        `بیمه سهم کارفرما (${toPersianDigits(settings.employerInsuranceRate)}٪)`
      ) +
      numCell(`D${rowIndex}`, 9, payslip.employerInsurance) +
      `</row>`
  );
  rowIndex += 1;

  // Bank & Loan Remaining / Total Employer Cost Row
  sheetRowsXml.push(
    `<row r="${rowIndex}" ht="22" customHeight="1">` +
      strCell(`A${rowIndex}`, 2, 'حساب بانکی واریزی') +
      strCell(
        `B${rowIndex}`,
        3,
        employee.bankAccount
          ? `${employee.bankName || 'بانک'}: ${toEnglishDigits(employee.bankAccount)}`
          : employee.bankName || '—'
      ) +
      strCell(
        `C${rowIndex}`,
        2,
        payslip.activeLoansRemainingAfter > 0
          ? 'مانده وام پس از این دوره'
          : 'بهای تمام‌شده کارفرما'
      ) +
      numCell(
        `D${rowIndex}`,
        7,
        payslip.activeLoansRemainingAfter > 0
          ? payslip.activeLoansRemainingAfter
          : payslip.totalEmployerCost
      ) +
      `</row>`
  );

  if (timesheet.note?.trim()) {
    rowIndex += 1;
    mergeRefs.push(`B${rowIndex}:D${rowIndex}`);
    sheetRowsXml.push(
      `<row r="${rowIndex}" ht="22" customHeight="1">` +
        strCell(`A${rowIndex}`, 2, 'توضیحات فیش') +
        strCell(`B${rowIndex}`, 3, timesheet.note.trim()) +
        `<c r="C${rowIndex}" s="3"/>` +
        `<c r="D${rowIndex}" s="3"/>` +
        `</row>`
    );
  }

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews>` +
    `<workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000"/>` +
    `</bookViews>` +
    `<sheets>` +
    `<sheet name="Payslip" sheetId="1" r:id="rId1"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const sheet1Xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:D${rowIndex}"/>` +
    `<sheetViews>` +
    `<sheetView showGridLines="1" tabSelected="1" rightToLeft="1" workbookViewId="0">` +
    `<selection activeCell="A6" sqref="A6"/>` +
    `</sheetView>` +
    `</sheetViews>` +
    `<sheetFormatPr defaultRowHeight="20"/>` +
    `<cols>` +
    `<col min="1" max="1" width="34" customWidth="1"/>` +
    `<col min="2" max="2" width="24" customWidth="1"/>` +
    `<col min="3" max="3" width="34" customWidth="1"/>` +
    `<col min="4" max="4" width="24" customWidth="1"/>` +
    `</cols>` +
    `<sheetData>${sheetRowsXml.join('')}</sheetData>` +
    `<mergeCells count="${mergeRefs.length}">` +
    mergeRefs.map((ref) => `<mergeCell ref="${ref}"/>`).join('') +
    `</mergeCells>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`;

  const encoder = new TextEncoder();
  return buildZipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(workbookRelsXml),
    },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Xml) },
  ]);
}

export function downloadEmployeePayslipXlsx(
  payslip: ComputedPayslip,
  settings: PayrollSettings,
  filename?: string
): void {
  const bytes = buildEmployeePayslipXlsx(payslip, settings);
  const code = toEnglishDigits(payslip.employee.personnelCode.trim()) || payslip.employee.id;
  const resolvedName =
    filename?.trim() || `payslip-${code}-${payslip.periodKey}.xlsx`;
  triggerXlsxDownload(bytes, resolvedName);
}

/**
 * Generates an RTL OOXML (.xlsx) workbook for the full monthly payroll report
 * including نوع قرارداد and editable attendance/variable fields for clean re-import.
 */
export function buildPayrollReportXlsx(
  report: PayrollReport,
  settings: PayrollSettings
): Uint8Array {
  const currency = settings.currency || 'ریال';
  const columns: ParametricTableData['columns'] = [
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
    { key: 'department', header: 'دپارتمان', format: 'text', summable: false },
    { key: 'jobTitle', header: 'سمت', format: 'text', summable: false },
    { key: 'workLocation', header: 'محل خدمت', format: 'text', summable: false },
    { key: 'employmentType', header: 'نوع قرارداد', format: 'text', summable: false },
    { key: 'contractBaseSalary', header: `حقوق پایه قرارداد (${currency})`, format: 'money', summable: true },
    { key: 'effectiveDays', header: 'کارکرد موثر (روز)', format: 'number', summable: false },
    { key: 'soroushEnteredSalary', header: `حقوق واردشده سروش (${currency})`, format: 'money', summable: true },
    { key: 'baseSalaryEarned', header: `حقوق پایه کارکرد (${currency})`, format: 'money', summable: true },
    { key: 'statutoryAllowances', header: `مزایای قانونی (${currency})`, format: 'money', summable: true },
    { key: 'overtimeHours', header: 'ساعت اضافه‌کاری', format: 'number', summable: true },
    { key: 'overtimePay', header: `مبلغ اضافه‌کاری (${currency})`, format: 'money', summable: true },
    { key: 'holidayHours', header: 'ساعت تعطیل‌کاری', format: 'number', summable: true },
    { key: 'nightShiftHours', header: 'ساعت شب‌کاری', format: 'number', summable: true },
    { key: 'missionAllowance', header: `حق ماموریت (${currency})`, format: 'money', summable: true },
    { key: 'bonus', header: `پاداش (${currency})`, format: 'money', summable: true },
    { key: 'otherAllowances', header: `سایر مزایا (${currency})`, format: 'money', summable: true },
    { key: 'grossSalary', header: `جمع ناخالص (${currency})`, format: 'money', summable: true },
    { key: 'employeeInsurance', header: `بیمه کارگر (${currency})`, format: 'money', summable: true },
    { key: 'incomeTax', header: `مالیات حقوق (${currency})`, format: 'money', summable: true },
    { key: 'loanDeduction', header: `قسط وام (${currency})`, format: 'money', summable: true },
    { key: 'advancePayment', header: `مساعده (${currency})`, format: 'money', summable: true },
    { key: 'otherDeductions', header: `سایر کسورات (${currency})`, format: 'money', summable: true },
    { key: 'totalDeductions', header: `جمع کسورات (${currency})`, format: 'money', summable: true },
    { key: 'netPayable', header: `خالص پرداختی (${currency})`, format: 'money', summable: true },
    { key: 'employerInsurance', header: `بیمه کارفرما (${currency})`, format: 'money', summable: true },
  ];

  const rows = report.payslips.map((slip) => {
    const statutory =
      slip.housingEarned +
      slip.foodEarned +
      slip.maritalEarned +
      slip.childEarned;
    return {
      employeeId: slip.employee.id,
      cells: [
        toEnglishDigits((slip.employee.personnelCode ?? '').trim()),
        slip.employee.fullName,
        slip.employee.department,
        slip.employee.jobTitle,
        slip.employee.workLocation || slip.employee.department,
        getEmploymentTypeLabel(
          slip.employee.employmentType,
          slip.employee.customContractTitle
        ),
        resolveEmployeeContractBaseSalary(slip.employee),
        slip.effectiveDays,
        slip.soroushEnteredSalary,
        slip.baseSalaryEarned,
        statutory,
        slip.timesheet.overtimeHours ?? 0,
        slip.overtimePay,
        slip.timesheet.holidayHours ?? 0,
        slip.timesheet.nightShiftHours ?? 0,
        slip.missionAllowance,
        slip.bonus,
        slip.otherAllowances,
        slip.grossSalary,
        slip.employeeInsurance,
        slip.incomeTax,
        slip.loanDeduction,
        slip.advancePayment,
        slip.otherDeductions,
        slip.totalDeductions,
        slip.netPayable,
        slip.employerInsurance,
      ],
    };
  });

  const totalsRow: Array<string | number> | null =
    rows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'PayrollReport',
    }
  );
}

export function downloadPayrollReportXlsx(
  report: PayrollReport,
  settings: PayrollSettings,
  filename?: string
): void {
  const bytes = buildPayrollReportXlsx(report, settings);
  const resolvedName =
    filename?.trim() || `payroll-report-${report.periodKey}.xlsx`;
  triggerXlsxDownload(bytes, resolvedName);
}

export interface BatchPayslipExportItem {
  payslip: ComputedPayslip;
  settings: PayrollSettings;
}

/**
 * Generates an RTL OOXML (.xlsx) workbook containing a batch of payslips (e.g. 12 months
 * of a single employee or all employees of a month) with `دوره` column for multi-period round-trip import.
 */
export function buildBatchPayslipsXlsx(
  items: ReadonlyArray<BatchPayslipExportItem>
): Uint8Array {
  const currency = items[0]?.settings.currency || 'ریال';
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'periodKey', header: 'دوره', format: 'code', summable: false },
    { key: 'periodLabel', header: 'ماه / سال', format: 'text', summable: false },
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
    { key: 'department', header: 'دپارتمان', format: 'text', summable: false },
    { key: 'employmentType', header: 'نوع قرارداد', format: 'text', summable: false },
    { key: 'effectiveDays', header: 'کارکرد موثر (روز)', format: 'number', summable: false },
    { key: 'soroushEnteredSalary', header: `حقوق واردشده سروش (${currency})`, format: 'money', summable: true },
    { key: 'baseSalaryEarned', header: `حقوق پایه کارکرد (${currency})`, format: 'money', summable: true },
    { key: 'overtimeHours', header: 'ساعت اضافه‌کاری', format: 'number', summable: true },
    { key: 'overtimePay', header: `مبلغ اضافه‌کاری (${currency})`, format: 'money', summable: true },
    { key: 'holidayHours', header: 'ساعت تعطیل‌کاری', format: 'number', summable: true },
    { key: 'nightShiftHours', header: 'ساعت شب‌کاری', format: 'number', summable: true },
    { key: 'missionAllowance', header: `حق ماموریت (${currency})`, format: 'money', summable: true },
    { key: 'bonus', header: `پاداش (${currency})`, format: 'money', summable: true },
    { key: 'otherAllowances', header: `سایر مزایا (${currency})`, format: 'money', summable: true },
    { key: 'grossSalary', header: `جمع ناخالص (${currency})`, format: 'money', summable: true },
    { key: 'employeeInsurance', header: `بیمه کارگر (${currency})`, format: 'money', summable: true },
    { key: 'incomeTax', header: `مالیات حقوق (${currency})`, format: 'money', summable: true },
    { key: 'loanDeduction', header: `قسط وام (${currency})`, format: 'money', summable: true },
    { key: 'advancePayment', header: `مساعده (${currency})`, format: 'money', summable: true },
    { key: 'otherDeductions', header: `سایر کسورات (${currency})`, format: 'money', summable: true },
    { key: 'totalDeductions', header: `جمع کسورات (${currency})`, format: 'money', summable: true },
    { key: 'netPayable', header: `خالص پرداختی (${currency})`, format: 'money', summable: true },
  ];

  const rows = items.map((item, idx) => {
    const slip = item.payslip;
    return {
      employeeId: `${slip.employee.id}__${slip.periodKey}`,
      cells: [
        idx + 1,
        toEnglishDigits(slip.periodKey),
        formatPeriodLabel(slip.periodKey),
        toEnglishDigits((slip.employee.personnelCode ?? '').trim()),
        slip.employee.fullName,
        slip.employee.department,
        getEmploymentTypeLabel(
          slip.employee.employmentType,
          slip.employee.customContractTitle
        ),
        slip.effectiveDays,
        slip.soroushEnteredSalary,
        slip.baseSalaryEarned,
        slip.timesheet.overtimeHours ?? 0,
        slip.overtimePay,
        slip.timesheet.holidayHours ?? 0,
        slip.timesheet.nightShiftHours ?? 0,
        slip.missionAllowance,
        slip.bonus,
        slip.otherAllowances,
        slip.grossSalary,
        slip.employeeInsurance,
        slip.incomeTax,
        slip.loanDeduction,
        slip.advancePayment,
        slip.otherDeductions,
        slip.totalDeductions,
        slip.netPayable,
      ],
    };
  });

  const totalsRow: Array<string | number> | null =
    rows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} فیش`;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'Payslips',
    }
  );
}

export function downloadBatchPayslipsXlsx(
  items: ReadonlyArray<BatchPayslipExportItem>,
  filename: string
): void {
  const bytes = buildBatchPayslipsXlsx(items);
  triggerXlsxDownload(bytes, filename);
}

/**
 * Generates an RTL OOXML (.xlsx) workbook for Employment Decrees (احکام استخدامی)
 * so users can edit daily salary, daily seniority, daily work basis, overtime base,
 * insurance cap, salary mode, and decree registration in Excel and import them back cleanly.
 */
export function buildEmploymentDecreesXlsx(
  employees: ReadonlyArray<Employee>,
  periodDays = 30
): Uint8Array {
  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'firstName', header: 'نام', format: 'text', summable: false },
    { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
    { key: 'workLocation', header: 'محل خدمت', format: 'text', summable: false },
    { key: 'employmentType', header: 'نوع قرارداد', format: 'text', summable: false },
    { key: 'manualOneDayPay', header: 'محاسبه حقوق روزانه', format: 'money', summable: true },
    { key: 'dailySeniority', header: 'پایه سنوات', format: 'money', summable: true },
    { key: 'dailyFee', header: 'محاسبه مبنای کارکرد', format: 'money', summable: true },
  ];

  const activeEmployees = employees.filter((e) => e.isActive);
  const rows = activeEmployees.map((emp, idx) => {
    const { firstName, lastName } = resolveEmployeeNameParts(emp);
    const { dailySeniority } = resolveEmployeeSeniority(
      { ...emp, decreeRegistered: true },
      safeDays
    );
    const dailyInfo = resolveEmployeeDecreeWorkDayRate(
      { ...emp, decreeRegistered: true },
      safeDays
    );
    const dailySalaryValue = dailyInfo.oneDayRate;
    const dailyWorkBasisValue = dailyInfo.isCustomDailyFee
      ? Math.max(0, Math.round(Number(emp.dailyFee) || 0))
      : dailyInfo.autoDailyFee;

    return {
      employeeId: emp.id,
      cells: [
        idx + 1,
        toEnglishDigits((emp.personnelCode ?? '').trim()),
        firstName,
        lastName,
        (emp.workLocation ?? '').trim(),
        getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle),
        dailySalaryValue,
        dailySeniority,
        dailyWorkBasisValue,
      ],
    };
  });

  const totalsRow: Array<string | number> | null =
    rows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: 'EmploymentDecrees',
    }
  );
}

export function downloadEmploymentDecreesXlsx(
  employees: ReadonlyArray<Employee>,
  filename: string,
  periodDays = 30
): void {
  const bytes = buildEmploymentDecreesXlsx(employees, periodDays);
  triggerXlsxDownload(bytes, filename);
}

/**
 * Generates an RTL OOXML (.xlsx) workbook for Monthly Timesheets (ورود کارکرد و متغیرها)
 * matching importPayrollReportFromRows / importPayrollAmountsFromRows for 1-to-1 round-trip.
 */
export function buildPayrollTimesheetsXlsx(
  employees: ReadonlyArray<Employee>,
  timesheets: ReadonlyArray<MonthlyTimesheet>,
  periodKey: string,
  defaultPeriodDays = 30
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'fullName', header: 'نام و نام خانوادگی', format: 'text', summable: false },
    { key: 'employmentType', header: 'نوع قرارداد', format: 'text', summable: false },
    { key: 'workingDays', header: 'کارکرد (روز)', format: 'number', summable: true },
    { key: 'overtimeHours', header: 'اضافه‌کار (ساعت)', format: 'number', summable: true },
    { key: 'holidayHours', header: 'تعطیل‌کاری (ساعت)', format: 'number', summable: true },
    { key: 'nightShiftHours', header: 'شب‌کاری (ساعت)', format: 'number', summable: true },
    { key: 'missionAllowance', header: 'حق ماموریت', format: 'money', summable: true },
    { key: 'bonus', header: 'پاداش', format: 'money', summable: true },
    { key: 'otherAllowances', header: 'سایر مزایا', format: 'money', summable: true },
    { key: 'advancePayment', header: 'مساعده', format: 'money', summable: true },
    { key: 'otherDeductions', header: 'سایر کسورات', format: 'money', summable: true },
    { key: 'enteredSalary', header: 'حقوق واردشده (سروش)', format: 'money', summable: true },
  ];

  const tsMap = new Map<string, MonthlyTimesheet>();
  for (const ts of timesheets) {
    if (ts.periodKey === periodKey) {
      tsMap.set(ts.employeeId, ts);
    }
  }

  const activeEmployees = employees.filter((e) => e.isActive);
  const rows = activeEmployees.map((emp, idx) => {
    const ts = tsMap.get(emp.id);
    const workDays = isWorkDaysApplicableContract(emp.employmentType)
      ? Math.max(0, Math.round(Number(ts?.workingDays ?? defaultPeriodDays) || 0))
      : 0;
    return {
      employeeId: emp.id,
      cells: [
        idx + 1,
        toEnglishDigits((emp.personnelCode ?? '').trim()),
        emp.fullName,
        getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle),
        workDays,
        Math.max(0, Number(ts?.overtimeHours ?? 0) || 0),
        Math.max(0, Number(ts?.holidayHours ?? 0) || 0),
        Math.max(0, Number(ts?.nightShiftHours ?? 0) || 0),
        Math.max(0, Math.round(Number(ts?.missionAllowance ?? 0) || 0)),
        Math.max(0, Math.round(Number(ts?.bonus ?? 0) || 0)),
        Math.max(0, Math.round(Number(ts?.otherAllowances ?? 0) || 0)),
        Math.max(0, Math.round(Number(ts?.advancePayment ?? 0) || 0)),
        Math.max(0, Math.round(Number(ts?.otherDeductions ?? 0) || 0)),
        Math.max(0, Math.round(Number(ts?.enteredSalary ?? 0) || 0)),
      ],
    };
  });

  const totalsRow: Array<string | number> | null =
    rows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: `Timesheets_${periodKey}`,
    }
  );
}

export function downloadPayrollTimesheetsXlsx(
  employees: ReadonlyArray<Employee>,
  timesheets: ReadonlyArray<MonthlyTimesheet>,
  periodKey: string,
  defaultPeriodDays: number,
  filename: string
): void {
  const bytes = buildPayrollTimesheetsXlsx(
    employees,
    timesheets,
    periodKey,
    defaultPeriodDays
  );
  triggerXlsxDownload(bytes, filename);
}

function sanitizeExcelSheetName(rawName: string, fallback = 'Sheet1'): string {
  const cleaned = rawName
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
    .trim();
  return cleaned || fallback;
}

/**
 * Exports a single organizational Salary Tier / Row (e.g. تولید صدا, خبر, or a custom معاونت)
 * as an RTL OOXML (.xlsx) sheet for individual editing and per-row re-import.
 */
export function buildSingleSalaryTierXlsx(
  employees: ReadonlyArray<Employee>,
  tierLabel: string,
  amountsByEmpId: Record<string, number> = {},
  periodKey = ''
): Uint8Array {
  const cleanLabel = tierLabel.replace(/\s+/g, ' ').trim() || 'ردیف حقوق';
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'firstName', header: 'نام', format: 'text', summable: false },
    { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
    { key: 'workLocation', header: 'محل خدمت', format: 'text', summable: false },
    { key: 'employmentType', header: 'نوع قرارداد', format: 'text', summable: false },
    { key: 'tierTitle', header: 'ردیف حقوق', format: 'text', summable: false },
    {
      key: 'amount',
      header: `مبلغ (${cleanLabel})`,
      format: 'money',
      summable: true,
    },
  ];

  const activeEmployees = employees.filter((e) => e.isActive);
  const rows = activeEmployees.map((emp, idx) => {
    const { firstName, lastName } = resolveEmployeeNameParts(emp);
    const amount = Math.max(0, Math.round(Number(amountsByEmpId[emp.id]) || 0));
    return {
      employeeId: emp.id,
      cells: [
        idx + 1,
        toEnglishDigits((emp.personnelCode ?? '').trim()),
        firstName,
        lastName,
        (emp.workLocation ?? '').trim(),
        getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle),
        cleanLabel,
        amount,
      ],
    };
  });

  const totalsRow: Array<string | number> | null =
    rows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} کارمند`;
          if (idx === 6) return cleanLabel;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: sanitizeExcelSheetName(
        periodKey ? `${cleanLabel}-${periodKey}` : cleanLabel,
        'SalaryTier'
      ),
    }
  );
}

export function downloadSingleSalaryTierXlsx(
  employees: ReadonlyArray<Employee>,
  tierLabel: string,
  amountsByEmpId: Record<string, number>,
  filename: string,
  periodKey = ''
): void {
  const bytes = buildSingleSalaryTierXlsx(
    employees,
    tierLabel,
    amountsByEmpId,
    periodKey
  );
  triggerXlsxDownload(bytes, filename);
}

const LOAN_STATUS_EXPORT_LABELS: Record<Loan['status'], string> = {
  active: 'در حال بازپرداخت',
  paused: 'متوقف',
  settled: 'تسویه‌شده',
};

/**
 * Exports Loans & Deductions (مدیریت کسورات و وام کارمندان) in RTL OOXML (.xlsx) format.
 * When loans is empty, generates a pre-populated template containing active employees
 * so users can fill deduction rows in Excel and re-import them back cleanly.
 */
export function buildLoansDeductionsXlsx(
  loans: ReadonlyArray<Loan>,
  employees: ReadonlyArray<Employee>,
  periodKey = '1405-08'
): Uint8Array {
  const columns: ParametricTableData['columns'] = [
    { key: 'rowIndex', header: 'ردیف', format: 'number', summable: false },
    { key: 'personnelCode', header: 'کد پرسنلی', format: 'code', summable: false },
    { key: 'firstName', header: 'نام', format: 'text', summable: false },
    { key: 'lastName', header: 'نام خانوادگی', format: 'text', summable: false },
    { key: 'nationalId', header: 'کد ملی', format: 'code', summable: false },
    { key: 'workLocation', header: 'محل خدمت', format: 'text', summable: false },
    { key: 'title', header: 'عنوان وام / کسورات', format: 'text', summable: false },
    { key: 'totalAmount', header: 'مبلغ کل', format: 'money', summable: true },
    { key: 'monthlyInstallment', header: 'قسط ماهانه', format: 'money', summable: true },
    { key: 'remainingBalance', header: 'مانده بدهی', format: 'money', summable: true },
    { key: 'startPeriod', header: 'دوره شروع', format: 'text', summable: false },
    { key: 'status', header: 'وضعیت', format: 'text', summable: false },
  ];

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const hasLoans = loans.length > 0;

  const rows = hasLoans
    ? loans.map((loan, idx) => {
        const emp = empMap.get(loan.employeeId);
        const parts = emp
          ? resolveEmployeeNameParts(emp)
          : { firstName: 'کارمند', lastName: 'حذف‌شده' };
        return {
          employeeId: loan.employeeId,
          cells: [
            idx + 1,
            toEnglishDigits((emp?.personnelCode ?? '').trim()),
            parts.firstName,
            parts.lastName,
            toEnglishDigits((emp?.nationalId ?? '').trim()),
            (emp?.workLocation ?? '').trim(),
            loan.title,
            Math.max(0, Math.round(Number(loan.totalAmount) || 0)),
            Math.max(0, Math.round(Number(loan.monthlyInstallment) || 0)),
            Math.max(0, Math.round(Number(loan.remainingBalance) || 0)),
            toEnglishDigits(loan.startPeriod || periodKey),
            LOAN_STATUS_EXPORT_LABELS[loan.status] ?? 'در حال بازپرداخت',
          ],
        };
      })
    : employees
        .filter((e) => e.isActive)
        .map((emp, idx) => {
          const parts = resolveEmployeeNameParts(emp);
          return {
            employeeId: emp.id,
            cells: [
              idx + 1,
              toEnglishDigits((emp.personnelCode ?? '').trim()),
              parts.firstName,
              parts.lastName,
              toEnglishDigits((emp.nationalId ?? '').trim()),
              (emp.workLocation ?? '').trim(),
              'وام / کسورات',
              0,
              0,
              0,
              toEnglishDigits(periodKey),
              'در حال بازپرداخت',
            ],
          };
        });

  const totalsRow: Array<string | number> | null =
    rows.length > 0
      ? columns.map((col, idx) => {
          if (idx === 0) return 'جمع کل';
          if (idx === 1) return `${toPersianDigits(rows.length)} ردیف`;
          if (!col.summable) return '';
          return rows.reduce(
            (sum, r) =>
              sum + (typeof r.cells[idx] === 'number' ? (r.cells[idx] as number) : 0),
            0
          );
        })
      : null;

  return buildParametricXlsx(
    {
      columns,
      rows,
      totalsRow,
    },
    {
      sheetDirection: 'rtl',
      cellAlignment: 'right',
      includeHeaderRow: true,
      sheetName: sanitizeExcelSheetName(`Deductions_${periodKey}`, 'Deductions'),
    }
  );
}

export function downloadLoansDeductionsXlsx(
  loans: ReadonlyArray<Loan>,
  employees: ReadonlyArray<Employee>,
  filename: string,
  periodKey = '1405-08'
): void {
  const bytes = buildLoansDeductionsXlsx(loans, employees, periodKey);
  triggerXlsxDownload(bytes, filename);
}

