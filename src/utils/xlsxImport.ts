import type {
  Employee,
  EmployeeAllowanceFlags,
  EmploymentType,
  Gender,
  Loan,
  LoanStatus,
  ManualSalaryMode,
  ManualSalaryPayment,
  MaritalStatus,
  MonthlyTimesheet,
  OvertimeBaseMode,
  SalaryCalculationMode,
} from '../types/payroll';
import type { EmployeeExportFieldKey } from './xlsxExport';
import { resolveStrictTierIndexFromLocation } from './tierExtraction';
import {
  DEFAULT_ALLOWANCE_FLAGS,
  JALALI_MONTHS,
  SALARY_TIER_LABELS,
  type SalaryTierTuple,
  composeEmployeeFullName,
  createEmptyTimesheet,
  detectBankFromSheba,
  formatMoney,
  formatPeriodKey,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  normalizeAllowanceFlags,
  normalizeCustomTierAmounts,
  normalizeManualSalaries,
  resolveEmployeeContractBaseSalary,
  resolveEmployeeDecreeWorkDayRate,
  resolveEmployeeNameParts,
  resolveEmployeeSeniority,
  splitPersianFullName,
  sumCustomTierAmounts,
  sumManualSalaries,
  toEnglishDigits,
  toPersianDigits,
} from './payroll';

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function excelColLettersToIndex(colRef: string): number {
  let idx = 0;
  for (let i = 0; i < colRef.length; i += 1) {
    const code = colRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    }
  }
  return Math.max(0, idx - 1);
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy.buffer])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }
  // Fallback for Node.js environments lacking DecompressionStream
  const nodeZlib = await import('node:zlib');
  const out = nodeZlib.inflateRawSync(compressed);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

/**
 * Parses an OOXML .xlsx ZIP archive supporting both STORE (method 0) and DEFLATE (method 8)
 * entries via Central Directory headers (works even when Excel uses data descriptors).
 */
async function extractZipXmlEntries(
  zipBytes: Uint8Array
): Promise<Map<string, string>> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const files = new Map<string, string>();

  // Locate End of Central Directory (0x06054b50) from the end
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBytes.length - 65557);
  for (let i = zipBytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset >= 0) {
    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);

    for (let i = 0; i < totalEntries && cdOffset + 46 <= zipBytes.length; i += 1) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const compMethod = view.getUint16(cdOffset + 10, true);
      const compSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localHeaderOffset = view.getUint32(cdOffset + 42, true);

      const rawEntryName = decoder.decode(
        zipBytes.slice(cdOffset + 46, cdOffset + 46 + nameLen)
      );
      const entryName = rawEntryName
        .replace(/\0+$/, '')
        .replace(/\\/g, '/')
        .replace(/^\.?\//, '');
      cdOffset += 46 + nameLen + extraLen + commentLen;

      if (
        !entryName.toLowerCase().endsWith('.xml') &&
        !entryName.toLowerCase().endsWith('.rels')
      ) {
        continue;
      }

      if (localHeaderOffset + 30 <= zipBytes.length) {
        const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const compressed = zipBytes.slice(dataStart, dataStart + compSize);
        if (compMethod === 0) {
          files.set(entryName, decoder.decode(compressed));
        } else if (compMethod === 8) {
          const inflated = await inflateRawBytes(compressed);
          files.set(entryName, decoder.decode(inflated));
        }
      }
    }
    return files;
  }

  // Fallback linear local header scan if EOCD not found
  let offset = 0;
  while (offset + 30 <= zipBytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const compMethod = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder
      .decode(zipBytes.slice(offset + 30, offset + 30 + nameLen))
      .replace(/\0+$/, '')
      .replace(/\\/g, '/')
      .replace(/^\.?\//, '');
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressed = zipBytes.slice(dataStart, dataStart + compSize);
    if (compMethod === 0) {
      files.set(name, decoder.decode(compressed));
    } else if (compMethod === 8) {
      const inflated = await inflateRawBytes(compressed);
      files.set(name, decoder.decode(inflated));
    }
    offset = dataStart + compSize;
  }
  return files;
}

function getZipEntryIgnoreCase(
  files: ReadonlyMap<string, string>,
  targetPath: string
): string | undefined {
  const normalizedTarget = targetPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const exact = files.get(normalizedTarget);
  if (exact !== undefined) return exact;
  const lower = normalizedTarget.toLowerCase();
  for (const [k, v] of files.entries()) {
    if (k.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

function extractTextRunsFromXml(xmlFragment: string): string {
  const withoutPhonetic = xmlFragment
    .replace(
      /<(?:[a-zA-Z0-9_]+:)?rPh\b(?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*(?:\/>|>[\s\S]*?<\/(?:[a-zA-Z0-9_]+:)?rPh>)/g,
      ''
    )
    .replace(
      /<(?:[a-zA-Z0-9_]+:)?t\b(?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*\/>/g,
      ''
    );
  const tParts: string[] = [];
  const tRegex =
    /<(?:[a-zA-Z0-9_]+:)?t\b(?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?t>/g;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tRegex.exec(withoutPhonetic)) !== null) {
    tParts.push(decodeXmlEntities(tMatch[1]));
  }
  return tParts.join('');
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const strings: string[] = [];
  const siRegex =
    /<(?:[a-zA-Z0-9_]+:)?si\b(?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?si>)/g;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    if (match[1] === undefined) {
      strings.push('');
      continue;
    }
    strings.push(extractTextRunsFromXml(match[1]));
  }
  return strings;
}

function parseWorksheetXmlRows(
  sheetXml: string,
  sharedStrings: ReadonlyArray<string>
): string[][] {
  const rows: string[][] = [];
  const rowRegex =
    /<(?:[a-zA-Z0-9_]+:)?row\b(?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?row>)/g;
  let rowMatch: RegExpExecArray | null;
  let fallbackColIdx = 0;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1];
    if (!rowBody) continue;
    const rowCells: string[] = [];
    fallbackColIdx = 0;

    const cellRegex =
      /<(?:[a-zA-Z0-9_]+:)?c\b((?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] ?? '';
      const refMatch = attrs.match(/\br\s*=\s*["']([A-Z]+)\d+["']/i);
      const colIdx = refMatch
        ? excelColLettersToIndex(refMatch[1].toUpperCase())
        : fallbackColIdx;
      fallbackColIdx = colIdx + 1;

      const typeMatch = attrs.match(/\bt\s*=\s*["']([^"']+)["']/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let valueText = '';
      if (cellType === 'inlineStr') {
        valueText = extractTextRunsFromXml(inner);
      } else if (cellType === 's') {
        const vMatch = inner.match(
          /<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?v>/
        );
        const sIdx = vMatch ? Number(vMatch[1].trim()) : -1;
        valueText = Number.isInteger(sIdx) ? sharedStrings[sIdx] ?? '' : '';
      } else {
        const vMatch = inner.match(
          /<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?v>/
        );
        if (vMatch) {
          valueText = decodeXmlEntities(vMatch[1]);
        } else {
          valueText = extractTextRunsFromXml(inner);
        }
      }

      while (rowCells.length <= colIdx) {
        rowCells.push('');
      }
      rowCells[colIdx] = valueText.replace(/^\uFEFF/, '').trim();
    }

    if (rowCells.some((c) => c !== '')) {
      rows.push(rowCells);
    }
  }

  return rows;
}

export async function parseXlsxWorkbookRows(
  bytes: Uint8Array
): Promise<string[][]> {
  const files = await extractZipXmlEntries(bytes);
  const sharedStrings = parseSharedStrings(
    getZipEntryIgnoreCase(files, 'xl/sharedStrings.xml')
  );

  // Build ordered worksheet candidates from workbook.xml + rels, plus sheet*.xml fallback
  const candidateSheets: string[] = [];
  const workbookRelsXml = getZipEntryIgnoreCase(
    files,
    'xl/_rels/workbook.xml.rels'
  );
  const relMap = new Map<string, string>();
  if (workbookRelsXml) {
    const relRegex = /<Relationship\b([^>]+)\/?\s*>/gi;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = relRegex.exec(workbookRelsXml)) !== null) {
      const attrs = relMatch[1];
      const idM = attrs.match(/\bId\s*=\s*["']([^"']+)["']/i);
      const targetM = attrs.match(/\bTarget\s*=\s*["']([^"']+)["']/i);
      if (idM && targetM) {
        const rawTarget = targetM[1]
          .replace(/\\/g, '/')
          .replace(/^\/+/, '')
          .replace(/^(\.\.\/)+/, '')
          .replace(/^\.\//, '');
        const resolved = rawTarget.toLowerCase().startsWith('xl/')
          ? rawTarget
          : `xl/${rawTarget}`;
        relMap.set(idM[1], resolved);
      }
    }
  }

  const workbookXml = getZipEntryIgnoreCase(files, 'xl/workbook.xml');
  if (workbookXml) {
    const sheetTagRegex = /<(?:[a-zA-Z0-9_]+:)?sheet\b([^>]+)\/?\s*>/gi;
    let sheetMatch: RegExpExecArray | null;
    while ((sheetMatch = sheetTagRegex.exec(workbookXml)) !== null) {
      const attrs = sheetMatch[1];
      const rIdM = attrs.match(/\b(?:[a-zA-Z0-9_]+:)?id\s*=\s*["']([^"']+)["']/i);
      const target = rIdM ? relMap.get(rIdM[1]) : undefined;
      if (target) {
        const xml = getZipEntryIgnoreCase(files, target);
        if (xml) candidateSheets.push(xml);
      }
    }
  }

  const sheet1 = getZipEntryIgnoreCase(files, 'xl/worksheets/sheet1.xml');
  if (sheet1 && !candidateSheets.includes(sheet1)) {
    candidateSheets.unshift(sheet1);
  }
  for (const [k, v] of Array.from(files.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const cleanKey = k.replace(/\\/g, '/').toLowerCase();
    if (
      cleanKey.startsWith('xl/worksheets/sheet') &&
      cleanKey.endsWith('.xml') &&
      !candidateSheets.includes(v)
    ) {
      candidateSheets.push(v);
    }
  }

  if (candidateSheets.length === 0) {
    throw new Error('فایل اکسل فاقد کاربرگ معتبر است.');
  }

  let firstNonEmptyRows: string[][] | null = null;
  for (const xml of candidateSheets) {
    const parsedRows = parseWorksheetXmlRows(xml, sharedStrings);
    if (parsedRows.length >= 2) {
      return parsedRows;
    }
    if (parsedRows.length > 0 && !firstNonEmptyRows) {
      firstNonEmptyRows = parsedRows;
    }
  }

  return firstNonEmptyRows ?? [];
}

function detectCsvDelimiter(cleaned: string): string {
  const sampleLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);
  const firstLine = sampleLines[0] ?? '';
  if (firstLine.includes('\t') && !firstLine.includes(',')) return '\t';
  const countOutsideQuotes = (line: string, sep: string) => {
    let count = 0;
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === sep) count += 1;
    }
    return count;
  };
  const semiCount = sampleLines.reduce(
    (s, l) => s + countOutsideQuotes(l, ';'),
    0
  );
  const commaCount = sampleLines.reduce(
    (s, l) => s + countOutsideQuotes(l, ','),
    0
  );
  if (semiCount > commaCount && semiCount > 0) return ';';
  return ',';
}

export function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  const delimiter = detectCsvDelimiter(cleaned);

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(current.trim());
      current = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && cleaned[i + 1] === '\n') {
        i += 1;
      }
      row.push(current.trim());
      if (row.some((c) => c !== '')) {
        rows.push(row);
      }
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((c) => c !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

function parseSpreadsheetMlRows(xmlText: string): string[][] {
  const rows: string[][] = [];
  const rowRegex =
    /<(?:[a-zA-Z0-9_]+:)?Row\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?Row>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(xmlText)) !== null) {
    const cells: string[] = [];
    const cellRegex =
      /<(?:[a-zA-Z0-9_]+:)?Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?Cell>)/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1] ?? '';
      const body = cellMatch[2] ?? '';
      const idxM = attrs.match(/\b(?:[a-zA-Z0-9_]+:)?Index\s*=\s*["'](\d+)["']/i);
      const targetIdx = idxM ? Math.max(0, Number(idxM[1]) - 1) : cells.length;
      while (cells.length < targetIdx) cells.push('');
      const dataM = body.match(
        /<(?:[a-zA-Z0-9_]+:)?Data\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?Data>/i
      );
      const val = dataM
        ? decodeXmlEntities(dataM[1].replace(/<[^>]+>/g, ''))
        : decodeXmlEntities(body.replace(/<[^>]+>/g, ''));
      cells.push(val.trim());
    }
    if (cells.some((c) => c !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}

function parseHtmlTableRows(html: string): string[][] {
  const rows: string[][] = [];
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const cells: string[] = [];
    const tdRegex = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(trMatch[1])) !== null) {
      const text = decodeXmlEntities(tdMatch[1].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      cells.push(text);
    }
    if (cells.some((c) => c !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}

function decodeSpreadsheetTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      // Convert UTF-16BE to UTF-16LE buffer for environments without 'utf-16be'
      const body = bytes.subarray(2);
      const swapped = new Uint8Array(body.length - (body.length % 2));
      for (let i = 0; i + 1 < body.length; i += 2) {
        swapped[i] = body[i + 1];
        swapped[i + 1] = body[i];
      }
      return new TextDecoder('utf-16le').decode(swapped);
    }
    if (
      bytes.length >= 3 &&
      bytes[0] === 0xef &&
      bytes[1] === 0xbb &&
      bytes[2] === 0xbf
    ) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export async function parseSpreadsheetFile(file: File): Promise<string[][]> {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    lowerName.endsWith('.txt')
  ) {
    const text = decodeSpreadsheetTextBytes(bytes);
    return parseCsvRows(text);
  }

  // Check PK zip signature (0x50 0x4B) for true OOXML .xlsx
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return parseXlsxWorkbookRows(bytes);
  }

  // Detect legacy binary Excel 97-2003 OLE2 compound file (.xls)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      'فایل انتخاب‌شده با فرمت قدیمی .xls (اکسل ۹۷-۲۰۰۳) است. لطفاً فایل را در اکسل با فرمت .xlsx یا .csv ذخیره کرده و دوباره وارد نمایید.'
    );
  }

  // Support SpreadsheetML XML .xls, HTML-exported .xls tables, or misnamed CSV/TSV
  const text = decodeSpreadsheetTextBytes(bytes);
  if (/<Workbook\b/i.test(text) && /<Row\b/i.test(text)) {
    const xmlRows = parseSpreadsheetMlRows(text);
    if (xmlRows.length > 0) return xmlRows;
  }
  if (/<table\b/i.test(text) && /<tr\b/i.test(text)) {
    const htmlRows = parseHtmlTableRows(text);
    if (htmlRows.length > 0) return htmlRows;
  }
  return parseCsvRows(text);
}

export function parseExcelNumber(raw: string | undefined): number {
  if (!raw) return 0;
  const trimmed = toEnglishDigits(raw)
    .replace(/[\u00a0\u061c\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/٫/g, '.')
    .replace(/[٬،]/g, ',')
    .trim();
  if (!trimmed || /^[\-—_.\s+()]+$/.test(trimmed)) return 0;

  // Strip Persian/Arabic/English currency tokens and labels
  const withoutCurrency = trimmed
    .replace(/ر\.?\s*ی\.?\s*ا\.?\s*ل/g, ' ')
    .replace(/تومان|تومن|ریال|toman|tomans|rial|rials|irr|irt/gi, ' ')
    .trim();
  if (!withoutCurrency || /^[\-—_.\s+()]+$/.test(withoutCurrency)) return 0;

  // Preserve scientific notation such as 1.5e7 or 1.8E+7
  const sciCandidate = withoutCurrency.replace(/[,\s]/g, '');
  if (/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(sciCandidate)) {
    const sciVal = Number(sciCandidate);
    return Number.isFinite(sciVal) ? Math.max(0, Math.round(sciVal)) : 0;
  }

  // Respect explicitly negative standalone numbers (clamped to 0)
  if (/^-\s*[\d,.\s/]+$/.test(withoutCurrency)) {
    return 0;
  }

  // Collapse dot- or slash-separated thousand groups (e.g. 15.000.000 or 15/000/000)
  let normalized = withoutCurrency
    .replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (m) => m.replace(/\./g, ''))
    .replace(/\b\d{1,3}(?:\/\d{3})+\b/g, (m) => m.replace(/\//g, ''));

  // Merge comma/space/underscore thousand separators inside numeric runs
  let prev = '';
  while (prev !== normalized) {
    prev = normalized;
    normalized = normalized.replace(/(\d)[,_\s]+(\d)/g, '$1$2');
  }

  // Extract numeric value, stripping any remaining descriptive words/symbols
  const cleanDirect = normalized.replace(/[()]/g, '').trim();
  if (/^[+]?\d+(?:\.\d+)?$/.test(cleanDirect)) {
    const parsed = Number(cleanDirect);
    return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
  }

  const numberMatches = normalized.match(/\d+(?:\.\d+)?/g);
  if (!numberMatches || numberMatches.length === 0) return 0;
  if (numberMatches.length === 1) {
    const parsed = Number(numberMatches[0]);
    return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
  }

  // If multiple numbers appear alongside stray digits (e.g. "ردیف 2 مبلغ 15000000 ریال"), take the primary monetary value
  let best = 0;
  for (const token of numberMatches) {
    const parsed = Number(token);
    if (Number.isFinite(parsed)) {
      const rounded = Math.max(0, Math.round(parsed));
      if (rounded > best) best = rounded;
    }
  }
  return best;
}

function looksMoneyOrNumberCell(cell: string | undefined): boolean {
  if (!cell) return false;
  const eng = toEnglishDigits(cell)
    .replace(/[\u00a0\u061c\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim();
  if (!eng) return false;
  // Exclude compound sub-codes such as "1003-1"
  if (/^\d+(?:-\d+)+$/.test(eng)) return false;
  const numericVal = parseExcelNumber(eng);
  if (numericVal <= 0) return false;
  const stripped = eng
    .replace(/ر\.?\s*ی\.?\s*ا\.?\s*ل/g, ' ')
    .replace(
      /تومان|تومن|ریال|toman|tomans|rial|rials|irr|irt|مبلغ|حقوق|پرداختی|خالص|جمع|کل|واریزی/gi,
      ' '
    )
    .replace(/[\d,٬،٫._/+\-()\s:]+/g, '')
    .trim();
  return stripped.length === 0;
}

function sanitizeCellText(raw: string | undefined): string {
  const t = (raw ?? '').replace(/\u00a0/g, ' ').trim();
  if (!t || t === '—' || t === '--' || t === '---') return '';
  return t;
}

export function parseExcelOvertimeHours(raw: string | undefined): {
  hours: number;
  isExplicitHourFormat: boolean;
  hasValue: boolean;
} {
  const sanitized = sanitizeCellText(raw);
  if (!sanitized) {
    return { hours: 0, isExplicitHourFormat: false, hasValue: false };
  }

  const eng = toEnglishDigits(sanitized)
    .replace(/[\u00a0\u061c\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/٫/g, '.')
    .replace(/\s+/g, ' ')
    .trim();

  if (!eng || /^[\-—_.\s+()]+$/.test(eng)) {
    return { hours: 0, isExplicitHourFormat: false, hasValue: false };
  }

  // Negative standalone hours clamp to 0
  if (/^-\s*[\d,٬،./:\s]+$/.test(eng)) {
    return { hours: 0, isExplicitHourFormat: false, hasValue: true };
  }

  const hasCurrencyWord =
    /تومان|تومن|ریال|toman|tomans|rial|rials|irr|irt/i.test(eng);

  // 1) Clock duration format e.g. "12:30", "10:15:00", "0:45"
  const clockMatch = eng.match(
    /^(\d{1,3})\s*:\s*([0-5]?\d)(?:\s*:\s*([0-5]?\d))?(?:\s*(?:ساعت|h|hr|hrs|hour|hours))?$/i
  );
  if (clockMatch && !hasCurrencyWord) {
    const h = Number(clockMatch[1]) || 0;
    const m = Number(clockMatch[2]) || 0;
    const s = Number(clockMatch[3] ?? 0) || 0;
    const total = Math.round((h + m / 60 + s / 3600) * 100) / 100;
    return { hours: Math.max(0, total), isExplicitHourFormat: true, hasValue: true };
  }

  // 2) Explicit Persian/English hour or minute expressions e.g. "10 ساعت و 30 دقیقه", "12.5 ساعت", "45 دقیقه"
  const normalizeSmallDecimal = (token: string): number => {
    const clean = token.replace(/[٬،,]/g, '.').replace(/\//g, '.');
    const num = Number(clean);
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  };

  if (!hasCurrencyWord && /(ساعت|دقیقه|\bhrs?\b|\bhours?\b|\bh\b)/i.test(eng)) {
    const hourPart = eng.match(
      /(\d+(?:[.,٬،/]\d+)?)\s*(?:ساعت|hours?|hrs?|h\b)/i
    );
    const minPart = eng.match(/(\d+(?:[.,٬،/]\d+)?)\s*(?:دقیقه|mins?|minutes?)/i);
    if (hourPart || minPart) {
      const hVal = hourPart ? normalizeSmallDecimal(hourPart[1]) : 0;
      const mVal = minPart ? normalizeSmallDecimal(minPart[1]) : 0;
      const total = Math.round((hVal + mVal / 60) * 100) / 100;
      return {
        hours: Math.max(0, total),
        isExplicitHourFormat: true,
        hasValue: true,
      };
    }
  }

  // 3) Decimal or integer values such as "12.5", "12,5", "12/5", "18"
  // Keep comma/slash as decimal separator only when fractional part is 1-2 digits (e.g. 12,5 or 12/25),
  // whereas 3-digit comma groups like "1,200" remain thousands-grouped numbers.
  let numText = eng
    .replace(/ر\.?\s*ی\.?\s*ا\.?\s*ل/g, ' ')
    .replace(/تومان|تومن|ریال|toman|tomans|rial|rials|irr|irt/gi, ' ')
    .trim();

  if (/^\d{1,3}[,٬،/]\d{1,2}$/.test(numText)) {
    numText = numText.replace(/[,٬،/]/g, '.');
  } else {
    numText = numText
      .replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (m) => m.replace(/\./g, ''))
      .replace(/\b\d{1,3}(?:\/\d{3})+\b/g, (m) => m.replace(/\//g, ''))
      .replace(/[٬،,]/g, '');
  }

  const numMatch = numText.match(/\d+(?:\.\d+)?/);
  if (!numMatch) {
    return { hours: 0, isExplicitHourFormat: false, hasValue: false };
  }
  const parsed = Number(numMatch[0]);
  if (!Number.isFinite(parsed)) {
    return { hours: 0, isExplicitHourFormat: false, hasValue: false };
  }
  return {
    hours: Math.max(0, Math.round(parsed * 100) / 100),
    isExplicitHourFormat: false,
    hasValue: true,
  };
}

function looksExplicitOvertimeHoursCell(raw: string | undefined): boolean {
  const parsed = parseExcelOvertimeHours(raw);
  return parsed.hasValue && parsed.isExplicitHourFormat && parsed.hours > 0;
}

function isOvertimeHoursHeader(h: string): boolean {
  const matchesOt =
    h.includes('اضافه کار') ||
    h.includes('اضافه کاری') ||
    h.includes('ساعت اضافه') ||
    h.includes('ساعات اضافه') ||
    h.includes('ساعت اضاف') ||
    h.includes('کارکرد اضافه') ||
    h === 'overtime' ||
    h.includes('overtime') ||
    h === 'ot' ||
    h.includes('ot hour');
  if (!matchesOt) return false;
  return (
    !h.includes('مبنای') &&
    !h.includes('شامل') &&
    !h.includes('ضریب') &&
    !h.includes('شیفت') &&
    !h.includes('سهم کارفرما') &&
    !h.includes('کارفرما') &&
    !h.includes('تعطیل') &&
    !h.includes('شب')
  );
}

function isOvertimeAmountHeader(h: string): boolean {
  const matchesOt =
    h.includes('اضافه کار') ||
    h.includes('اضافه کاری') ||
    h.includes('overtime');
  if (!matchesOt) return false;
  const hasMoneyHint =
    h.includes('مبلغ') ||
    h.includes('پرداختی') ||
    h.includes('رقم') ||
    h.includes('ریال') ||
    h.includes('تومان') ||
    h.includes('تومن') ||
    h.includes('حق الزحمه');
  return (
    hasMoneyHint &&
    !h.includes('ساعت') &&
    !h.includes('مبنای') &&
    !h.includes('شامل') &&
    !h.includes('ضریب')
  );
}

function isAnyOvertimeHeader(h: string): boolean {
  return (
    h.includes('اضافه کار') ||
    h.includes('اضافه کاری') ||
    h.includes('ساعت اضافه') ||
    h.includes('ساعات اضافه') ||
    h.includes('ساعت اضاف') ||
    h.includes('overtime') ||
    h === 'ot' ||
    h.includes('ot hour')
  );
}

function normalizeHeaderText(raw: string): string {
  return toEnglishDigits(raw)
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/[أإٱ]/g, 'ا')
    .replace(/ـ/g, '')
    .replace(/\u200c/g, ' ')
    .replace(/[\u200e\u200f\ufeff\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizePersonNameKey(raw: string): string {
  return normalizeHeaderText(raw)
    .replace(/ئ/g, 'ی')
    .replace(/آ/g, 'ا')
    .replace(
      /^(?:سرکار\s+خانم|جناب\s+اقای|جناب\s+آقای|خانم|اقای|آقای|دکتر|مهندس)\s+/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function compactPersianNameKey(raw: string): string {
  return normalizePersonNameKey(raw).replace(/\s+/g, '');
}

/**
 * Scans the top few non-empty rows to find which row contains column headers
 * (skips merged banner/title rows if present at the top of an exported spreadsheet).
 */
function detectHeaderRowIndex(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  scoreHeaderRow: (normCells: string[], rawCells: ReadonlyArray<string>) => number,
  maxScanRows = 15
): number {
  let bestIdx = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, maxScanRows);
  for (let i = 0; i < limit; i += 1) {
    const rawCells = rows[i];
    if (!rawCells || rawCells.every((c) => !c.trim())) continue;
    const normCells = rawCells.map((c) => normalizeHeaderText(c));
    const score = scoreHeaderRow(normCells, rawCells);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore >= 2 ? bestIdx : 0;
}

function parseSalaryModeText(raw: string | undefined): SalaryCalculationMode | null {
  if (!raw) return null;
  const text = normalizeHeaderText(raw);
  if (text.includes('دستی') || text.includes('توافقی')) return 'manual';
  if (text.includes('ثابت')) return 'fixed';
  if (text.includes('تقسیم') || text.includes('روزانه') || text.includes('پایه')) {
    return 'daily-divided';
  }
  return null;
}

export interface TierImportIssue {
  rowNumber: number;
  location: string;
  rawName: string;
  rawAmountText: string;
  reason: string;
}

export interface TierImportResult {
  updatedEmployees: Employee[];
  matchedEmployeeCount: number;
  skippedRowsCount: number;
  totalAmount?: number;
  formatDetected: 'table-8-tiers' | 'three-column';
  issues?: TierImportIssue[];
}

function isContractLabelForUnitFallback(raw: string): boolean {
  const norm = normalizeHeaderText(raw);
  if (!norm) return true;
  return (
    norm === 'رسمی' ||
    norm === 'رسمی شاغل' ||
    norm === 'رسمی (شاغل)' ||
    norm === 'شاغل' ||
    norm === 'بازنشسته' ||
    norm === 'ماده 28' ||
    norm === 'ماده ۲۸' ||
    norm === 'ماده 38' ||
    norm === 'ماده ۳۸' ||
    norm === 'شرکتی سروش' ||
    norm === 'سایر' ||
    norm === 'سایر (دستی)'
  );
}

function findPrioritizedUnitColumnIndices(
  normHeaders: ReadonlyArray<string>
): number[] {
  const buckets: number[][] = [[], [], [], [], []];
  normHeaders.forEach((h, idx) => {
    if (!h) return;
    if (h === 'محل خدمت' || h === 'حوزه') {
      buckets[0].push(idx);
    } else if (
      (h.includes('محل خدمت') && !h.includes('استان')) ||
      h.includes('حوزه') ||
      h.includes('محل کار') ||
      h.includes('محل اشتغال') ||
      h === 'شعبه' ||
      h.includes('شعبه')
    ) {
      buckets[1].push(idx);
    } else if (
      h.includes('دپارتمان') ||
      h.includes('معاونت') ||
      h === 'بخش' ||
      h === 'واحد' ||
      h.includes('بخش / واحد') ||
      h.includes('واحد سازمانی') ||
      h.includes('پروژه')
    ) {
      buckets[2].push(idx);
    } else if (h.includes('استان محل خدمت')) {
      buckets[3].push(idx);
    } else if (h.includes('نوع استخدام')) {
      buckets[4].push(idx);
    }
  });
  return buckets.flat();
}

const TIER_HEADER_ALIASES: ReadonlyArray<ReadonlyArray<string>> = [
  ['تولید صدا', 'تولید سیما'],
  ['تامین پخش صدا', 'تامین و پخش صدا'],
  ['تعمیر و پخش سیما', 'تامین و پخش سیما', 'تعمیر پخش سیما'],
  ['تولید سیما جیم'],
  ['متمرکز و پاداش', 'متمرکز پاداش'],
  ['تولید سیمادار', 'تولید سیما دال'],
  ['خبر'],
  ['فضای مجازی'],
];

function cleanUnitCellValue(raw: string | undefined): string {
  const trimmed = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  if (/^[-–—_.]+$/.test(trimmed)) return '';
  return trimmed;
}

function extractUnitTypeFromRow(
  row: ReadonlyArray<string>,
  normHeaders: ReadonlyArray<string>,
  candidateCols: ReadonlyArray<number>
): string {
  for (const colIdx of candidateCols) {
    if (colIdx < 0) continue;
    const val = cleanUnitCellValue(row[colIdx]);
    if (!val) continue;
    const headerNorm = normHeaders[colIdx] ?? '';
    if (
      headerNorm.includes('نوع استخدام') &&
      isContractLabelForUnitFallback(val)
    ) {
      continue;
    }
    return val;
  }
  return '';
}

/**
 * Imports manual 8-tier salary data from parsed spreadsheet rows back into employees.
 * Supports:
 * 1. Table-format .xlsx / .csv exported by buildSalaryTiersTableXlsx (matching header names or exact column positions)
 * 2. 3-column accounting format (کد / کد-۱ | نام - عنوان ردیف | مبلغ)
 */
export function importManualTiersFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  options?: { mergeExistingDepartments?: boolean }
): TierImportResult {
  if (rows.length === 0) {
    return {
      updatedEmployees: [...employees],
      matchedEmployeeCount: 0,
      skippedRowsCount: 0,
      formatDetected: 'table-8-tiers',
    };
  }

  const byCode = new Map<string, Employee>();
  const byName = new Map<string, Employee>();
  const byCompactName = new Map<string, Employee>();
  const orderedEmployees = [...employees].sort(
    (a, b) => Number(a.isActive) - Number(b.isActive)
  );
  for (const emp of orderedEmployees) {
    const codeKey = toEnglishDigits(emp.personnelCode.trim()).toLowerCase();
    if (codeKey) {
      byCode.set(codeKey, emp);
    }
    const normFull = normalizePersonNameKey(emp.fullName);
    if (normFull) {
      byName.set(normFull, emp);
    }
    const compactFull = compactPersianNameKey(emp.fullName);
    if (compactFull) {
      byCompactName.set(compactFull, emp);
    }
  }

  const normalizedTierLabels = SALARY_TIER_LABELS.map((l) => normalizeHeaderText(l));
  const normalizedTierAliasGroups = TIER_HEADER_ALIASES.map((group) =>
    group.map((l) => normalizeHeaderText(l))
  );

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h.includes('کد پرسنلی') || h.includes('شماره کارمندی') || h === 'کد')) score += 2;
    if (normCells.some((h) => h.includes('نام و نام خانوادگی') || h === 'نام' || h === 'نام خانوادگی')) score += 2;
    for (const grp of normalizedTierAliasGroups) {
      if (normCells.some((h) => grp.some((lbl) => h === lbl || h.includes(lbl)))) score += 1;
    }
    if (normCells.some((h) => h.includes('مبلغ') || h === 'جمع کل')) score += 1;
    if (normCells.some((h) => h === 'حوزه' || h.includes('حوزه'))) score += 1;
    return score;
  });

  const headerRow = rows[headerRowIdx];
  const firstRowNorm = headerRow.map((c) => normalizeHeaderText(c));
  const tierColIndices = normalizedTierAliasGroups.map((aliases) =>
    firstRowNorm.findIndex((h) =>
      aliases.some((lbl) => h === lbl || h.includes(lbl))
    )
  );
  const codeColIdx = firstRowNorm.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی')
  );
  const firstNameColIdx = firstRowNorm.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameColIdx = firstRowNorm.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'فامیلی'
  );
  const nameColIdx = firstRowNorm.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameColIdx < 0 && lastNameColIdx < 0 && h === 'نام')
  );
  const amountColIdx = firstRowNorm.findIndex(
    (h) =>
      h === 'مبلغ' ||
      h === 'ریال' ||
      h === 'تومان' ||
      h === 'تومن' ||
      h.includes('مبلغ حقوق') ||
      h.includes('مبلغ کل') ||
      h.includes('مبلغ') ||
      h.includes('حق الزحمه') ||
      h.includes('پرداختی')
  );
  const modeColIdx = firstRowNorm.findIndex((h) => h.includes('روش محاسبه'));

  const totalColIdx = firstRowNorm.findIndex(
    (h) =>
      h.includes('جمع کل') ||
      h === 'مجموع' ||
      h === 'جمع' ||
      (h.startsWith('جمع') && !h.includes('تعداد'))
  );
  const contractColIdx = firstRowNorm.findIndex(
    (h) => h.includes('قرارداد')
  );

  const matchedTierCount = tierColIndices.filter((idx) => idx >= 0).length;
  const matchedAnyTierHeader = matchedTierCount > 0;
  const unitColCandidates = !matchedAnyTierHeader
    ? findPrioritizedUnitColumnIndices(firstRowNorm)
    : [];
  const unitColIdx = unitColCandidates[0] ?? -1;

  // Any extra numeric/unit columns not matching metadata/standard tiers/total are custom معاونت/واحد columns
  const nonTierMetaHeaderCols = new Set<number>(
    firstRowNorm
      .map((h, idx) =>
        h === 'ردیف' ||
        h === 'شماره ردیف' ||
        h === 'دپارتمان' ||
        h.includes('دپارتمان') ||
        h === 'محل خدمت' ||
        h.includes('محل خدمت') ||
        h === 'استان محل خدمت' ||
        h === 'کد ملی' ||
        h.includes('کد ملی')
          ? idx
          : -1
      )
      .filter((idx) => idx >= 0)
  );
  const knownMetaCols = new Set<number>(
    [
      codeColIdx,
      firstNameColIdx,
      lastNameColIdx,
      nameColIdx,
      amountColIdx,
      unitColIdx,
      modeColIdx,
      contractColIdx,
      totalColIdx,
      ...tierColIndices,
      ...nonTierMetaHeaderCols,
    ].filter((idx) => idx >= 0)
  );
  const customColEntries: Array<{ colIdx: number; label: string }> = [];
  if (matchedTierCount >= 3) {
    headerRow.forEach((rawHeader, idx) => {
      const trimmed = rawHeader.replace(/\s+/g, ' ').trim();
      if (!trimmed || knownMetaCols.has(idx)) return;
      customColEntries.push({ colIdx: idx, label: trimmed });
    });
  }

  const unifiedAmountColIdx =
    amountColIdx >= 0 ? amountColIdx : !matchedAnyTierHeader ? totalColIdx : -1;
  const recognizedTierHeaderCount = [
    codeColIdx,
    firstNameColIdx,
    lastNameColIdx,
    nameColIdx,
    amountColIdx,
    unitColIdx,
    totalColIdx,
    modeColIdx,
    contractColIdx,
  ].filter((idx) => idx >= 0).length;
  const firstRowHasMoneyData =
    recognizedTierHeaderCount < 2 &&
    rows[headerRowIdx].some(
      (c) => looksMoneyOrNumberCell(c) && parseExcelNumber(c) >= 1000
    );
  const looksNumericCellTier = (cell: string | undefined): boolean => {
    const cleaned = toEnglishDigits((cell ?? '').trim()).replace(/[,٬،\s]/g, '');
    return /^\d+$/.test(cleaned);
  };
  const getEffectiveLen = (r: ReadonlyArray<string>): number => {
    let len = r.length;
    while (len > 0 && !(r[len - 1] ?? '').trim()) {
      len -= 1;
    }
    return len;
  };
  const headerlessRow0 = rows[0] ?? [];
  const headerlessRow0Len = getEffectiveLen(headerlessRow0);
  const isHeaderlessFourColUnified =
    !matchedAnyTierHeader &&
    (firstRowHasMoneyData || recognizedTierHeaderCount === 0) &&
    headerlessRow0Len >= 3 &&
    headerlessRow0Len <= 4 &&
    looksNumericCellTier(headerlessRow0[0]) &&
    !byCode.has(toEnglishDigits((headerlessRow0[0] ?? '').trim()).toLowerCase()) &&
    Boolean((headerlessRow0[1] ?? '').trim()) &&
    !looksMoneyOrNumberCell(headerlessRow0[1]) &&
    looksMoneyOrNumberCell(headerlessRow0[2]);

  const hasAnyNameCol =
    firstNameColIdx >= 0 || lastNameColIdx >= 0 || nameColIdx >= 0;
  const isUnifiedManualAmountSheet =
    !matchedAnyTierHeader &&
    ((unifiedAmountColIdx >= 0 && hasAnyNameCol) || isHeaderlessFourColUnified);
  const isTableFormat =
    matchedTierCount >= 3 ||
    (headerRow.length >= 4 &&
      (matchedAnyTierHeader || contractColIdx >= 0) &&
      (codeColIdx >= 0 || hasAnyNameCol)) ||
    (headerRow.length >= 10 && (codeColIdx >= 0 || hasAnyNameCol));

  const tierUpdates = new Map<
    string,
    {
      tiers: SalaryTierTuple;
      customTierAmounts: Record<string, number>;
      mode?: SalaryCalculationMode;
      contract?: { employmentType: EmploymentType; customContractTitle?: string };
    }
  >();
  let skippedRowsCount = 0;
  const issues: TierImportIssue[] = [];
  const unifiedLookup = buildEmployeeLookup(employees);

  if (isUnifiedManualAmountSheet) {
    const startUnifiedRow = isHeaderlessFourColUnified ? 0 : headerRowIdx + 1;
    const effNameCol = isHeaderlessFourColUnified ? 1 : nameColIdx;
    const effAmountCol = isHeaderlessFourColUnified ? 2 : unifiedAmountColIdx;
    const effUnitCol = isHeaderlessFourColUnified ? 3 : unitColIdx;
    let importedFileAmountTotal = 0;
    for (let r = startUnifiedRow; r < rows.length; r += 1) {
      const row = rows[r];
      if (!row || row.every((c) => !c.trim())) continue;
      const rawCode =
        !isHeaderlessFourColUnified && codeColIdx >= 0
          ? toEnglishDigits((row[codeColIdx] ?? '').trim()).toLowerCase()
          : '';
      const fn =
        !isHeaderlessFourColUnified && firstNameColIdx >= 0
          ? (row[firstNameColIdx] ?? '').trim()
          : '';
      const ln =
        !isHeaderlessFourColUnified && lastNameColIdx >= 0
          ? (row[lastNameColIdx] ?? '').trim()
          : '';
      const rawName =
        !isHeaderlessFourColUnified &&
        firstNameColIdx >= 0 &&
        lastNameColIdx >= 0 &&
        firstNameColIdx !== lastNameColIdx
          ? `${fn} ${ln}`.trim()
          : effNameCol >= 0
            ? (row[effNameCol] ?? '').trim()
            : ln || fn;
      if (
        rawCode.startsWith('جمع') ||
        normalizeHeaderText(rawName).startsWith('جمع کل') ||
        normalizeHeaderText(row[0] ?? '').startsWith('جمع کل')
      ) {
        continue;
      }
      const evalRes = findEmployeeMatchWithConfidence(
        employees,
        unifiedLookup,
        rawCode,
        '',
        rawName,
        ln,
        '',
        fn && ln ? `${ln} ${fn}`.trim() : '',
        fn
      );
      const emp = evalRes.employee;
      const rawAmountCell = (row[effAmountCol] ?? '').trim();
      const amount = parseExcelNumber(row[effAmountCol]);
      const excelRowNum = r + 1;
      if (!emp) {
        skippedRowsCount += 1;
        issues.push({
          rowNumber: excelRowNum,
          location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
          rawName: rawName || rawCode || 'خالی',
          rawAmountText: rawAmountCell || 'خالی',
          reason:
            evalRes.status === 'close-candidates' && evalRes.candidates.length > 0
              ? `نام «${rawName}» با چند اسم در سامانه شباهت نزدیک دارد (${evalRes.candidates
                  .slice(0, 3)
                  .map((c) => c.fullName)
                  .join('، ')}).`
              : `کارمند «${rawName || rawCode || 'خالی'}» در فهرست پرسنل سامانه یافت نشد.`,
        });
        continue;
      }
      if (amount <= 0) {
        skippedRowsCount += 1;
        issues.push({
          rowNumber: excelRowNum,
          location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
          rawName: emp.fullName,
          rawAmountText: rawAmountCell || 'خالی',
          reason: `مقدار مبلغ برای «${emp.fullName}» صفر، خالی یا نامعتبر است («${rawAmountCell || 'خالی'}»).`,
        });
        continue;
      }
      const rawUnit = isHeaderlessFourColUnified
        ? effUnitCol >= 0
          ? (row[effUnitCol] ?? '').trim()
          : ''
        : extractUnitTypeFromRow(row, firstRowNorm, unitColCandidates);
      const effectiveUnit =
        rawUnit || (emp.workLocation || emp.department || '').trim();
      const strictTierIdx = effectiveUnit
        ? resolveStrictTierIndexFromLocation(effectiveUnit)
        : null;
      const prevUpd =
        tierUpdates.get(emp.id) ??
        (options?.mergeExistingDepartments
          ? {
              tiers: normalizeManualSalaries(
                emp.manualSalaries,
                emp.baseMonthlySalary,
                emp.customTierAmounts
              ),
              customTierAmounts: normalizeCustomTierAmounts(emp.customTierAmounts),
            }
          : {
              tiers: [0, 0, 0, 0, 0, 0, 0, 0] as SalaryTierTuple,
              customTierAmounts: {} as Record<string, number>,
            });
      if (strictTierIdx !== null && strictTierIdx >= 0) {
        prevUpd.tiers[strictTierIdx] += amount;
      } else if (effectiveUnit) {
        const normEff = normalizeHeaderText(effectiveUnit);
        const existingCustomKey = Object.keys(prevUpd.customTierAmounts).find(
          (k) => normalizeHeaderText(k) === normEff
        );
        const targetKey = existingCustomKey ?? effectiveUnit;
        prevUpd.customTierAmounts[targetKey] =
          (prevUpd.customTierAmounts[targetKey] ?? 0) + amount;
      } else {
        prevUpd.tiers[0] += amount;
      }
      importedFileAmountTotal += amount;
      tierUpdates.set(emp.id, prevUpd);
    }

    const updatedEmployees = employees.map((emp) => {
      const upd = tierUpdates.get(emp.id);
      if (!upd) return emp;
      const total =
        sumManualSalaries(upd.tiers) + sumCustomTierAmounts(upd.customTierAmounts);
      return {
        ...emp,
        baseMonthlySalary: total > 0 ? total : emp.baseMonthlySalary,
        manualSalaries: upd.tiers,
        customTierAmounts: upd.customTierAmounts,
      };
    });
    return {
      updatedEmployees,
      matchedEmployeeCount: tierUpdates.size,
      skippedRowsCount,
      totalAmount: importedFileAmountTotal,
      formatDetected: 'table-8-tiers',
      issues,
    };
  }

  if (isTableFormat) {
    const startIdx =
      codeColIdx >= 0 || hasAnyNameCol || matchedAnyTierHeader
        ? headerRowIdx + 1
        : 0;

    for (let r = startIdx; r < rows.length; r += 1) {
      const row = rows[r];
      if (!row || row.every((c) => !c.trim())) continue;
      const rawCode = toEnglishDigits(
        (row[codeColIdx >= 0 ? codeColIdx : 0] ?? '').trim()
      ).toLowerCase();
      const rawFn =
        firstNameColIdx >= 0 ? (row[firstNameColIdx] ?? '').trim() : '';
      const rawLn =
        lastNameColIdx >= 0 ? (row[lastNameColIdx] ?? '').trim() : '';
      const rawNameCell =
        firstNameColIdx >= 0 &&
        lastNameColIdx >= 0 &&
        firstNameColIdx !== lastNameColIdx
          ? `${rawFn} ${rawLn}`.trim()
          : (row[nameColIdx >= 0 ? nameColIdx : 1] ?? '').trim();
      const rawName = normalizePersonNameKey(rawNameCell);
      const compactName = compactPersianNameKey(rawNameCell);

      // Skip totals / summary footer rows
      if (rawCode.startsWith('جمع') || rawName.startsWith('جمع کل')) {
        continue;
      }

      const evalTableRes = findEmployeeMatchWithConfidence(
        employees,
        unifiedLookup,
        rawCode,
        '',
        rawNameCell,
        rawNameCell
      );
      const emp =
        (rawCode ? byCode.get(rawCode) : undefined) ??
        byName.get(rawName) ??
        byCompactName.get(compactName) ??
        evalTableRes.employee;
      if (!emp) {
        skippedRowsCount += 1;
        issues.push({
          rowNumber: r + 1,
          location: `ردیف ${toPersianDigits(r + 1)} اکسل`,
          rawName: rawNameCell || rawCode || 'خالی',
          rawAmountText: '—',
          reason: `کارمند «${rawNameCell || rawCode || 'خالی'}» در فهرست پرسنل سامانه یافت نشد.`,
        });
        continue;
      }

      const tiers: SalaryTierTuple = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let t = 0; t < SALARY_TIER_LABELS.length; t += 1) {
        const colIdx =
          tierColIndices[t] >= 0
            ? tierColIndices[t]
            : matchedAnyTierHeader
              ? -1
              : 4 + t;
        tiers[t] = colIdx >= 0 ? parseExcelNumber(row[colIdx]) : 0;
      }

      const customTierAmounts: Record<string, number> = {};
      for (const customCol of customColEntries) {
        const val = parseExcelNumber(row[customCol.colIdx]);
        if (val > 0) {
          customTierAmounts[customCol.label] = val;
        }
      }

      const parsedMode =
        modeColIdx >= 0 ? parseSalaryModeText(row[modeColIdx]) : null;
      const parsedContract =
        contractColIdx >= 0 && (row[contractColIdx] ?? '').trim()
          ? parseEmploymentTypeText(row[contractColIdx])
          : null;
      const total = sumManualSalaries(tiers) + sumCustomTierAmounts(customTierAmounts);
      if (total > 0 || parsedMode || parsedContract) {
        tierUpdates.set(emp.id, {
          tiers:
            total > 0
              ? tiers
              : normalizeManualSalaries(
                  emp.manualSalaries,
                  emp.baseMonthlySalary,
                  emp.customTierAmounts
                ),
          customTierAmounts:
            total > 0
              ? customTierAmounts
              : normalizeCustomTierAmounts(emp.customTierAmounts),
          mode: parsedMode ?? undefined,
          contract: parsedContract ?? undefined,
        });
      }
    }

    const updatedEmployees = employees.map((emp) => {
      const upd = tierUpdates.get(emp.id);
      if (!upd) return emp;
      const total =
        sumManualSalaries(upd.tiers) + sumCustomTierAmounts(upd.customTierAmounts);
      return {
        ...emp,
        baseMonthlySalary: total > 0 ? total : emp.baseMonthlySalary,
        manualSalaries: upd.tiers,
        customTierAmounts: upd.customTierAmounts,
        salaryCalculationMode: upd.mode ?? emp.salaryCalculationMode,
        employmentType: upd.contract?.employmentType ?? emp.employmentType,
        customContractTitle:
          upd.contract?.employmentType === 'custom'
            ? upd.contract.customContractTitle ?? emp.customContractTitle
            : upd.contract
              ? ''
              : emp.customContractTitle,
      };
    });

    const totalAmount = Array.from(tierUpdates.values()).reduce(
      (sum, upd) =>
        sum + sumManualSalaries(upd.tiers) + sumCustomTierAmounts(upd.customTierAmounts),
      0
    );

    return {
      updatedEmployees,
      matchedEmployeeCount: tierUpdates.size,
      skippedRowsCount,
      totalAmount,
      formatDetected: 'table-8-tiers',
      issues,
    };
  }

  // Otherwise handle 3-column format (کد / کد-۱ | نام - عنوان ردیف | مبلغ)
  const hasHeader =
    firstRowNorm[0]?.includes('کد') ||
    firstRowNorm[1]?.includes('نام') ||
    firstRowNorm[2]?.includes('مبلغ');
  const startRow = hasHeader ? headerRowIdx + 1 : 0;

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;
    if (getEffectiveLen(row) < 3) {
      skippedRowsCount += 1;
      continue;
    }
    const rawCode = toEnglishDigits((row[0] ?? '').trim());
    const baseCode = rawCode.replace(/-\d+$/, '').toLowerCase();
    const rawTitle = row[1] ?? '';
    const rawAmtCell = (row[2] ?? '').trim();
    const amount = parseExcelNumber(row[2]);

    const namePart = rawTitle.split('-')[0]?.trim() ?? '';
    const eval3Res = findEmployeeMatchWithConfidence(
      employees,
      unifiedLookup,
      baseCode,
      '',
      namePart,
      namePart
    );
    const emp =
      (baseCode ? byCode.get(baseCode) : undefined) ??
      byName.get(normalizePersonNameKey(namePart)) ??
      byCompactName.get(compactPersianNameKey(namePart)) ??
      eval3Res.employee;
    if (!emp) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: r + 1,
        location: `ردیف ${toPersianDigits(r + 1)} اکسل`,
        rawName: namePart || rawCode || 'خالی',
        rawAmountText: rawAmtCell || 'خالی',
        reason: `کارمند «${namePart || rawCode || 'خالی'}» در فهرست پرسنل سامانه یافت نشد.`,
      });
      continue;
    }
    if (amount <= 0) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: r + 1,
        location: `ردیف ${toPersianDigits(r + 1)} اکسل`,
        rawName: emp.fullName,
        rawAmountText: rawAmtCell || 'خالی',
        reason: `مقدار مبلغ برای «${emp.fullName}» صفر، خالی یا نامعتبر است («${rawAmtCell || 'خالی'}»).`,
      });
      continue;
    }

    const existing = tierUpdates.get(emp.id)?.tiers ?? [0, 0, 0, 0, 0, 0, 0, 0];
    const normTitle = normalizeHeaderText(rawTitle);
    let tierIdx = normalizedTierLabels.findIndex((lbl) => normTitle.includes(lbl));
    if (tierIdx < 0) {
      tierIdx = normalizedTierAliasGroups.findIndex((aliases) =>
        aliases.some((lbl) => normTitle.includes(lbl))
      );
    }
    if (tierIdx < 0) {
      // Fall back to sub-code index if present, or first empty slot
      const subMatch = rawCode.match(/-(\d+)$/);
      const subIdx = subMatch ? Number(subMatch[1]) : 0;
      tierIdx = subIdx >= 0 && subIdx < 8 ? subIdx : existing.findIndex((v) => v === 0);
      if (tierIdx < 0) tierIdx = 0;
    }
    existing[tierIdx] += amount;
    tierUpdates.set(emp.id, { tiers: existing, customTierAmounts: {} });
  }

  const updatedEmployees = employees.map((emp) => {
    const upd = tierUpdates.get(emp.id);
    if (!upd) return emp;
    const total = sumManualSalaries(upd.tiers);
    return {
      ...emp,
      baseMonthlySalary: total > 0 ? total : emp.baseMonthlySalary,
      manualSalaries: upd.tiers,
    };
  });

  const threeColTotalAmount = Array.from(tierUpdates.values()).reduce(
    (sum, upd) => sum + sumManualSalaries(upd.tiers),
    0
  );

  return {
    updatedEmployees,
    matchedEmployeeCount: tierUpdates.size,
    skippedRowsCount,
    totalAmount: threeColTotalAmount,
    formatDetected: 'three-column',
    issues,
  };
}

function buildEmployeeLookup(employees: ReadonlyArray<Employee>) {
  const byCode = new Map<string, Employee>();
  const byNationalId = new Map<string, Employee>();
  const byBankAccount = new Map<string, Employee>();
  const byInsuranceNumber = new Map<string, Employee>();
  const insuranceCounts = new Map<string, number>();
  const byInsuranceRaw = new Map<string, Employee>();
  const byName = new Map<string, Employee>();
  const byCompactName = new Map<string, Employee>();
  const byReversedName = new Map<string, Employee>();
  const lastNameCounts = new Map<string, number>();
  const byLastNameRaw = new Map<string, Employee>();
  const compactLastCounts = new Map<string, number>();
  const byCompactLastRaw = new Map<string, Employee>();

  // Process inactive employees first so active employees always win on duplicate names/codes
  const orderedEmployees = [...employees].sort(
    (a, b) => Number(a.isActive) - Number(b.isActive)
  );

  for (const emp of orderedEmployees) {
    const codeKey = toEnglishDigits(emp.personnelCode.trim()).toLowerCase();
    if (codeKey) {
      byCode.set(codeKey, emp);
    }
    if (emp.nationalId?.trim()) {
      byNationalId.set(toEnglishDigits(emp.nationalId.trim()).toLowerCase(), emp);
    }
    const accKey = normalizeIdentityKey(emp.bankAccount);
    if (accKey) {
      byBankAccount.set(accKey, emp);
    }
    const insKey = normalizeIdentityKey(emp.insuranceNumber);
    if (insKey) {
      insuranceCounts.set(insKey, (insuranceCounts.get(insKey) ?? 0) + 1);
      byInsuranceRaw.set(insKey, emp);
    }
    const fullNorm = normalizePersonNameKey(emp.fullName);
    if (fullNorm) {
      byName.set(fullNorm, emp);
    }
    const compactFull = compactPersianNameKey(emp.fullName);
    if (compactFull) {
      byCompactName.set(compactFull, emp);
    }
    const { firstName, lastName } = resolveEmployeeNameParts(emp);
    const composedNorm = normalizePersonNameKey(`${firstName} ${lastName}`.trim());
    if (composedNorm) {
      byName.set(composedNorm, emp);
    }
    const composedCompact = compactPersianNameKey(`${firstName} ${lastName}`);
    if (composedCompact) {
      byCompactName.set(composedCompact, emp);
    }
    const reversedCompact = compactPersianNameKey(`${lastName} ${firstName}`);
    if (reversedCompact) {
      byReversedName.set(reversedCompact, emp);
    }

    const normLast = normalizePersonNameKey(
      lastName || splitPersianFullName(emp.fullName).lastName
    );
    if (normLast) {
      lastNameCounts.set(normLast, (lastNameCounts.get(normLast) ?? 0) + 1);
      byLastNameRaw.set(normLast, emp);
      const compactLast = compactPersianNameKey(normLast);
      if (compactLast) {
        compactLastCounts.set(
          compactLast,
          (compactLastCounts.get(compactLast) ?? 0) + 1
        );
        byCompactLastRaw.set(compactLast, emp);
      }
    }
  }

  for (const [insKey, count] of insuranceCounts.entries()) {
    if (count === 1) {
      const emp = byInsuranceRaw.get(insKey);
      if (emp) byInsuranceNumber.set(insKey, emp);
    }
  }

  const byLastNameUnique = new Map<string, Employee>();
  for (const [normLast, count] of lastNameCounts.entries()) {
    if (count === 1) {
      const emp = byLastNameRaw.get(normLast);
      if (emp) byLastNameUnique.set(normLast, emp);
    }
  }
  for (const [compactLast, count] of compactLastCounts.entries()) {
    if (count === 1 && !byLastNameUnique.has(compactLast)) {
      const emp = byCompactLastRaw.get(compactLast);
      if (emp) byLastNameUnique.set(compactLast, emp);
    }
  }

  return {
    byCode,
    byNationalId,
    byBankAccount,
    byInsuranceNumber,
    byName,
    byCompactName,
    byReversedName,
    byLastNameUnique,
  };
}

function findMatchedEmployee(
  lookup: ReturnType<typeof buildEmployeeLookup>,
  rawCode: string,
  rawNationalId: string,
  rawName: string,
  rawLastName = '',
  rawBankAccount = ''
): Employee | undefined {
  const titleNamePart = rawName.split('-')[0]?.trim() ?? '';
  const normCombined = normalizePersonNameKey(rawName);
  const normTitlePart = normalizePersonNameKey(titleNamePart);
  const compactCombined = compactPersianNameKey(rawName);
  const compactTitlePart = compactPersianNameKey(titleNamePart);
  const normLast = normalizePersonNameKey(rawLastName || titleNamePart || rawName);
  const compactLast = compactPersianNameKey(normLast);
  const accKey = rawBankAccount ? normalizeIdentityKey(rawBankAccount) : '';

  return (
    (rawCode ? lookup.byCode.get(rawCode) : undefined) ??
    (rawNationalId ? lookup.byNationalId.get(rawNationalId) : undefined) ??
    (accKey ? lookup.byBankAccount.get(accKey) : undefined) ??
    (normTitlePart ? lookup.byName.get(normTitlePart) : undefined) ??
    (normCombined ? lookup.byName.get(normCombined) : undefined) ??
    (compactTitlePart ? lookup.byCompactName.get(compactTitlePart) : undefined) ??
    (compactCombined ? lookup.byCompactName.get(compactCombined) : undefined) ??
    (compactTitlePart ? lookup.byReversedName.get(compactTitlePart) : undefined) ??
    (compactCombined ? lookup.byReversedName.get(compactCombined) : undefined) ??
    (normLast ? lookup.byLastNameUnique.get(normLast) : undefined) ??
    (compactLast ? lookup.byLastNameUnique.get(compactLast) : undefined)
  );
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j += 1) prev[j] = j;

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

function normalizedLevenshteinSim(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return Math.max(0, 1 - levenshteinDistance(a, b) / maxLen);
}

export interface FuzzyEmployeeCandidate {
  employeeId: string;
  fullName: string;
  personnelCode: string;
  department: string;
  score: number;
}

interface FuzzyMatchEvaluation {
  status: 'exact' | 'auto-fuzzy' | 'close-candidates' | 'not-found';
  employee?: Employee;
  similarity?: number;
  candidates: FuzzyEmployeeCandidate[];
}

function scoreQueryAgainstEmployee(
  rawQueryName: string,
  swappedQueryName: string,
  emp: Employee
): { score: number; autoEligible: boolean } {
  const cleanQuery = (rawQueryName.split('-')[0] ?? rawQueryName).trim();
  const qNorm = normalizePersonNameKey(cleanQuery);
  const qCompact = compactPersianNameKey(cleanQuery);
  if (!qCompact || qCompact.length < 3) {
    return { score: 0, autoEligible: false };
  }

  const { firstName, lastName } = resolveEmployeeNameParts(emp);
  const empFullCompact = compactPersianNameKey(emp.fullName);
  const empComposedCompact = compactPersianNameKey(`${firstName} ${lastName}`);
  const empReversedCompact = compactPersianNameKey(`${lastName} ${firstName}`);
  const qSwappedCompact = swappedQueryName
    ? compactPersianNameKey(swappedQueryName)
    : '';

  const directSim = Math.max(
    normalizedLevenshteinSim(qCompact, empFullCompact),
    normalizedLevenshteinSim(qCompact, empComposedCompact),
    qSwappedCompact ? normalizedLevenshteinSim(qSwappedCompact, empComposedCompact) : 0,
    normalizedLevenshteinSim(qCompact, empReversedCompact) * 0.96
  );

  // Check token-level initials when query has >= 2 words so short 1-char surname swaps
  // (e.g. «سارا احمدی» vs «سارا محمدی») never silently auto-apply.
  const qTokens = qNorm.split(/\s+/).filter(Boolean);
  let initialMismatchPenalty = false;
  if (qTokens.length >= 2 && firstName && lastName) {
    const fnCompact = compactPersianNameKey(firstName);
    const lnCompact = compactPersianNameKey(lastName);
    const qFirstCompact = compactPersianNameKey(qTokens[0]);
    const qLastCompact = compactPersianNameKey(qTokens.slice(1).join(''));
    const forwardAlignment =
      normalizedLevenshteinSim(qFirstCompact, fnCompact) +
      normalizedLevenshteinSim(qLastCompact, lnCompact);
    const reverseAlignment =
      normalizedLevenshteinSim(qFirstCompact, lnCompact) +
      normalizedLevenshteinSim(qLastCompact, fnCompact);
    if (forwardAlignment >= reverseAlignment) {
      if (
        (qLastCompact[0] && lnCompact[0] && qLastCompact[0] !== lnCompact[0]) ||
        (qFirstCompact[0] && fnCompact[0] && qFirstCompact[0] !== fnCompact[0])
      ) {
        initialMismatchPenalty = true;
      }
    } else if (
      (qFirstCompact[0] && lnCompact[0] && qFirstCompact[0] !== lnCompact[0]) ||
      (qLastCompact[0] && fnCompact[0] && qLastCompact[0] !== fnCompact[0])
    ) {
      initialMismatchPenalty = true;
    }
  }

  const editDistBest = Math.min(
    levenshteinDistance(qCompact, empFullCompact),
    levenshteinDistance(qCompact, empComposedCompact)
  );
  const maxCompactLen = Math.max(qCompact.length, empFullCompact.length);
  const autoEligible =
    !initialMismatchPenalty &&
    ((directSim >= 0.9 && maxCompactLen >= 10 && editDistBest <= 1) ||
      (qTokens.length === 1 && maxCompactLen >= 6 && editDistBest <= 1 && directSim >= 0.85) ||
      (qTokens.length === 1 && maxCompactLen >= 10 && editDistBest <= 2 && directSim >= 0.86));

  const adjustedScore = initialMismatchPenalty
    ? Math.min(directSim, 0.85)
    : directSim;

  return { score: adjustedScore, autoEligible };
}

function findEmployeeMatchWithConfidence(
  employees: ReadonlyArray<Employee>,
  lookup: ReturnType<typeof buildEmployeeLookup>,
  rawCode: string,
  rawNationalId: string,
  rawName: string,
  rawLastName = '',
  rawBankAccount = '',
  swappedFallbackName = '',
  swappedFallbackLast = ''
): FuzzyMatchEvaluation {
  const exact =
    findMatchedEmployee(
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      rawLastName,
      rawBankAccount
    ) ??
    (swappedFallbackName
      ? findMatchedEmployee(
          lookup,
          '',
          '',
          swappedFallbackName,
          swappedFallbackLast,
          ''
        )
      : undefined);

  if (exact) {
    return { status: 'exact', employee: exact, similarity: 100, candidates: [] };
  }

  // If strong numeric identity was supplied without matching, skip name guessing
  const qCompact = compactPersianNameKey(rawName.split('-')[0] ?? rawName);
  if (!qCompact || qCompact.length < 3) {
    return { status: 'not-found', candidates: [] };
  }

  const activeOrdered = [...employees].sort(
    (a, b) => Number(b.isActive) - Number(a.isActive)
  );
  const scored: Array<{ emp: Employee; score: number; autoEligible: boolean }> = [];
  const broadScored: Array<{ emp: Employee; score: number }> = [];
  const qTokensClean = normalizePersonNameKey(rawName.split('-')[0] ?? rawName)
    .split(/\s+/)
    .map((t) => compactPersianNameKey(t))
    .filter((t) => t.length >= 3);

  for (const emp of activeOrdered) {
    const res = scoreQueryAgainstEmployee(rawName, swappedFallbackName, emp);
    if (res.score >= 0.55) {
      scored.push({ emp, score: res.score, autoEligible: res.autoEligible });
      broadScored.push({ emp, score: res.score });
    } else {
      const empTokens = normalizePersonNameKey(emp.fullName)
        .split(/\s+/)
        .map((t) => compactPersianNameKey(t))
        .filter((t) => t.length >= 3);
      const tokenOverlap =
        qTokensClean.length > 0 &&
        empTokens.length > 0 &&
        qTokensClean.some((qt) =>
          empTokens.some((et) => et === qt || (qt.length >= 4 && et.includes(qt)) || (et.length >= 4 && qt.includes(et)))
        );
      const effectiveScore = tokenOverlap ? Math.max(res.score, 0.48) : res.score;
      if (effectiveScore >= 0.36) {
        broadScored.push({ emp, score: effectiveScore });
      }
    }
  }
  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.005) return b.score - a.score;
    return Number(b.emp.isActive) - Number(a.emp.isActive);
  });
  broadScored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.005) return b.score - a.score;
    return Number(b.emp.isActive) - Number(a.emp.isActive);
  });

  if (scored.length === 0) {
    const fallbackCandidates: FuzzyEmployeeCandidate[] = broadScored
      .slice(0, 5)
      .map((item) => ({
        employeeId: item.emp.id,
        fullName: item.emp.fullName,
        personnelCode: item.emp.personnelCode,
        department: item.emp.department,
        score: Math.round(item.score * 100),
      }));
    return { status: 'not-found', candidates: fallbackCandidates };
  }

  const topCandidates: FuzzyEmployeeCandidate[] = broadScored
    .slice(0, 5)
    .map((item) => ({
      employeeId: item.emp.id,
      fullName: item.emp.fullName,
      personnelCode: item.emp.personnelCode,
      department: item.emp.department,
      score: Math.round(item.score * 100),
    }));

  const best = scored[0];
  const second = scored[1];
  const clearMargin = !second || best.score - second.score >= 0.08;

  if (best.autoEligible && clearMargin && best.emp.isActive) {
    return {
      status: 'auto-fuzzy',
      employee: best.emp,
      similarity: Math.round(best.score * 100),
      candidates: topCandidates,
    };
  }

  return {
    status: 'close-candidates',
    candidates: topCandidates,
  };
}

export interface EmployeeContractUpdate {
  employeeId: string;
  employmentType: EmploymentType;
  customContractTitle?: string;
}

export interface PayrollExcelImportResult {
  timesheetsToUpsert: MonthlyTimesheet[];
  manualPaymentsToAdd: Array<Omit<ManualSalaryPayment, 'id' | 'createdAt'>>;
  employeeContractUpdates?: EmployeeContractUpdate[];
  matchedCount: number;
  skippedCount: number;
  totalAmount?: number;
}

/**
 * Imports monthly salary payments or worked days/entered salary from Excel (.xlsx / .csv) rows.
 * Supports:
 * - «ردیف | نام و نام خانوادگی (یا نام خانوادگی) | مبلغ | محل خدمت» (with or without headers)
 * - Separate «نام» + «نام خانوادگی» columns (including 14-column detailed export)
 * - 3-column accounting format (کد پرسنلی | نام - شرح | مبلغ)
 */
export function importPayrollAmountsFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  existingTimesheets: ReadonlyArray<MonthlyTimesheet>,
  periodKey: string,
  targetMode: 'manual-payments' | 'timesheet-entered-salary'
): PayrollExcelImportResult {
  if (rows.length === 0) {
    return {
      timesheetsToUpsert: [],
      manualPaymentsToAdd: [],
      matchedCount: 0,
      skippedCount: 0,
      totalAmount: 0,
    };
  }

  const lookup = buildEmployeeLookup(employees);

  const tsMap = new Map<string, MonthlyTimesheet>();
  for (const ts of existingTimesheets) {
    if (ts.periodKey === periodKey) {
      tsMap.set(ts.employeeId, ts);
    }
  }

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h === 'ردیف')) score += 1;
    if (normCells.some((h) => h.includes('کد پرسنلی') || h.includes('شماره کارمندی') || h === 'کد')) score += 2;
    if (normCells.some((h) => h.includes('نام و نام خانوادگی') || h === 'نام' || h === 'نام خانوادگی')) score += 2;
    if (
      normCells.some(
        (h) =>
          h.includes('مبلغ') ||
          h.includes('کارکرد') ||
          h.includes('حقوق') ||
          h === 'جمع کل' ||
          isAnyOvertimeHeader(h)
      )
    ) {
      score += 2;
    }
    if (normCells.some((h) => h === 'حوزه' || h.includes('حوزه') || h.includes('محل خدمت') || h.includes('قرارداد'))) score += 1;
    return score;
  });

  const firstNorm = rows[headerRowIdx].map((c) => normalizeHeaderText(c));
  const rowIndexCol = firstNorm.findIndex((h) => h === 'ردیف' || h === 'شماره ردیف');
  const codeCol = firstNorm.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی')
  );
  const nationalIdCol = firstNorm.findIndex(
    (h) => h.includes('کد ملی') || h.includes('پاسپورت')
  );
  const firstNameCol = firstNorm.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = firstNorm.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = firstNorm.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameCol < 0 && lastNameCol < 0 && h.includes('نام'))
  );
  const amountCol = firstNorm.findIndex(
    (h) =>
      !h.includes('تاریخ') &&
      !h.includes('شماره') &&
      !h.includes('کد') &&
      !isAnyOvertimeHeader(h) &&
      !h.includes('مبنای') &&
      !h.includes('شامل') &&
      !h.includes('ضریب') &&
      !h.includes('تعطیل') &&
      !h.includes('شب کاری') &&
      (h.includes('مجموع پرداختی') ||
        h.includes('مبلغ') ||
        h.includes('پرداختی') ||
        h.includes('خالص') ||
        h.includes('جمع کل') ||
        h === 'جمع' ||
        (h.startsWith('جمع') && !h.includes('تعداد')) ||
        h === 'ریال' ||
        h === 'تومان' ||
        h === 'تومن' ||
        h.includes('مقدار') ||
        h.includes('دریافتی') ||
        (h.includes('حقوق') && !h.includes('حقوق دوم')))
  );
  const unitCol = firstNorm.findIndex(
    (h) =>
      h === 'حوزه' ||
      h.includes('حوزه') ||
      h.includes('محل خدمت') ||
      h.includes('نوع استخدام') ||
      h.includes('محل کار') ||
      h === 'بخش' ||
      h === 'واحد'
  );
  const descCol = firstNorm.findIndex(
    (h) => h.includes('توضیحات') || h.includes('شرح') || h.includes('بابت')
  );
  const hazardCol = firstNorm.findIndex((h) => h.includes('زیان'));
  const nonCalloutCol = firstNorm.findIndex((h) => h.includes('آفیش'));
  const termDateCol = firstNorm.findIndex((h) => h.includes('تاریخ ترک'));
  const secondBonusCol = firstNorm.findIndex(
    (h) => h.includes('حقوق دوم') || h.includes('پاداش غیر مستمر')
  );
  const deduction1Col = firstNorm.findIndex(
    (h) => h.includes('کسورات') && !h.includes('سایر کسورات')
  );
  const commuteCol = firstNorm.findIndex((h) => h.includes('ایاب'));
  const daysCol = firstNorm.findIndex(
    (h) => h.includes('کارکرد موثر') || h === 'کارکرد' || h.includes('کارکرد (روز)') || h.includes('کارکرد')
  );
  const overtimeHoursCol = firstNorm.findIndex(
    (h) => isOvertimeHoursHeader(h) && !isOvertimeAmountHeader(h)
  );
  const holidayHoursCol = firstNorm.findIndex(
    (h) => h.includes('تعطیل') && !h.includes('مبلغ')
  );
  const nightHoursCol = firstNorm.findIndex(
    (h) => h.includes('شب') && !h.includes('مبلغ')
  );
  const missionCol = firstNorm.findIndex(
    (h) => h.includes('ماموریت') && !h.includes('پاداش و ماموریت') && !h.includes('ساعت')
  );
  const bonusCol = firstNorm.findIndex(
    (h) => h === 'پاداش' || (h.startsWith('پاداش') && !h.includes('ماموریت') && !h.includes('غیر مستمر'))
  );
  const otherAllowCol = firstNorm.findIndex((h) => h.includes('سایر مزایا'));
  const advanceCol = firstNorm.findIndex(
    (h) => (h === 'مساعده' || h.startsWith('مساعده (')) && !h.includes('سایر کسورات')
  );
  const otherDedCol = firstNorm.findIndex(
    (h) => h.includes('سایر کسورات') && !h.includes('مساعده')
  );
  const contractCol = firstNorm.findIndex((h) => h.includes('قرارداد'));

  const strongHeaderCount = [
    rowIndexCol,
    codeCol,
    nationalIdCol,
    firstNameCol,
    lastNameCol,
    fullNameCol,
    amountCol,
    unitCol,
    daysCol,
    overtimeHoursCol,
    holidayHoursCol,
    nightHoursCol,
    missionCol,
    bonusCol,
    contractCol,
  ].filter((idx) => idx >= 0).length;

  const headerRowHasNumericMoney =
    strongHeaderCount < 2 &&
    rows[headerRowIdx].some((c) => looksMoneyOrNumberCell(c) && parseExcelNumber(c) >= 1000);

  const hasHeader =
    !headerRowHasNumericMoney &&
    (rowIndexCol >= 0 ||
      codeCol >= 0 ||
      nationalIdCol >= 0 ||
      firstNameCol >= 0 ||
      lastNameCol >= 0 ||
      fullNameCol >= 0 ||
      amountCol >= 0 ||
      unitCol >= 0 ||
      daysCol >= 0 ||
      overtimeHoursCol >= 0 ||
      holidayHoursCol >= 0 ||
      nightHoursCol >= 0 ||
      missionCol >= 0 ||
      bonusCol >= 0 ||
      contractCol >= 0);
  const startRow = hasHeader ? headerRowIdx + 1 : 0;

  let inferredPayrollAmountCol = -1;
  if (hasHeader && amountCol < 0) {
    const knownMetaColsPayroll = new Set<number>(
      [
        rowIndexCol,
        codeCol,
        nationalIdCol,
        firstNameCol,
        lastNameCol,
        fullNameCol,
        unitCol,
        descCol,
        hazardCol,
        nonCalloutCol,
        termDateCol,
        secondBonusCol,
        deduction1Col,
        commuteCol,
        daysCol,
        overtimeHoursCol,
        holidayHoursCol,
        nightHoursCol,
        missionCol,
        bonusCol,
        otherAllowCol,
        advanceCol,
        otherDedCol,
        contractCol,
      ].filter((idx) => idx >= 0)
    );
    const maxCols = rows[headerRowIdx]?.length ?? 0;
    let bestScore = 0;
    for (let c = 0; c < maxCols; c += 1) {
      if (knownMetaColsPayroll.has(c)) continue;
      let moneyHits = 0;
      for (let r = startRow; r < Math.min(rows.length, startRow + 15); r += 1) {
        const cell = rows[r]?.[c];
        if (looksMoneyOrNumberCell(cell) && parseExcelNumber(cell) > 0) {
          moneyHits += 1;
        }
      }
      if (moneyHits > bestScore) {
        bestScore = moneyHits;
        inferredPayrollAmountCol = c;
      }
    }
  }

  const [y, m] = periodKey.split('-');
  const defaultPayDate = `${y}/${m}/25`;

  const manualPaymentsToAdd: Array<Omit<ManualSalaryPayment, 'id' | 'createdAt'>> = [];
  const upsertedMap = new Map<string, MonthlyTimesheet>();
  const contractUpdateMap = new Map<string, EmployeeContractUpdate>();
  let matchedCount = 0;
  let skippedCount = 0;

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    let rawCode = '';
    if (codeCol >= 0) {
      rawCode = toEnglishDigits((row[codeCol] ?? '').trim())
        .replace(/-\d+$/, '')
        .toLowerCase();
    } else if (!hasHeader && rowIndexCol < 0) {
      const col0 = toEnglishDigits((row[0] ?? '').trim())
        .replace(/-\d+$/, '')
        .toLowerCase();
      if (lookup.byCode.has(col0)) {
        rawCode = col0;
      }
    }

    const rawNationalId =
      nationalIdCol >= 0
        ? toEnglishDigits((row[nationalIdCol] ?? '').trim()).toLowerCase()
        : '';

    let rawName = '';
    let rawLastName = '';
    if (firstNameCol >= 0 && lastNameCol >= 0 && firstNameCol !== lastNameCol) {
      const fn = (row[firstNameCol] ?? '').trim();
      const ln = (row[lastNameCol] ?? '').trim();
      rawName = `${fn} ${ln}`.trim();
      rawLastName = ln;
    } else if (fullNameCol >= 0) {
      rawName = (row[fullNameCol] ?? '').trim();
      rawLastName = rawName;
    } else if (lastNameCol >= 0) {
      rawName = (row[lastNameCol] ?? '').trim();
      rawLastName = rawName;
    } else if (firstNameCol >= 0) {
      rawName = (row[firstNameCol] ?? '').trim();
    } else {
      rawName = (row[1] ?? '').trim();
      rawLastName = rawName;
    }

    if (
      rawCode.startsWith('جمع') ||
      normalizeHeaderText(rawName).startsWith('جمع کل') ||
      normalizeHeaderText(row[0] ?? '').startsWith('جمع کل')
    ) {
      continue;
    }

    let emp = findMatchedEmployee(
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      rawLastName
    );
    if (!emp) {
      const fuzzyEval = findEmployeeMatchWithConfidence(
        employees,
        lookup,
        rawCode,
        rawNationalId,
        rawName,
        rawLastName
      );
      if (fuzzyEval.status === 'auto-fuzzy' && fuzzyEval.employee) {
        emp = fuzzyEval.employee;
      }
    }

    if (!emp) {
      skippedCount += 1;
      continue;
    }

    const amountIdx = hasHeader
      ? amountCol >= 0
        ? amountCol
        : inferredPayrollAmountCol
      : !hasHeader && row.length >= 4
        ? 2
        : row.length >= 3
          ? row.length - 1
          : 2;
    const amount = amountIdx >= 0 ? parseExcelNumber(row[amountIdx]) : 0;
    const workedDaysCell = hasHeader && daysCol >= 0 ? (row[daysCol] ?? '').trim() : '';
    const workedDays =
      workedDaysCell !== '' ? Math.max(0, Number(toEnglishDigits(workedDaysCell)) || 0) : 0;

    const parseOptionalNumCol = (colIdx: number): number | undefined => {
      if (colIdx < 0) return undefined;
      const cell = sanitizeCellText(row[colIdx]);
      if (cell === '') return undefined;
      return Math.max(0, Number(toEnglishDigits(cell).replace(/[,٬،\s]/g, '')) || 0);
    };

    const parsedOt =
      overtimeHoursCol >= 0
        ? parseExcelOvertimeHours(row[overtimeHoursCol])
        : { hours: 0, isExplicitHourFormat: false, hasValue: false };
    const overtimeHoursVal = parsedOt.hasValue ? parsedOt.hours : undefined;
    const holidayHoursVal = parseOptionalNumCol(holidayHoursCol);
    const nightHoursVal = parseOptionalNumCol(nightHoursCol);
    const missionVal =
      missionCol >= 0 && sanitizeCellText(row[missionCol]) !== ''
        ? parseExcelNumber(row[missionCol])
        : undefined;
    const bonusVal =
      bonusCol >= 0 && sanitizeCellText(row[bonusCol]) !== ''
        ? parseExcelNumber(row[bonusCol])
        : undefined;
    const otherAllowVal =
      otherAllowCol >= 0 && sanitizeCellText(row[otherAllowCol]) !== ''
        ? parseExcelNumber(row[otherAllowCol])
        : undefined;
    const advanceVal =
      advanceCol >= 0 && sanitizeCellText(row[advanceCol]) !== ''
        ? parseExcelNumber(row[advanceCol])
        : undefined;
    const otherDedVal =
      otherDedCol >= 0 && sanitizeCellText(row[otherDedCol]) !== ''
        ? parseExcelNumber(row[otherDedCol])
        : undefined;

    const hasTimesheetUpdates =
      amount > 0 ||
      workedDaysCell !== '' ||
      overtimeHoursVal !== undefined ||
      holidayHoursVal !== undefined ||
      nightHoursVal !== undefined ||
      missionVal !== undefined ||
      bonusVal !== undefined ||
      otherAllowVal !== undefined ||
      advanceVal !== undefined ||
      otherDedVal !== undefined;

    const parsedContract =
      contractCol >= 0 && (row[contractCol] ?? '').trim()
        ? parseEmploymentTypeText(row[contractCol])
        : null;

    if (!hasTimesheetUpdates && !parsedContract) {
      skippedCount += 1;
      continue;
    }

    matchedCount += 1;
    if (parsedContract) {
      contractUpdateMap.set(emp.id, {
        employeeId: emp.id,
        employmentType: parsedContract.employmentType,
        customContractTitle: parsedContract.customContractTitle,
      });
    }

    if (targetMode === 'manual-payments') {
      if (amount > 0) {
        const rawDesc = descCol >= 0 ? (row[descCol] ?? '').trim() : '';
        const descPart =
          rawDesc ||
          (rawName.includes('-')
            ? rawName.split('-').slice(1).join('-').trim()
            : 'ورود گروهی از فایل اکسل');
        const resolvedLocationCol =
          unitCol >= 0 ? unitCol : !hasHeader && row.length >= 4 ? 3 : -1;
        const rawLocation =
          resolvedLocationCol >= 0 ? (row[resolvedLocationCol] ?? '').trim() : '';

        manualPaymentsToAdd.push({
          employeeId: emp.id,
          periodKey,
          amount,
          mode: 'override',
          paymentDate: defaultPayDate,
          description: descPart || 'ورود گروهی از فایل اکسل',
          referenceCode: rawCode || emp.personnelCode,
          unitType: rawLocation || undefined,
          workLocation: rawLocation || undefined,
          hazardPay: hazardCol >= 0 ? parseExcelNumber(row[hazardCol]) : undefined,
          nonCalloutPay:
            nonCalloutCol >= 0 ? parseExcelNumber(row[nonCalloutCol]) : undefined,
          terminationDate:
            termDateCol >= 0 ? (row[termDateCol] ?? '').trim() || undefined : undefined,
          secondSalaryBonus:
            secondBonusCol >= 0 ? parseExcelNumber(row[secondBonusCol]) : undefined,
          deduction1:
            deduction1Col >= 0 ? parseExcelNumber(row[deduction1Col]) : undefined,
          commuteAllowance:
            commuteCol >= 0 ? parseExcelNumber(row[commuteCol]) : undefined,
        });
      }
    } else if (hasTimesheetUpdates) {
      const baseTs =
        upsertedMap.get(emp.id) ??
        tsMap.get(emp.id) ??
        createEmptyTimesheet(emp.id, periodKey);
      upsertedMap.set(emp.id, {
        ...baseTs,
        enteredSalary: amount > 0 ? amount : baseTs.enteredSalary,
        workingDays: workedDaysCell !== '' ? workedDays : baseTs.workingDays,
        overtimeHours: overtimeHoursVal !== undefined ? overtimeHoursVal : baseTs.overtimeHours,
        holidayHours: holidayHoursVal !== undefined ? holidayHoursVal : baseTs.holidayHours,
        nightShiftHours: nightHoursVal !== undefined ? nightHoursVal : baseTs.nightShiftHours,
        missionAllowance: missionVal !== undefined ? missionVal : baseTs.missionAllowance,
        bonus: bonusVal !== undefined ? bonusVal : baseTs.bonus,
        otherAllowances: otherAllowVal !== undefined ? otherAllowVal : baseTs.otherAllowances,
        advancePayment: advanceVal !== undefined ? advanceVal : baseTs.advancePayment,
        otherDeductions: otherDedVal !== undefined ? otherDedVal : baseTs.otherDeductions,
      });
    }
  }

  const timesheetsToUpsert = Array.from(upsertedMap.values());
  const totalAmount =
    targetMode === 'manual-payments'
      ? manualPaymentsToAdd.reduce((s, p) => s + Math.round(p.amount), 0)
      : timesheetsToUpsert.reduce((s, t) => {
          const entered = Math.round(t.enteredSalary ?? 0);
          const vars =
            Math.round(t.missionAllowance ?? 0) +
            Math.round(t.bonus ?? 0) +
            Math.round(t.otherAllowances ?? 0);
          return s + (entered > 0 ? entered : vars);
        }, 0);

  return {
    timesheetsToUpsert,
    manualPaymentsToAdd,
    employeeContractUpdates: Array.from(contractUpdateMap.values()),
    matchedCount,
    skippedCount,
    totalAmount,
  };
}

export interface ManualSalary2ImportedRow {
  employeeId: string;
  amount: number;
  overtimeHours?: number;
  overtimePay?: number;
  mode: ManualSalaryMode;
  unitType?: string;
  description: string;
  excelRowNumber?: number;
  excelRowNumbers?: number[];
  rawName?: string;
  isDuplicateInFile?: boolean;
  isAlreadySavedInPeriod?: boolean;
  fuzzyMatchedFrom?: string;
  matchSimilarity?: number;
  fuzzyCandidates?: FuzzyEmployeeCandidate[];
  hazardPay?: number;
  nonCalloutPay?: number;
  terminationDate?: string;
  secondSalaryBonus?: number;
  deduction1?: number;
  commuteAllowance?: number;
  splitPayments?: Array<{
    amount: number;
    overtimeHours?: number;
    overtimePay?: number;
    mode?: ManualSalaryMode;
    unitType?: string;
    description?: string;
    excelRowNumber?: number;
    hazardPay?: number;
    nonCalloutPay?: number;
    terminationDate?: string;
    secondSalaryBonus?: number;
    deduction1?: number;
    commuteAllowance?: number;
  }>;
}

export type ManualSalary2IssueType =
  | 'employee-not-found'
  | 'ambiguous-close-name'
  | 'invalid-or-zero-amount'
  | 'inactive-employee'
  | 'duplicate-employee-row'
  | 'duplicate-with-existing-period'
  | 'amount-mismatch-with-existing';

export interface ManualSalary2ImportIssue {
  id: string;
  excelRowNumber: number;
  issueType: ManualSalary2IssueType;
  severity: 'error' | 'warning';
  reason: string;
  location: string;
  cellRef?: string;
  rawName: string;
  rawCode: string;
  rawNationalId: string;
  rawBankAccount: string;
  rawAmountText: string;
  parsedAmount: number;
  overtimeHours?: number;
  rawOvertimeText?: string;
  rawUnitType: string;
  rawDescription: string;
  mode: ManualSalaryMode;
  matchedEmployeeId?: string;
  existingSavedAmount?: number;
  suggestedCandidates?: FuzzyEmployeeCandidate[];
  hazardPay?: number;
  nonCalloutPay?: number;
  terminationDate?: string;
  secondSalaryBonus?: number;
  deduction1?: number;
  commuteAllowance?: number;
  contractUpdate?: EmployeeContractUpdate;
}

export interface ManualSalary2ExcelImportResult {
  matchedRows: ManualSalary2ImportedRow[];
  employeeContractUpdates?: EmployeeContractUpdate[];
  matchedCount: number;
  skippedCount: number;
  zeroAmountCount?: number;
  totalAmount?: number;
  overtimeRowCount?: number;
  totalOvertimeHours?: number;
  issues?: ManualSalary2ImportIssue[];
  duplicateCount?: number;
  duplicateNames?: string[];
  headerRowNumber?: number;
  hasHeader?: boolean;
}

function excelColIndexToLetters(colIdx: number): string {
  if (colIdx < 0) return '';
  let n = colIdx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function parseManualPaymentModeText(
  raw: string | undefined,
  fallback: ManualSalaryMode
): ManualSalaryMode {
  if (!raw) return fallback;
  const text = normalizeHeaderText(raw);
  if (text.includes('مجزا') || text.includes('اضافه')) return 'additional';
  if (text.includes('جایگزین') || text.includes('توافقی')) return 'override';
  return fallback;
}

/**
 * Imports employee salaries for «پرداخت حقوق دستی ۲» from:
 * 1. Exported 5-column default model (ردیف | نام | نام خانوادگی | مبلغ | محل خدمت)
 * 2. Exported RTL table (.xlsx/.csv), 14-column detailed export, shift allowance, or custom export
 * 3. «ردیف | نام خانوادگی (یا نام و نام خانوادگی) | مبلغ | محل خدمت» (with or without header)
 * 4. Headerless [نام, نام خانوادگی, مبلغ, محل خدمت] / [ردیف, نام, نام خانوادگی, مبلغ] / 3-col / 2-col sheets
 */
export function importManualSalary2FromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  defaultMode: ManualSalaryMode = 'override',
  options?: {
    existingPeriodAmounts?: ReadonlyMap<string, number>;
  }
): ManualSalary2ExcelImportResult {
  if (rows.length === 0) {
    return {
      matchedRows: [],
      matchedCount: 0,
      skippedCount: 0,
      zeroAmountCount: 0,
      totalAmount: 0,
      issues: [],
    };
  }

  const lookup = buildEmployeeLookup(employees);

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h === 'ردیف' || h === 'شماره ردیف')) score += 1;
    if (
      normCells.some(
        (h) =>
          h.includes('کد پرسنلی') ||
          h.includes('شماره کارمندی') ||
          h.includes('شماره پرسنلی') ||
          h.includes('کد ملی') ||
          h === 'کد'
      )
    ) {
      score += 2;
    }
    if (
      normCells.some(
        (h) =>
          h.includes('نام و نام خانوادگی') ||
          h === 'نام' ||
          h === 'نام خانوادگی' ||
          h.includes('نام کارمند') ||
          h.includes('نام پرسنل')
      )
    ) {
      score += 2;
    }
    if (
      normCells.some(
        (h) =>
          h.includes('مبلغ') ||
          h.includes('حقوق دستی') ||
          h.includes('مجموع پرداختی') ||
          h.includes('حق الزحمه') ||
          h.includes('دستمزد') ||
          h.includes('واریزی') ||
          h === 'جمع کل' ||
          h.includes('جمع کل') ||
          isAnyOvertimeHeader(h)
      )
    ) {
      score += 2;
    }
    if (
      normCells.some(
        (h) =>
          h === 'حوزه' ||
          h.includes('حوزه') ||
          h.includes('محل خدمت') ||
          h.includes('محل کار') ||
          h.includes('دپارتمان') ||
          h.includes('معاونت') ||
          h.includes('ردیف حقوق') ||
          h.includes('نوع استخدام') ||
          h === 'بخش' ||
          h === 'واحد'
      )
    ) {
      score += 1;
    }
    const headerTierAliases = TIER_HEADER_ALIASES.map((g) =>
      g.map((lbl) => normalizeHeaderText(lbl))
    );
    let tierColsHits = 0;
    for (const grp of headerTierAliases) {
      if (normCells.some((h) => grp.some((lbl) => h === lbl || h.includes(lbl)))) {
        tierColsHits += 1;
      }
    }
    if (tierColsHits >= 2) score += 2;
    return score;
  });

  const firstNorm = rows[headerRowIdx].map((c) => normalizeHeaderText(c));
  const rowIndexCol = firstNorm.findIndex((h) => h === 'ردیف' || h === 'شماره ردیف');
  let codeCol = firstNorm.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'شماره پرسنلی' ||
      h === 'کد کارمندی' ||
      h === 'کد کارمند' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی') ||
      h.includes('شماره پرسنلی')
  );
  if (codeCol < 0) {
    codeCol = firstNorm.findIndex(
      (h) =>
        h.includes('کد') &&
        !h.includes('ملی') &&
        !h.includes('پستی') &&
        !h.includes('بانک') &&
        !h.includes('شعبه') &&
        !h.includes('بیمه') &&
        !h.includes('استان') &&
        !h.includes('حساب') &&
        !h.includes('شبا')
    );
  }
  const nationalIdCol = firstNorm.findIndex(
    (h) => h.includes('کد ملی') || h.includes('کدملی') || h.includes('پاسپورت')
  );
  const bankAccCol = firstNorm.findIndex(
    (h) => h.includes('شماره حساب') || h.includes('شبا') || h === 'حساب'
  );
  const firstNameCol = firstNorm.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = firstNorm.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'نامخانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = firstNorm.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.replace(/\s+/g, '').includes('نامونامخانوادگی') ||
      h.includes('نام کارمند') ||
      h.includes('نام پرسنل') ||
      h.includes('مشخصات کارمند') ||
      (firstNameCol < 0 &&
        lastNameCol < 0 &&
        h.includes('نام') &&
        !h.includes('بانک') &&
        !h.includes('پدر') &&
        !h.includes('استخدام'))
  );
  const modeCol = firstNorm.findIndex(
    (h) => h.includes('نحوه محاسبه') || h.includes('نوع پرداخت')
  );
  const tierTitleCol = firstNorm.findIndex(
    (h) => h === 'ردیف حقوق' || h === 'عنوان ردیف' || h.includes('ردیف حقوق')
  );
  const baseUnitColCandidates = findPrioritizedUnitColumnIndices(firstNorm);
  const unitColCandidates =
    tierTitleCol >= 0
      ? [tierTitleCol, ...baseUnitColCandidates.filter((idx) => idx !== tierTitleCol)]
      : baseUnitColCandidates;
  const unitCol = unitColCandidates[0] ?? -1;
  const matrixTierAliases = TIER_HEADER_ALIASES.map((group) =>
    group.map((lbl) => normalizeHeaderText(lbl))
  );
  const matrixTierColIndices = matrixTierAliases.map((aliases) =>
    firstNorm.findIndex((h) => aliases.some((lbl) => h === lbl || h.includes(lbl)))
  );
  const matrixMatchedTierCount = matrixTierColIndices.filter((idx) => idx >= 0).length;
  const isNonAmountColumn = (h: string) =>
    h.includes('تاریخ') ||
    h.includes('شماره') ||
    h.includes('نحوه') ||
    h.includes('وضعیت') ||
    h.includes('کد') ||
    h.includes('توضیح') ||
    h.includes('شرح') ||
    h.includes('مبنای') ||
    h.includes('شامل') ||
    h.includes('ضریب') ||
    h === 'ردیف حقوق' ||
    h.includes('ردیف حقوق') ||
    isAnyOvertimeHeader(h);
  // Prefer explicit manual salary / مجموع پرداختی / جمع کل header over baseMonthlySalary
  let amountCol = firstNorm.findIndex(
    (h) =>
      !isNonAmountColumn(h) &&
      (h === 'جمع کل' ||
        h.includes('جمع کل') ||
        h.includes('مبلغ حقوق دستی') ||
        h.includes('حقوق دستی') ||
        h.includes('مبلغ حق الزحمه') ||
        h.includes('حق الزحمه') ||
        h.includes('مجموع پرداختی') ||
        h.includes('مبلغ قابل پرداخت') ||
        h.includes('قابل پرداخت') ||
        h.includes('خالص پرداختی') ||
        h.includes('مبلغ واریزی') ||
        h.includes('واریزی') ||
        h.includes('جمع کل حقوق') ||
        h.includes('پرداختی') ||
        h.includes('خالص'))
  );
  if (amountCol < 0) {
    amountCol = firstNorm.findIndex(
      (h) =>
        !isNonAmountColumn(h) &&
        (h.includes('مبلغ') ||
          h.includes('دستمزد') ||
          h === 'جمع' ||
          h.startsWith('جمع') ||
          h === 'ریال' ||
          h === 'تومان' ||
          h === 'تومن' ||
          h.includes('مقدار') ||
          h.includes('دریافتی') ||
          h.includes('کل پرداخت') ||
          h.includes('کل حقوق') ||
          h.includes('مزد') ||
          (h.includes('حقوق') &&
            !h.includes('حقوق پایه') &&
            !h.includes('حقوق دوم')))
    );
  }
  if (amountCol < 0) {
    amountCol = firstNorm.findIndex(
      (h) => !isNonAmountColumn(h) && h.includes('حقوق') && !h.includes('حقوق دوم')
    );
  }
  let descCol = firstNorm.findIndex(
    (h) => h.includes('توضیحات') || h.includes('شرح') || h.includes('بابت')
  );
  const hazardCol = firstNorm.findIndex((h) => h.includes('زیان'));
  const nonCalloutCol = firstNorm.findIndex((h) => h.includes('آفیش'));
  const termDateCol = firstNorm.findIndex((h) => h.includes('تاریخ ترک'));
  const secondBonusCol = firstNorm.findIndex(
    (h) => h.includes('حقوق دوم') || h.includes('پاداش غیر مستمر')
  );
  const deduction1Col = firstNorm.findIndex((h) => h.includes('کسورات'));
  const commuteCol = firstNorm.findIndex((h) => h.includes('ایاب'));
  const contractCol = firstNorm.findIndex((h) => h.includes('قرارداد'));
  let overtimeHoursCol = firstNorm.findIndex(
    (h) => isOvertimeHoursHeader(h) && !isOvertimeAmountHeader(h)
  );
  let overtimeAmountCol = firstNorm.findIndex((h) => isOvertimeAmountHeader(h));

  // Smart column disambiguation: if an overtime column lacks "ساعت/hour" and all sample values look monetary (>= 5000 without clock/hour text), treat it as monetary overtime
  if (overtimeHoursCol >= 0) {
    const otHeaderNorm = firstNorm[overtimeHoursCol] ?? '';
    const explicitlyHoursHeader =
      otHeaderNorm.includes('ساعت') ||
      otHeaderNorm.includes('hour') ||
      otHeaderNorm.includes('ot');
    if (!explicitlyHoursHeader) {
      let sampleCount = 0;
      let explicitHourHits = 0;
      let largeMoneyHits = 0;
      for (let r = headerRowIdx + 1; r < Math.min(rows.length, headerRowIdx + 16); r += 1) {
        const cell = sanitizeCellText(rows[r]?.[overtimeHoursCol]);
        if (!cell) continue;
        sampleCount += 1;
        const parsedOt = parseExcelOvertimeHours(cell);
        if (parsedOt.isExplicitHourFormat) {
          explicitHourHits += 1;
        } else if (parseExcelNumber(cell) >= 5000) {
          largeMoneyHits += 1;
        }
      }
      if (sampleCount > 0 && explicitHourHits === 0 && largeMoneyHits === sampleCount) {
        if (overtimeAmountCol < 0) {
          overtimeAmountCol = overtimeHoursCol;
        }
        overtimeHoursCol = -1;
      }
    }
  }

  const recognizedHeaderColsCount = [
    rowIndexCol,
    codeCol,
    nationalIdCol,
    bankAccCol,
    firstNameCol,
    lastNameCol,
    fullNameCol,
    amountCol,
    modeCol,
    unitCol,
    tierTitleCol,
    descCol,
    contractCol,
    overtimeHoursCol,
    overtimeAmountCol,
    ...(matrixMatchedTierCount >= 2 ? [1] : []),
  ].filter((idx) => idx >= 0).length;

  const headerRowHasNumericMoney =
    recognizedHeaderColsCount < 2 &&
    rows[headerRowIdx].some((c) => looksMoneyOrNumberCell(c) && parseExcelNumber(c) >= 1000);

  const hasHeader = !headerRowHasNumericMoney && recognizedHeaderColsCount > 0;
  const startRow = hasHeader ? headerRowIdx + 1 : 0;
  const isMultiTierMatrixSheet = hasHeader && matrixMatchedTierCount >= 2;

  // If header exists but the amount column used an unexpected title, infer the numeric/money column from data rows
  let inferredAmountCol = -1;
  if (hasHeader && amountCol < 0 && !isMultiTierMatrixSheet) {
    const strictMetaCols = new Set<number>(
      [
        rowIndexCol,
        codeCol,
        nationalIdCol,
        bankAccCol,
        firstNameCol,
        lastNameCol,
        fullNameCol,
        modeCol,
        unitCol,
        tierTitleCol,
        contractCol,
        overtimeHoursCol,
        overtimeAmountCol,
        ...matrixTierColIndices,
      ].filter((idx) => idx >= 0)
    );
    const maxHeaderCols = rows[headerRowIdx]?.length ?? 0;
    let bestScore = 0;
    for (let c = 0; c < maxHeaderCols; c += 1) {
      if (strictMetaCols.has(c)) continue;
      let moneyHits = 0;
      for (let r = startRow; r < Math.min(rows.length, startRow + 15); r += 1) {
        const cell = rows[r]?.[c];
        if (
          looksMoneyOrNumberCell(cell) &&
          !looksExplicitOvertimeHoursCell(cell) &&
          parseExcelNumber(cell) > 0
        ) {
          moneyHits += 1;
        }
      }
      // Slightly prefer columns that are not descCol when tied
      const weighted = moneyHits * 10 + (c !== descCol ? 1 : 0);
      if (moneyHits > 0 && weighted > bestScore) {
        bestScore = weighted;
        inferredAmountCol = c;
      }
    }
    if (inferredAmountCol >= 0 && inferredAmountCol === descCol) {
      descCol = -1;
    }
  }

  const matrixMetaExclusionSet = new Set<number>(
    [
      rowIndexCol,
      codeCol,
      nationalIdCol,
      bankAccCol,
      firstNameCol,
      lastNameCol,
      fullNameCol,
      modeCol,
      contractCol,
      descCol,
      hazardCol,
      nonCalloutCol,
      termDateCol,
      secondBonusCol,
      deduction1Col,
      commuteCol,
      overtimeHoursCol,
      overtimeAmountCol,
      amountCol,
      inferredAmountCol,
      tierTitleCol,
      ...unitColCandidates,
      ...matrixTierColIndices,
    ].filter((idx) => idx >= 0)
  );
  const matrixCustomTierCols: Array<{ colIdx: number; label: string }> = [];
  if (hasHeader && matrixMatchedTierCount >= 3) {
    rows[headerRowIdx].forEach((rawHeader, idx) => {
      if (matrixMetaExclusionSet.has(idx)) return;
      const cleanHdr = rawHeader.replace(/\s+/g, ' ').trim();
      const normHdr = firstNorm[idx] ?? '';
      if (!cleanHdr || !normHdr) return;
      if (
        normHdr === 'دپارتمان' ||
        normHdr.includes('دپارتمان') ||
        normHdr === 'محل خدمت' ||
        normHdr.includes('محل خدمت') ||
        normHdr.includes('روش محاسبه') ||
        normHdr.includes('نوع قرارداد') ||
        normHdr.includes('جمع کل') ||
        normHdr.includes('توضیح') ||
        normHdr.includes('شرح') ||
        normHdr.includes('تاریخ') ||
        normHdr.includes('تلفن') ||
        normHdr.includes('موبایل') ||
        normHdr.includes('بانک') ||
        normHdr.includes('حساب') ||
        normHdr.includes('شبا') ||
        normHdr.includes('بیمه') ||
        normHdr.includes('مالیات')
      ) {
        return;
      }
      matrixCustomTierCols.push({ colIdx: idx, label: cleanHdr });
    });
  }

  const aggregatedByEmployee = new Map<string, ManualSalary2ImportedRow>();
  const firstRowNumberByEmployee = new Map<string, number>();
  const contractUpdateMap = new Map<string, EmployeeContractUpdate>();
  const issues: ManualSalary2ImportIssue[] = [];
  let skippedCount = 0;
  let zeroAmountCount = 0;

  const looksNumericCell = (cell: string | undefined): boolean => {
    const cleaned = toEnglishDigits((cell ?? '').trim()).replace(/[,٬،\s]/g, '');
    return /^\d+$/.test(cleaned);
  };

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    let rawCode = '';
    let rawName = '';
    let rawLastName = '';
    let headerlessAmountIdx = -1;
    let headerlessUnitIdx = -1;
    let headerlessNameIdx = -1;

    // Trim trailing whitespace-only cells padded by Excel sheets so length-based headerless checks stay exact
    let effectiveLen = row.length;
    while (effectiveLen > 0 && !(row[effectiveLen - 1] ?? '').trim()) {
      effectiveLen -= 1;
    }

    // Known department/unit labels for headerless disambiguation
    const knownUnitNames = new Set(
      [
        ...employees.map((e) => normalizeHeaderText(e.department)),
        ...employees.map((e) => normalizeHeaderText(e.workLocation ?? '')),
        ...SALARY_TIER_LABELS.map((lbl) => normalizeHeaderText(lbl)),
        'صدا',
        'سیما',
        'معاونت سیما',
        'معاونت',
        'اخبار',
        'رادیو',
        'تلویزیون',
      ].filter(Boolean)
    );

    const isHeaderlessFiveColDefault =
      !hasHeader &&
      effectiveLen >= 5 &&
      looksNumericCell(row[0]) &&
      Boolean((row[1] ?? '').trim()) &&
      Boolean((row[2] ?? '').trim()) &&
      !looksMoneyOrNumberCell(row[1]) &&
      !looksMoneyOrNumberCell(row[2]);

    // Explicitly detect headerless 4-col [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت]
    // (including when مبلغ contains currency suffixes like "15,000,000 ریال")
    const isHeaderlessFourColRowIdxNameAmountUnit =
      !hasHeader &&
      !isHeaderlessFiveColDefault &&
      effectiveLen === 4 &&
      looksNumericCell(row[0]) &&
      !lookup.byCode.has(toEnglishDigits((row[0] ?? '').trim()).toLowerCase()) &&
      Boolean((row[1] ?? '').trim()) &&
      !looksMoneyOrNumberCell(row[1]) &&
      looksMoneyOrNumberCell(row[2]) &&
      !looksMoneyOrNumberCell(row[3]);

    // Detect headerless 3-col [ردیف, نام و نام خانوادگی, مبلغ]
    const isHeaderlessThreeColRowIdxNameAmount =
      !hasHeader &&
      !isHeaderlessFiveColDefault &&
      !isHeaderlessFourColRowIdxNameAmountUnit &&
      effectiveLen === 3 &&
      looksNumericCell(row[0]) &&
      !lookup.byCode.has(toEnglishDigits((row[0] ?? '').trim()).toLowerCase()) &&
      Boolean((row[1] ?? '').trim()) &&
      !looksMoneyOrNumberCell(row[1]) &&
      looksMoneyOrNumberCell(row[2]);

    // Determine whether 4-col row starting with numeric index (where col 2 is text, not money) is:
    // A) [ردیف, حوزه, نام و نام خانوادگی, جمع کل]
    // B) [ردیف, نام و نام خانوادگی, حوزه/محل خدمت, جمع کل]
    // C) [ردیف, نام, نام خانوادگی, مبلغ]
    const isHeaderlessFourColWithRowIdx =
      !hasHeader &&
      !isHeaderlessFiveColDefault &&
      !isHeaderlessFourColRowIdxNameAmountUnit &&
      !isHeaderlessThreeColRowIdxNameAmount &&
      effectiveLen === 4 &&
      looksNumericCell(row[0]) &&
      !looksMoneyOrNumberCell(row[1]) &&
      !looksMoneyOrNumberCell(row[2]) &&
      !lookup.byCode.has(toEnglishDigits((row[0] ?? '').trim()).toLowerCase());

    const col1Text = (row[1] ?? '').trim();
    const col2Text = (row[2] ?? '').trim();
    const splitMatched4 = isHeaderlessFourColWithRowIdx
      ? findMatchedEmployee(lookup, '', '', `${col1Text} ${col2Text}`.trim(), col2Text)
      : undefined;
    const col1ExactMatched4 = isHeaderlessFourColWithRowIdx
      ? findMatchedEmployee(lookup, '', '', col1Text, col1Text)
      : undefined;
    const unitFullNameMatched4 = isHeaderlessFourColWithRowIdx
      ? findMatchedEmployee(lookup, '', '', col2Text, col2Text)
      : undefined;
    const col1BestScore4 = isHeaderlessFourColWithRowIdx
      ? Math.max(0, ...employees.map((e) => scoreQueryAgainstEmployee(col1Text, '', e).score))
      : 0;
    const col2BestScore4 = isHeaderlessFourColWithRowIdx
      ? Math.max(0, ...employees.map((e) => scoreQueryAgainstEmployee(col2Text, '', e).score))
      : 0;
    const col1IsKnownUnit4 =
      isHeaderlessFourColWithRowIdx &&
      (knownUnitNames.has(normalizeHeaderText(col1Text)) ||
        resolveStrictTierIndexFromLocation(col1Text) !== null);
    const col2IsKnownUnit4 =
      isHeaderlessFourColWithRowIdx &&
      (knownUnitNames.has(normalizeHeaderText(col2Text)) ||
        resolveStrictTierIndexFromLocation(col2Text) !== null);

    const isHeaderlessFourColRowIdxNameAndUnit =
      isHeaderlessFourColWithRowIdx &&
      !splitMatched4 &&
      !unitFullNameMatched4 &&
      !col1IsKnownUnit4 &&
      (Boolean(col1ExactMatched4) || (col1BestScore4 >= 0.55 && col2BestScore4 < 0.45)) &&
      (col2IsKnownUnit4 || col2BestScore4 < 0.45);

    const isHeaderlessFourColUnitAndFullName =
      isHeaderlessFourColWithRowIdx &&
      !splitMatched4 &&
      !isHeaderlessFourColRowIdxNameAndUnit &&
      (Boolean(unitFullNameMatched4) || col1IsKnownUnit4 || col2BestScore4 >= 0.55);

    const isHeaderlessFourColRowIdxSplitName =
      isHeaderlessFourColWithRowIdx &&
      !isHeaderlessFourColUnitAndFullName &&
      !isHeaderlessFourColRowIdxNameAndUnit;

    // [نام, نام خانوادگی, مبلغ, محل خدمت] (no row index; first col must be a name, not a code/sub-code like 1003-1)
    const col0CleanCode = toEnglishDigits((row[0] ?? '').trim())
      .replace(/-\d+$/, '')
      .toLowerCase();
    const isHeaderlessFourColSplitNameUnit =
      !hasHeader &&
      !isHeaderlessFiveColDefault &&
      !isHeaderlessFourColRowIdxNameAmountUnit &&
      !isHeaderlessThreeColRowIdxNameAmount &&
      !isHeaderlessFourColWithRowIdx &&
      effectiveLen >= 3 &&
      !looksMoneyOrNumberCell(row[0]) &&
      !looksMoneyOrNumberCell(row[1]) &&
      !/^\d/.test(toEnglishDigits((row[0] ?? '').trim())) &&
      !lookup.byCode.has(col0CleanCode) &&
      Boolean((row[0] ?? '').trim()) &&
      Boolean((row[1] ?? '').trim()) &&
      looksMoneyOrNumberCell(row[2]);

    let swappedFallbackName = '';
    let swappedFallbackLast = '';

    if (hasHeader) {
      if (codeCol >= 0) {
        rawCode = toEnglishDigits((row[codeCol] ?? '').trim())
          .replace(/-\d+$/, '')
          .toLowerCase();
      }
      if (firstNameCol >= 0 && lastNameCol >= 0 && firstNameCol !== lastNameCol) {
        const fn = (row[firstNameCol] ?? '').trim();
        const ln = (row[lastNameCol] ?? '').trim();
        rawName = `${fn} ${ln}`.trim();
        rawLastName = ln;
        if (fn && ln) {
          swappedFallbackName = `${ln} ${fn}`.trim();
          swappedFallbackLast = fn;
        }
      } else if (fullNameCol >= 0) {
        rawName = (row[fullNameCol] ?? '').trim();
        rawLastName = rawName;
      } else if (lastNameCol >= 0) {
        rawName = (row[lastNameCol] ?? '').trim();
        rawLastName = rawName;
      } else if (firstNameCol >= 0) {
        rawName = (row[firstNameCol] ?? '').trim();
      }
    } else if (effectiveLen === 2) {
      const col0 = row[0] ?? '';
      const maybeCode = toEnglishDigits(col0.trim()).replace(/-\d+$/, '').toLowerCase();
      if (lookup.byCode.has(maybeCode)) {
        rawCode = maybeCode;
      }
      rawName = col0.trim();
      rawLastName = rawName;
      headerlessNameIdx = 0;
    } else if (isHeaderlessFiveColDefault) {
      const fn = (row[1] ?? '').trim();
      const ln = (row[2] ?? '').trim();
      rawName = `${fn} ${ln}`.trim();
      rawLastName = ln;
      swappedFallbackName = `${ln} ${fn}`.trim();
      swappedFallbackLast = fn;
      headerlessAmountIdx = 3;
      headerlessUnitIdx = 4;
      headerlessNameIdx = 1;
    } else if (isHeaderlessFourColRowIdxNameAmountUnit || isHeaderlessThreeColRowIdxNameAmount) {
      rawName = (row[1] ?? '').trim();
      rawLastName = rawName;
      headerlessNameIdx = 1;
      headerlessAmountIdx = 2;
      headerlessUnitIdx = isHeaderlessFourColRowIdxNameAmountUnit ? 3 : -1;
    } else if (isHeaderlessFourColRowIdxNameAndUnit) {
      rawName = col1Text;
      rawLastName = col1Text;
      headerlessNameIdx = 1;
      headerlessUnitIdx = 2;
      headerlessAmountIdx = 3;
    } else if (isHeaderlessFourColUnitAndFullName) {
      rawName = col2Text;
      rawLastName = col2Text;
      headerlessUnitIdx = 1;
      headerlessAmountIdx = 3;
      headerlessNameIdx = 2;
    } else if (isHeaderlessFourColRowIdxSplitName) {
      const fn = (row[1] ?? '').trim();
      const ln = (row[2] ?? '').trim();
      rawName = `${fn} ${ln}`.trim();
      rawLastName = ln;
      swappedFallbackName = `${ln} ${fn}`.trim();
      swappedFallbackLast = fn;
      headerlessAmountIdx = 3;
      headerlessNameIdx = 1;
    } else if (isHeaderlessFourColSplitNameUnit) {
      const fn = (row[0] ?? '').trim();
      const ln = (row[1] ?? '').trim();
      const splitMatched3 = findMatchedEmployee(lookup, '', '', `${fn} ${ln}`.trim(), ln);
      const col0Matched3 = findMatchedEmployee(lookup, '', '', fn, fn);
      const col1Matched3 = findMatchedEmployee(lookup, '', '', ln, ln);
      const col0Score3 = Math.max(0, ...employees.map((e) => scoreQueryAgainstEmployee(fn, '', e).score));
      const col1Score3 = Math.max(0, ...employees.map((e) => scoreQueryAgainstEmployee(ln, '', e).score));
      const col0IsUnit3 =
        knownUnitNames.has(normalizeHeaderText(fn)) ||
        resolveStrictTierIndexFromLocation(fn) !== null;
      const col1IsUnit3 =
        knownUnitNames.has(normalizeHeaderText(ln)) ||
        resolveStrictTierIndexFromLocation(ln) !== null;
      if (
        effectiveLen === 3 &&
        !splitMatched3 &&
        !col0IsUnit3 &&
        (Boolean(col0Matched3) || col0Score3 >= 0.55) &&
        (col1IsUnit3 || (!col1Matched3 && col1Score3 < 0.45))
      ) {
        rawName = fn;
        rawLastName = fn;
        headerlessNameIdx = 0;
        headerlessUnitIdx = 1;
        headerlessAmountIdx = 2;
      } else if (
        effectiveLen === 3 &&
        !splitMatched3 &&
        !col1IsUnit3 &&
        (Boolean(col1Matched3) || col1Score3 >= 0.55) &&
        (col0IsUnit3 || (!col0Matched3 && col0Score3 < 0.45))
      ) {
        rawName = ln;
        rawLastName = ln;
        headerlessNameIdx = 1;
        headerlessUnitIdx = 0;
        headerlessAmountIdx = 2;
      } else {
        rawName = `${fn} ${ln}`.trim();
        rawLastName = ln;
        swappedFallbackName = `${ln} ${fn}`.trim();
        swappedFallbackLast = fn;
        headerlessAmountIdx = 2;
        headerlessUnitIdx = row.length >= 4 ? 3 : -1;
        headerlessNameIdx = 0;
      }
    } else {
      const col0Code = toEnglishDigits((row[0] ?? '').trim())
        .replace(/-\d+$/, '')
        .toLowerCase();
      if (lookup.byCode.has(col0Code)) {
        rawCode = col0Code;
      }
      rawName = (row[1] ?? '').trim();
      rawLastName = rawName;
      headerlessNameIdx = 1;
    }

    const rawNationalId =
      hasHeader && nationalIdCol >= 0
        ? toEnglishDigits((row[nationalIdCol] ?? '').trim()).toLowerCase()
        : '';
    const rawBankAcc =
      hasHeader && bankAccCol >= 0 ? toEnglishDigits(sanitizeCellText(row[bankAccCol])) : '';

    const normName = normalizeHeaderText(rawName);
    const col0Norm = normalizeHeaderText(row[0] ?? '');

    if (
      rawCode.startsWith('جمع') ||
      col0Norm.startsWith('جمع کل') ||
      col0Norm === 'جمع' ||
      normName.startsWith('جمع کل') ||
      normName.startsWith('مجموع')
    ) {
      continue;
    }

    const excelRowNumber = r + 1;
    const resolvedAmountCol = hasHeader
      ? amountCol >= 0
        ? amountCol
        : inferredAmountCol
      : headerlessAmountIdx >= 0
        ? headerlessAmountIdx
        : effectiveLen === 2
          ? 1
          : effectiveLen >= 3
            ? 2
            : 1;
    let rawAmountText =
      resolvedAmountCol >= 0 ? (row[resolvedAmountCol] ?? '').trim() : '';
    let amount =
      resolvedAmountCol >= 0 ? parseExcelNumber(row[resolvedAmountCol]) : 0;

    let overtimeHours: number | undefined;
    let rawOvertimeText: string | undefined;
    if (hasHeader && overtimeHoursCol >= 0) {
      const parsedOt = parseExcelOvertimeHours(row[overtimeHoursCol]);
      if (parsedOt.hasValue) {
        overtimeHours = parsedOt.hours;
        rawOvertimeText = (row[overtimeHoursCol] ?? '').trim();
      }
    } else if (!hasHeader) {
      for (let c = 0; c < effectiveLen; c += 1) {
        if (c === headerlessNameIdx || (rowIndexCol === c && looksNumericCell(row[c]))) {
          continue;
        }
        if (looksExplicitOvertimeHoursCell(row[c])) {
          const parsedOt = parseExcelOvertimeHours(row[c]);
          overtimeHours = parsedOt.hours;
          rawOvertimeText = (row[c] ?? '').trim();
          if (c === resolvedAmountCol) {
            amount = 0;
            rawAmountText = '';
          }
          break;
        }
      }
    }

    const overtimePayRaw =
      hasHeader && overtimeAmountCol >= 0
        ? parseExcelNumber(row[overtimeAmountCol])
        : undefined;
    const overtimePay =
      overtimePayRaw !== undefined && overtimePayRaw > 0
        ? overtimePayRaw
        : undefined;

    const parsedContract =
      hasHeader && contractCol >= 0 && (row[contractCol] ?? '').trim()
        ? parseEmploymentTypeText(row[contractCol])
        : null;

    let parsedMode =
      hasHeader && modeCol >= 0
        ? parseManualPaymentModeText(row[modeCol], defaultMode)
        : defaultMode;
    const resolvedUnitCol =
      hasHeader && unitCol >= 0
        ? unitCol
        : headerlessUnitIdx >= 0
          ? headerlessUnitIdx
          : isHeaderlessFiveColDefault
            ? 4
            : !hasHeader && !isHeaderlessThreeColRowIdxNameAmount && effectiveLen >= 4
              ? 3
              : -1;
    let rawUnitType = hasHeader
      ? extractUnitTypeFromRow(row, firstNorm, unitColCandidates)
      : resolvedUnitCol >= 0
        ? cleanUnitCellValue(row[resolvedUnitCol])
        : '';
    const dashSuffix = rawName.includes('-')
      ? cleanUnitCellValue(rawName.split('-').slice(1).join('-'))
      : '';
    const dashMatchesTier =
      Boolean(dashSuffix) && resolveStrictTierIndexFromLocation(dashSuffix) !== null;
    if (!rawUnitType && dashMatchesTier) {
      rawUnitType = dashSuffix;
    }
    if (!rawUnitType && hasHeader && resolvedAmountCol >= 0) {
      const amtHeaderRaw = (rows[headerRowIdx][resolvedAmountCol] ?? '').trim();
      const parenMatch = amtHeaderRaw.match(/\(([^)]+)\)/);
      const parenUnit = parenMatch ? cleanUnitCellValue(parenMatch[1]) : '';
      if (
        parenUnit &&
        parenUnit !== 'ریال' &&
        parenUnit !== 'تومان' &&
        parenUnit !== 'تومن'
      ) {
        rawUnitType = parenUnit;
      }
    }
    const rawDesc = hasHeader && descCol >= 0 ? (row[descCol] ?? '').trim() : '';
    let derivedDesc =
      rawDesc || (dashSuffix && !dashMatchesTier ? dashSuffix : '');

    // Extract multi-tier breakdown when importing an 8-tier SalaryTiersPage matrix
    const matrixTierParts: Array<{ unitType: string; amount: number }> = [];
    if (isMultiTierMatrixSheet) {
      matrixTierColIndices.forEach((colIdx, tierIdx) => {
        if (colIdx < 0) return;
        const cellVal = parseExcelNumber(row[colIdx]);
        if (cellVal > 0) {
          matrixTierParts.push({
            unitType: SALARY_TIER_LABELS[tierIdx],
            amount: cellVal,
          });
        }
      });
      for (const customCol of matrixCustomTierCols) {
        const cellVal = parseExcelNumber(row[customCol.colIdx]);
        if (cellVal > 0) {
          matrixTierParts.push({
            unitType: customCol.label,
            amount: cellVal,
          });
        }
      }
    }
    if (matrixTierParts.length > 0) {
      amount = matrixTierParts.reduce((sum, part) => sum + part.amount, 0);
      rawAmountText = String(amount);
      rawUnitType = matrixTierParts[0].unitType;
    }

    // If only monetary overtime (مبلغ اضافه‌کار) is provided without a base manual salary, promote it as an additional payment
    if (amount <= 0 && overtimePay !== undefined && overtimePay > 0) {
      amount = overtimePay;
      rawAmountText = (row[overtimeAmountCol] ?? '').trim();
      if (modeCol < 0) {
        parsedMode = 'additional';
      }
      if (!derivedDesc) {
        derivedDesc = 'اضافه‌کار پرسنلی';
      }
    }

    const hazardPay = hasHeader && hazardCol >= 0 ? parseExcelNumber(row[hazardCol]) : undefined;
    const nonCalloutPay =
      hasHeader && nonCalloutCol >= 0 ? parseExcelNumber(row[nonCalloutCol]) : undefined;
    const terminationDate =
      hasHeader && termDateCol >= 0 ? (row[termDateCol] ?? '').trim() || undefined : undefined;
    const secondSalaryBonus =
      hasHeader && secondBonusCol >= 0 ? parseExcelNumber(row[secondBonusCol]) : undefined;
    const deduction1 =
      hasHeader && deduction1Col >= 0 ? parseExcelNumber(row[deduction1Col]) : undefined;
    const commuteAllowance =
      hasHeader && commuteCol >= 0 ? parseExcelNumber(row[commuteCol]) : undefined;

    const resolvedNameColIdx = hasHeader
      ? fullNameCol >= 0
        ? fullNameCol
        : lastNameCol >= 0
          ? lastNameCol
          : firstNameCol >= 0
            ? firstNameCol
            : codeCol >= 0
              ? codeCol
              : bankAccCol >= 0
                ? bankAccCol
                : 0
      : headerlessNameIdx >= 0
        ? headerlessNameIdx
        : 0;
    const nameHeaderLabel =
      hasHeader && resolvedNameColIdx >= 0
        ? rows[headerRowIdx][resolvedNameColIdx]?.trim() || 'نام کارمند'
        : 'نام / مشخصه';
    const amountHeaderLabel =
      hasHeader && resolvedAmountCol >= 0
        ? rows[headerRowIdx][resolvedAmountCol]?.trim() || 'مبلغ'
        : hasHeader && overtimeHoursCol >= 0
          ? rows[headerRowIdx][overtimeHoursCol]?.trim() || 'اضافه‌کار'
          : 'مبلغ';
    const nameCellRef = `${excelColIndexToLetters(resolvedNameColIdx)}${excelRowNumber}`;
    const amountCellRef =
      resolvedAmountCol >= 0
        ? `${excelColIndexToLetters(resolvedAmountCol)}${excelRowNumber}`
        : overtimeHoursCol >= 0
          ? `${excelColIndexToLetters(overtimeHoursCol)}${excelRowNumber}`
          : '';

    const hasOvertimeHours = overtimeHours !== undefined && overtimeHours > 0;
    const hasAnyPayOrOvertime = amount > 0 || hasOvertimeHours;

    const matchEval = findEmployeeMatchWithConfidence(
      employees,
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      rawLastName,
      rawBankAcc,
      swappedFallbackName,
      swappedFallbackLast
    );
    const emp = matchEval.employee;

    if (!emp) {
      skippedCount += 1;
      if (!hasAnyPayOrOvertime) {
        zeroAmountCount += 1;
      }
      const identityLabel =
        rawName || rawCode || rawNationalId || rawBankAcc || 'خالی';
      const amountBad = !hasAnyPayOrOvertime;
      const isCloseCandidates = matchEval.status === 'close-candidates' && matchEval.candidates.length > 0;
      const closePreview = isCloseCandidates
        ? matchEval.candidates
            .slice(0, 3)
            .map((c) => `${c.fullName} (${toPersianDigits(c.score)}٪)`)
            .join('، ')
        : '';
      issues.push({
        id: `issue-r${excelRowNumber}`,
        excelRowNumber,
        issueType: isCloseCandidates ? 'ambiguous-close-name' : 'employee-not-found',
        severity: 'error',
        reason: isCloseCandidates
          ? amountBad
            ? `نام «${identityLabel}» با چند اسم در سامانه نزدیک است (${closePreview}) و مبلغ («${rawAmountText || 'خالی'}») نیز نامعتبر است — لطفاً کارمند دقیق و مبلغ را تایید کنید.`
            : `نام «${identityLabel}» با چند اسم در سامانه شباهت نزدیک دارد (${closePreview}) — لطفاً فرد صحیح را انتخاب و تایید کنید.`
          : amountBad
            ? `کارمند با مشخصات «${identityLabel}» در فهرست پرسنل سامانه یافت نشد و مقدار مبلغ («${rawAmountText || 'خالی'}») نیز صفر یا نامعتبر است.`
            : `کارمند با مشخصات «${identityLabel}» در فهرست پرسنل سامانه یافت نشد (احتمال تفاوت املایی نام، کد پرسنلی یا نبودن در لیست پرسنل).`,
        location: amountBad
          ? `ردیف ${toPersianDigits(excelRowNumber)} اکسل · ستون «${nameHeaderLabel}» (${nameCellRef}) و ستون «${amountHeaderLabel}» (${amountCellRef})`
          : `ردیف ${toPersianDigits(excelRowNumber)} اکسل · ستون «${nameHeaderLabel}» (سلول ${nameCellRef})`,
        cellRef: nameCellRef,
        rawName,
        rawCode,
        rawNationalId,
        rawBankAccount: rawBankAcc,
        rawAmountText,
        parsedAmount: Math.max(0, amount),
        overtimeHours,
        rawOvertimeText,
        rawUnitType,
        rawDescription: derivedDesc,
        mode: parsedMode,
        suggestedCandidates:
          matchEval.candidates.length > 0 ? matchEval.candidates : undefined,
        hazardPay,
        nonCalloutPay,
        terminationDate,
        secondSalaryBonus,
        deduction1,
        commuteAllowance,
      });
      continue;
    }

    if (!hasAnyPayOrOvertime) {
      zeroAmountCount += 1;
      skippedCount += 1;
      issues.push({
        id: `issue-r${excelRowNumber}`,
        excelRowNumber,
        issueType: 'invalid-or-zero-amount',
        severity: 'error',
        reason: `مقدار مبلغ یا ساعت اضافه‌کار برای «${emp.fullName}» صفر، خالی یا نامعتبر است (مقدار در فایل: «${rawAmountText || rawOvertimeText || 'خالی'}»).`,
        location: `ردیف ${toPersianDigits(excelRowNumber)} اکسل · ستون «${amountHeaderLabel}»${amountCellRef ? ` (سلول ${amountCellRef})` : ''}`,
        cellRef: amountCellRef,
        rawName: rawName || emp.fullName,
        rawCode: rawCode || emp.personnelCode,
        rawNationalId,
        rawBankAccount: rawBankAcc,
        rawAmountText,
        parsedAmount: 0,
        overtimeHours,
        rawOvertimeText,
        rawUnitType,
        rawDescription: derivedDesc,
        mode: parsedMode,
        matchedEmployeeId: emp.id,
        existingSavedAmount: options?.existingPeriodAmounts?.get(emp.id),
        hazardPay,
        nonCalloutPay,
        terminationDate,
        secondSalaryBonus,
        deduction1,
        commuteAllowance,
        contractUpdate: parsedContract
          ? {
              employeeId: emp.id,
              employmentType: parsedContract.employmentType,
              customContractTitle: parsedContract.customContractTitle,
            }
          : undefined,
      });
      continue;
    }

    if (!emp.isActive) {
      issues.push({
        id: `issue-inactive-r${excelRowNumber}`,
        excelRowNumber,
        issueType: 'inactive-employee',
        severity: 'warning',
        reason: `کارمند «${emp.fullName}» در سامانه در وضعیت «غیرفعال» است؛ در صورت نیاز می‌توانید فرد جایگزین انتخاب یا ردیف را حذف کنید.`,
        location: `ردیف ${toPersianDigits(excelRowNumber)} اکسل · ستون «${nameHeaderLabel}» (سلول ${nameCellRef})`,
        cellRef: nameCellRef,
        rawName: rawName || emp.fullName,
        rawCode: rawCode || emp.personnelCode,
        rawNationalId,
        rawBankAccount: rawBankAcc,
        rawAmountText,
        parsedAmount: amount,
        overtimeHours,
        rawOvertimeText,
        rawUnitType,
        rawDescription: derivedDesc,
        mode: parsedMode,
        matchedEmployeeId: emp.id,
        existingSavedAmount: options?.existingPeriodAmounts?.get(emp.id),
      });
    }

    if (parsedContract) {
      contractUpdateMap.set(emp.id, {
        employeeId: emp.id,
        employmentType: parsedContract.employmentType,
        customContractTitle: parsedContract.customContractTitle,
      });
    }

    const rowSplitParts: NonNullable<ManualSalary2ImportedRow['splitPayments']> =
      matrixTierParts.length > 1
        ? matrixTierParts.map((part, partIdx) => ({
            amount: part.amount,
            overtimeHours: partIdx === 0 ? overtimeHours : undefined,
            overtimePay: partIdx === 0 ? overtimePay : undefined,
            mode: parsedMode,
            unitType: part.unitType,
            description: derivedDesc,
            excelRowNumber,
            hazardPay: partIdx === 0 ? hazardPay : undefined,
            nonCalloutPay: partIdx === 0 ? nonCalloutPay : undefined,
            terminationDate: partIdx === 0 ? terminationDate : undefined,
            secondSalaryBonus: partIdx === 0 ? secondSalaryBonus : undefined,
            deduction1: partIdx === 0 ? deduction1 : undefined,
            commuteAllowance: partIdx === 0 ? commuteAllowance : undefined,
          }))
        : [
            {
              amount,
              overtimeHours,
              overtimePay,
              mode: parsedMode,
              unitType: rawUnitType || undefined,
              description: derivedDesc,
              excelRowNumber,
              hazardPay,
              nonCalloutPay,
              terminationDate,
              secondSalaryBonus,
              deduction1,
              commuteAllowance,
            },
          ];

    const prev = aggregatedByEmployee.get(emp.id);
    if (prev) {
      const sameUnitAndMode =
        (prev.unitType ?? '') === rawUnitType && prev.mode === parsedMode;
      const prevRowNum = prev.excelRowNumber ?? excelRowNumber;
      const combinedOtHours =
        overtimeHours !== undefined || prev.overtimeHours !== undefined
          ? Math.round(((prev.overtimeHours ?? 0) + (overtimeHours ?? 0)) * 100) / 100
          : undefined;
      issues.push({
        id: `issue-dup-r${excelRowNumber}`,
        excelRowNumber,
        issueType: 'duplicate-employee-row',
        severity: 'warning',
        reason: sameUnitAndMode
          ? prev.amount + amount > 0
            ? `تکراری می‌باشد — کارمند «${emp.fullName}» بیش از یک بار در فایل اکسل (ردیف ${toPersianDigits(prevRowNum)} و ردیف ${toPersianDigits(excelRowNumber)}) با همین واحد آمده است (جمع فعلی: ${formatMoney(prev.amount + amount)}).`
            : `تکراری می‌باشد — کارمند «${emp.fullName}» بیش از یک بار در فایل اکسل (ردیف ${toPersianDigits(prevRowNum)} و ردیف ${toPersianDigits(excelRowNumber)}) آمده است (جمع اضافه‌کار: ${toPersianDigits(combinedOtHours ?? 0)} ساعت).`
          : `تکراری می‌باشد — کارمند «${emp.fullName}» چند بار در فایل اکسل (ردیف ${toPersianDigits(prevRowNum)} و ردیف ${toPersianDigits(excelRowNumber)}) با واحدهای «${prev.unitType || 'نامشخص'}» و «${rawUnitType || 'نامشخص'}» آمده است.`,
        location: `ردیف ${toPersianDigits(excelRowNumber)} اکسل · ستون «${nameHeaderLabel}» و ستون «${amountHeaderLabel}»${amountCellRef ? ` (${amountCellRef})` : ''}`,
        cellRef: amountCellRef,
        rawName: rawName || emp.fullName,
        rawCode: rawCode || emp.personnelCode,
        rawNationalId,
        rawBankAccount: rawBankAcc,
        rawAmountText,
        parsedAmount: amount,
        overtimeHours,
        rawOvertimeText,
        rawUnitType,
        rawDescription: derivedDesc,
        mode: parsedMode,
        matchedEmployeeId: emp.id,
        existingSavedAmount: options?.existingPeriodAmounts?.get(emp.id),
      });
      const prevParts = prev.splitPayments ?? [
        {
          amount: prev.amount,
          overtimeHours: prev.overtimeHours,
          overtimePay: prev.overtimePay,
          mode: prev.mode,
          unitType: prev.unitType,
          description: prev.description,
          excelRowNumber: prev.excelRowNumber,
          hazardPay: prev.hazardPay,
          nonCalloutPay: prev.nonCalloutPay,
          terminationDate: prev.terminationDate,
          secondSalaryBonus: prev.secondSalaryBonus,
          deduction1: prev.deduction1,
          commuteAllowance: prev.commuteAllowance,
        },
      ];
      const nextRowNumbers = [
        ...(prev.excelRowNumbers ??
          (prev.excelRowNumber ? [prev.excelRowNumber] : [])),
        excelRowNumber,
      ];
      aggregatedByEmployee.set(emp.id, {
        employeeId: emp.id,
        amount: prev.amount + amount,
        overtimeHours: combinedOtHours,
        overtimePay:
          overtimePay !== undefined || prev.overtimePay !== undefined
            ? (prev.overtimePay ?? 0) + (overtimePay ?? 0)
            : undefined,
        mode: parsedMode,
        unitType: rawUnitType || prev.unitType,
        description:
          prev.description && derivedDesc && prev.description !== derivedDesc
            ? `${prev.description} / ${derivedDesc}`
            : derivedDesc || prev.description,
        fuzzyMatchedFrom:
          prev.fuzzyMatchedFrom ||
          (matchEval.status === 'auto-fuzzy' ? rawName : undefined),
        matchSimilarity:
          prev.matchSimilarity ??
          (matchEval.status === 'auto-fuzzy' ? matchEval.similarity : undefined),
        fuzzyCandidates:
          prev.fuzzyCandidates ??
          (matchEval.status === 'auto-fuzzy' && matchEval.candidates.length > 0
            ? matchEval.candidates
            : undefined),
        excelRowNumber: prev.excelRowNumber ?? excelRowNumber,
        excelRowNumbers: nextRowNumbers,
        rawName: prev.rawName || rawName || emp.fullName,
        isDuplicateInFile: true,
        hazardPay:
          hazardPay !== undefined || prev.hazardPay !== undefined
            ? (prev.hazardPay ?? 0) + (hazardPay ?? 0)
            : undefined,
        nonCalloutPay:
          nonCalloutPay !== undefined || prev.nonCalloutPay !== undefined
            ? (prev.nonCalloutPay ?? 0) + (nonCalloutPay ?? 0)
            : undefined,
        terminationDate: terminationDate || prev.terminationDate,
        secondSalaryBonus:
          secondSalaryBonus !== undefined || prev.secondSalaryBonus !== undefined
            ? (prev.secondSalaryBonus ?? 0) + (secondSalaryBonus ?? 0)
            : undefined,
        deduction1:
          deduction1 !== undefined || prev.deduction1 !== undefined
            ? (prev.deduction1 ?? 0) + (deduction1 ?? 0)
            : undefined,
        commuteAllowance:
          commuteAllowance !== undefined || prev.commuteAllowance !== undefined
            ? (prev.commuteAllowance ?? 0) + (commuteAllowance ?? 0)
            : undefined,
        splitPayments: [...prevParts, ...rowSplitParts],
      });
    } else {
      firstRowNumberByEmployee.set(emp.id, excelRowNumber);
      aggregatedByEmployee.set(emp.id, {
        employeeId: emp.id,
        amount,
        overtimeHours,
        overtimePay,
        mode: parsedMode,
        unitType: rawUnitType || undefined,
        description: derivedDesc,
        excelRowNumber,
        excelRowNumbers: [excelRowNumber],
        rawName: rawName || emp.fullName,
        fuzzyMatchedFrom: matchEval.status === 'auto-fuzzy' ? rawName : undefined,
        matchSimilarity:
          matchEval.status === 'auto-fuzzy' ? matchEval.similarity : undefined,
        fuzzyCandidates:
          matchEval.status === 'auto-fuzzy' && matchEval.candidates.length > 0
            ? matchEval.candidates
            : undefined,
        hazardPay,
        nonCalloutPay,
        terminationDate,
        secondSalaryBonus,
        deduction1,
        commuteAllowance,
        ...(rowSplitParts.length > 1 ? { splitPayments: rowSplitParts } : {}),
      });
    }
  }

  // Flag duplicates or differences against currently registered payments in the same period (if supplied)
  if (options?.existingPeriodAmounts) {
    const empById = new Map(employees.map((e) => [e.id, e]));
    for (const [empId, rowData] of aggregatedByEmployee.entries()) {
      if (rowData.amount <= 0) continue;
      const existingAmt = options.existingPeriodAmounts.get(empId);
      if (typeof existingAmt === 'number' && existingAmt > 0) {
        const emp = empById.get(empId);
        const rowNum = firstRowNumberByEmployee.get(empId) ?? 1;
        rowData.isAlreadySavedInPeriod = true;
        if (Math.round(existingAmt) !== Math.round(rowData.amount)) {
          const diff = Math.round(rowData.amount) - Math.round(existingAmt);
          const diffSign = diff > 0 ? `+${formatMoney(diff)}` : formatMoney(diff);
          issues.push({
            id: `issue-diff-${empId}`,
            excelRowNumber: rowNum,
            issueType: 'amount-mismatch-with-existing',
            severity: 'warning',
            reason: `تکراری می‌باشد — حقوق دستی کارمند «${emp?.fullName ?? empId}» قبلاً با مبلغ ${formatMoney(existingAmt)} در این دوره ثبت شده و با مبلغ اکسل (${formatMoney(rowData.amount)}) دارای اختلاف ${diffSign} است.`,
            location: `ردیف ${toPersianDigits(rowNum)} اکسل · ستون مبلغ (کارمند: ${emp?.fullName ?? empId})`,
            rawName: emp?.fullName ?? '',
            rawCode: emp?.personnelCode ?? '',
            rawNationalId: emp?.nationalId ?? '',
            rawBankAccount: emp?.bankAccount ?? '',
            rawAmountText: String(rowData.amount),
            parsedAmount: rowData.amount,
            overtimeHours: rowData.overtimeHours,
            rawUnitType: rowData.unitType ?? '',
            rawDescription: rowData.description,
            mode: rowData.mode,
            matchedEmployeeId: empId,
            existingSavedAmount: existingAmt,
          });
        } else {
          issues.push({
            id: `issue-exists-${empId}`,
            excelRowNumber: rowNum,
            issueType: 'duplicate-with-existing-period',
            severity: 'warning',
            reason: `تکراری می‌باشد — حقوق دستی کارمند «${emp?.fullName ?? empId}» قبلاً با همین مبلغ (${formatMoney(existingAmt)}) در همین دوره ثبت شده است.`,
            location: `ردیف ${toPersianDigits(rowNum)} اکسل · تکراری با دوره فعلی (${emp?.fullName ?? empId})`,
            rawName: emp?.fullName ?? '',
            rawCode: emp?.personnelCode ?? '',
            rawNationalId: emp?.nationalId ?? '',
            rawBankAccount: emp?.bankAccount ?? '',
            rawAmountText: String(rowData.amount),
            parsedAmount: rowData.amount,
            overtimeHours: rowData.overtimeHours,
            rawUnitType: rowData.unitType ?? '',
            rawDescription: rowData.description,
            mode: rowData.mode,
            matchedEmployeeId: empId,
            existingSavedAmount: existingAmt,
          });
        }
      }
    }
  }

  issues.sort((a, b) => a.excelRowNumber - b.excelRowNumber);

  const duplicateIssues = issues.filter(
    (it) =>
      it.issueType === 'duplicate-employee-row' ||
      it.issueType === 'duplicate-with-existing-period' ||
      it.issueType === 'amount-mismatch-with-existing'
  );
  const duplicateNames = Array.from(
    new Set(duplicateIssues.map((it) => it.rawName).filter(Boolean))
  );

  const matchedRows = Array.from(aggregatedByEmployee.values()).sort(
    (a, b) => (a.excelRowNumber ?? Infinity) - (b.excelRowNumber ?? Infinity)
  );
  const totalAmount = matchedRows.reduce(
    (sum, r) => sum + Math.max(0, Math.round(r.amount)),
    0
  );
  const overtimeRowCount = matchedRows.filter(
    (r) => (r.overtimeHours ?? 0) > 0
  ).length;
  const totalOvertimeHours =
    Math.round(
      matchedRows.reduce((sum, r) => sum + Math.max(0, r.overtimeHours ?? 0), 0) *
        100
    ) / 100;
  return {
    matchedRows,
    employeeContractUpdates: Array.from(contractUpdateMap.values()),
    matchedCount: matchedRows.length,
    skippedCount,
    zeroAmountCount,
    totalAmount,
    overtimeRowCount,
    totalOvertimeHours,
    issues,
    duplicateCount: duplicateIssues.length,
    duplicateNames,
    headerRowNumber: headerRowIdx + 1,
    hasHeader,
  };
}

function parseEmploymentTypeText(raw: string | undefined): {
  employmentType: EmploymentType;
  customContractTitle?: string;
} {
  const trimmed = raw?.trim() ?? '';
  const norm = normalizeHeaderText(trimmed);
  if (!norm) return { employmentType: 'employed' };
  if (norm.includes('28') || norm.includes('۲۸')) return { employmentType: 'article-28' };
  if (norm.includes('38') || norm.includes('۳۸')) return { employmentType: 'article-38' };
  if (norm.includes('سروش') || norm.includes('شرکتی')) {
    return { employmentType: 'sherkati-soroush' };
  }
  if (norm.includes('بازنشسته')) return { employmentType: 'retired' };
  if (norm.includes('رسمی') || norm.includes('شاغل')) {
    return { employmentType: 'employed' };
  }
  if (norm === 'سایر' || norm === 'سایر (دستی)') {
    return { employmentType: 'custom', customContractTitle: '' };
  }
  return { employmentType: 'custom', customContractTitle: trimmed };
}

function parseMaritalText(raw: string | undefined): MaritalStatus | null {
  const norm = normalizeHeaderText(raw ?? '');
  if (!norm) return null;
  if (norm.includes('متاهل') || norm.includes('متأهل')) return 'married';
  if (norm.includes('مجرد')) return 'single';
  return null;
}

function parseGenderText(raw: string | undefined): Gender | null {
  const norm = normalizeHeaderText(raw ?? '');
  if (!norm) return null;
  if (
    norm === 'زن' ||
    norm.includes('خانم') ||
    norm.includes('مونث') ||
    norm === 'female' ||
    norm === 'f'
  ) {
    return 'female';
  }
  if (
    norm === 'مرد' ||
    norm.includes('آقا') ||
    norm.includes('مذکر') ||
    norm === 'male' ||
    norm === 'm'
  ) {
    return 'male';
  }
  return null;
}

function parseActiveStatusText(raw: string | undefined): boolean | null {
  const norm = normalizeHeaderText(raw ?? '');
  if (!norm) return null;
  if (norm.includes('غیرفعال') || norm.includes('غیر فعال') || norm === '0' || norm === 'no') {
    return false;
  }
  if (norm.includes('فعال') || norm === '1' || norm === 'yes') {
    return true;
  }
  return null;
}

export type DuplicateMatchField = 'کد پرسنلی' | 'کد ملی' | 'شماره حساب';

export interface DuplicateEmployeeImportConflict {
  rowNumber: number;
  fullName: string;
  personnelCode: string;
  nationalId: string;
  bankAccount: string;
  matchedFields: DuplicateMatchField[];
  existingEmployeeName: string;
  existingPersonnelCode: string;
}

export interface EmployeeImportOptions {
  duplicateHandling?: 'block' | 'allow';
  selectedImportFields?: ReadonlyArray<EmployeeExportFieldKey>;
}

export interface EmployeeExcelImportResult {
  updatedEmployees: Employee[];
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  removedDuplicatesCount: number;
  conflicts: DuplicateEmployeeImportConflict[];
}

function normalizeIdentityKey(raw: string | undefined): string {
  return toEnglishDigits((raw ?? '').trim())
    .replace(/[\s\-_]+/g, '')
    .toUpperCase();
}

function parseOvertimeBaseModeText(raw: string | undefined): OvertimeBaseMode | null {
  if (!raw) return null;
  const norm = normalizeHeaderText(raw);
  if (!norm) return null;
  if (norm.includes('جایگزین') || norm.includes('دستی')) return 'custom';
  if (norm.includes('فقط') || norm.includes('بدون سنوات')) return 'base-only';
  if (norm.includes('سنوات')) return 'base-plus-seniority';
  if (norm.includes('پایه')) return 'base-only';
  return null;
}

/**
 * Imports employee master profiles from Excel/CSV rows exported by buildEmployeesXlsx
 * or custom spreadsheets.
 * By default (`duplicateHandling: 'block'`), rows sharing کد پرسنلی, کد ملی, or شماره حساب
 * with existing employees or earlier rows are blocked & removed unless the user confirms override (`'allow'`).
 */
export function importEmployeesFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  existingEmployees: ReadonlyArray<Employee>,
  options: EmployeeImportOptions = {}
): EmployeeExcelImportResult {
  const duplicateHandling = options.duplicateHandling ?? 'block';

  if (rows.length === 0) {
    return {
      updatedEmployees: [...existingEmployees],
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      removedDuplicatesCount: 0,
      conflicts: [],
    };
  }

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (
      normCells.some(
        (h) =>
          h.includes('شماره کارمندی') ||
          h.includes('کد پرسنلی') ||
          h.includes('کدپرسنلی') ||
          h === 'کد'
      )
    ) {
      score += 2;
    }
    if (
      normCells.some(
        (h) =>
          h === 'نام' ||
          h === 'نام خانوادگی' ||
          h === 'نامخانوادگی' ||
          h.includes('نام و نام خانوادگی')
      )
    ) {
      score += 2;
    }
    if (
      normCells.some(
        (h) =>
          h.includes('کد ملی') ||
          h.includes('کدملی') ||
          h.includes('شماره بیمه') ||
          h.includes('شمارهبیمه') ||
          h.includes('کد بیمه') ||
          h.includes('نوع بانک') ||
          h.includes('نام بانک') ||
          h.includes('نوعبانک') ||
          h.includes('شماره حساب') ||
          h.includes('شمارهحساب') ||
          h.includes('شبا')
      )
    ) {
      score += 2;
    }
    if (
      normCells.some(
        (h) => h.includes('محل خدمت') || h.includes('محلخدمت') || h.includes('قرارداد')
      )
    ) {
      score += 1;
    }
    return score;
  });

  const headers = rows[headerRowIdx].map((c) => normalizeHeaderText(c));
  const codeCol = headers.findIndex(
    (h) =>
      h === 'شماره کارمندی' ||
      h === 'کد کارمندی' ||
      h === 'کد پرسنلی' ||
      h === 'کدپرسنلی' ||
      h === 'کد' ||
      h.includes('شماره کارمندی') ||
      h.includes('کد پرسنلی') ||
      h.includes('کدپرسنلی')
  );
  const firstNameCol = headers.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = headers.findIndex(
    (h) =>
      h === 'نام خانوادگی' || h === 'نامخانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = headers.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameCol < 0 && lastNameCol < 0 && h.includes('نام') && !h.includes('پدر') && !h.includes('بانک'))
  );
  const fatherNameCol = headers.findIndex((h) => h.includes('نام پدر'));
  const birthCertificateNumberCol = headers.findIndex(
    (h) => h.includes('شماره شناسنامه') || h === 'شناسنامه'
  );
  const genderCol = headers.findIndex((h) => h.includes('جنسیت'));
  const birthDateCol = headers.findIndex((h) => h.includes('تاریخ تولد') || h === 'تولد');
  const birthPlaceCol = headers.findIndex((h) => h.includes('محل تولد'));
  const nationalIdCol = headers.findIndex(
    (h) => h.includes('کد ملی') || h.includes('کدملی')
  );
  const insuranceNumberCol = headers.findIndex(
    (h) =>
      h.includes('شماره بیمه') ||
      h.includes('شمارهبیمه') ||
      h.includes('کد بیمه') ||
      h.includes('کدبیمه') ||
      h === 'بیمه'
  );
  const deptCol = headers.findIndex(
    (h) => h.includes('دپارتمان') || h === 'واحد' || h.includes('معاونت')
  );
  const jobCol = headers.findIndex(
    (h) => h.includes('عنوان شغلی') || h.includes('سمت') || h.includes('شغل')
  );
  const provinceCol = headers.findIndex(
    (h) =>
      h.includes('مرکز محل خدمت') ||
      h.includes('محل خدمت مرکز') ||
      h.includes('استان')
  );
  const locCol = headers.findIndex(
    (h) =>
      (h.includes('محل خدمت') || h.includes('محلخدمت')) &&
      !h.includes('مرکز') &&
      !h.includes('استان')
  );
  const mobileCol = headers.findIndex(
    (h) => h.includes('موبایل') || h.includes('همراه')
  );
  const homePhoneCol = headers.findIndex(
    (h) => h.includes('تلفن منزل') || h === 'منزل'
  );
  const phoneCol = headers.findIndex(
    (h) =>
      h.includes('تلفن محل کار') ||
      (h.includes('تلفن') &&
        !h.includes('منزل') &&
        !h.includes('همراه') &&
        !h.includes('موبایل'))
  );
  const postalCol = headers.findIndex(
    (h) => h.includes('کد پستی') || h === 'پستی'
  );
  const addressCol = headers.findIndex(
    (h) => h === 'آدرس' || h.includes('آدرس') || h.includes('نشانی')
  );
  const contractCol = headers.findIndex((h) => h.includes('قرارداد'));
  const modeCol = headers.findIndex((h) => h.includes('روش محاسبه'));
  const salaryCol = headers.findIndex(
    (h) =>
      h.includes('حقوق پایه') ||
      h.includes('حقوقپایه') ||
      h === 'حقوق' ||
      h.includes('مبلغ حقوق')
  );
  const seniorityCol = headers.findIndex((h) => h.includes('سنوات'));
  const overtimeEligibleCol = headers.findIndex(
    (h) =>
      h.includes('شامل اضافه کار') ||
      h.includes('شامل اضافه‌کار') ||
      h.includes('مشمول اضافه کار')
  );
  const overtimeModeCol = headers.findIndex(
    (h) => h.includes('مبنای اضافه کار') || h.includes('مبنای اضافه‌کار')
  );
  const customOvertimeCol = headers.findIndex(
    (h) => h.includes('جایگزین اضافه کار') || h.includes('جایگزین اضافه‌کار')
  );
  const insCapCol = headers.findIndex((h) => h.includes('سقف بیمه'));
  const maritalCol = headers.findIndex((h) => h.includes('تاهل'));
  const childrenCol = headers.findIndex((h) => h.includes('فرزند') || h.includes('اولاد'));
  const bankNameCol = headers.findIndex(
    (h) =>
      !h.includes('دوم') &&
      !h.includes('ثانویه') &&
      (h.includes('نوع بانک') ||
        h.includes('نام بانک') ||
        h.includes('نوعبانک') ||
        h.includes('نامبانک') ||
        h === 'بانک')
  );
  const bankAccCol = headers.findIndex(
    (h) =>
      !h.includes('دوم') &&
      !h.includes('ثانویه') &&
      (h.includes('حساب') || h.includes('شبا'))
  );
  const secondaryBankNameCol = headers.findIndex(
    (h) =>
      (h.includes('دوم') || h.includes('ثانویه')) &&
      h.includes('بانک')
  );
  const secondaryBankAccCol = headers.findIndex(
    (h) =>
      (h.includes('دوم') || h.includes('ثانویه')) &&
      (h.includes('حساب') || h.includes('شبا'))
  );
  const hireDateCol = headers.findIndex((h) => h.includes('تاریخ استخدام') || h.includes('تاریخ آغاز'));
  const statusCol = headers.findIndex((h) => h === 'وضعیت');

  const hasHeader =
    codeCol >= 0 ||
    fullNameCol >= 0 ||
    firstNameCol >= 0 ||
    lastNameCol >= 0 ||
    fatherNameCol >= 0 ||
    birthCertificateNumberCol >= 0 ||
    genderCol >= 0 ||
    maritalCol >= 0 ||
    childrenCol >= 0 ||
    birthDateCol >= 0 ||
    birthPlaceCol >= 0 ||
    nationalIdCol >= 0 ||
    insuranceNumberCol >= 0 ||
    deptCol >= 0 ||
    jobCol >= 0 ||
    contractCol >= 0 ||
    locCol >= 0 ||
    provinceCol >= 0 ||
    mobileCol >= 0 ||
    bankNameCol >= 0 ||
    bankAccCol >= 0 ||
    secondaryBankNameCol >= 0 ||
    secondaryBankAccCol >= 0 ||
    salaryCol >= 0;
  const startRow = hasHeader ? headerRowIdx + 1 : 0;

  const selectedFieldSet =
    options.selectedImportFields && options.selectedImportFields.length > 0
      ? new Set<EmployeeExportFieldKey>(options.selectedImportFields)
      : null;
  const allowField = (key: EmployeeExportFieldKey): boolean =>
    selectedFieldSet === null || selectedFieldSet.has(key);

  const workingList = existingEmployees.map((emp) => ({ ...emp }));
  const lookup = buildEmployeeLookup(workingList);
  const byBankAccount = new Map<string, Employee>();
  for (const emp of workingList) {
    const accKey = normalizeIdentityKey(emp.bankAccount);
    if (accKey) byBankAccount.set(accKey, emp);
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let removedDuplicatesCount = 0;
  const conflicts: DuplicateEmployeeImportConflict[] = [];
  const nowSeed = Date.now();

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    const rawCode =
      codeCol >= 0
        ? toEnglishDigits(sanitizeCellText(row[codeCol]))
        : !hasHeader
          ? toEnglishDigits(sanitizeCellText(row[0]))
          : '';
    const rawNationalId =
      nationalIdCol >= 0
        ? toEnglishDigits(sanitizeCellText(row[nationalIdCol]))
        : '';
    const rawInsuranceNumber =
      insuranceNumberCol >= 0
        ? toEnglishDigits(sanitizeCellText(row[insuranceNumberCol]))
        : '';

    const rawFirstCell =
      firstNameCol >= 0
        ? sanitizeCellText(row[firstNameCol]).replace(/\s+/g, ' ').trim()
        : '';
    const rawLastCell =
      lastNameCol >= 0
        ? sanitizeCellText(row[lastNameCol]).replace(/\s+/g, ' ').trim()
        : '';
    const rawFullCell =
      fullNameCol >= 0
        ? sanitizeCellText(row[fullNameCol]).replace(/\s+/g, ' ').trim()
        : '';

    let rawFullName = '';
    if (firstNameCol >= 0 || lastNameCol >= 0) {
      rawFullName = composeEmployeeFullName(rawFirstCell, rawLastCell, rawFullCell);
    } else if (fullNameCol >= 0) {
      rawFullName = rawFullCell;
    } else if (!hasHeader) {
      rawFullName = sanitizeCellText(row[1]);
    }

    const normFirst = normalizeHeaderText(row[0] ?? '');
    const normFull = normalizeHeaderText(rawFullName);
    if (
      normFirst.startsWith('جمع کل') ||
      normFull.startsWith('جمع کل') ||
      normFull.startsWith('مجموع')
    ) {
      continue;
    }

    const rawBankAccCell =
      bankAccCol >= 0 ? toEnglishDigits(sanitizeCellText(row[bankAccCol])) : '';

    if (
      !rawFullName &&
      !rawCode &&
      !rawNationalId &&
      !rawInsuranceNumber &&
      !rawBankAccCell
    ) {
      skippedCount += 1;
      continue;
    }

    const resolvedNames =
      firstNameCol >= 0 || lastNameCol >= 0
        ? { firstName: rawFirstCell, lastName: rawLastCell }
        : resolveEmployeeNameParts({ fullName: rawFullName });

    const rawBankAcc =
      bankAccCol >= 0 ? toEnglishDigits(sanitizeCellText(row[bankAccCol])) : '';

    // Explicit identity conflict check across personnelCode, nationalId, bankAccount
    const codeKey = rawCode.trim().toLowerCase();
    const natKey = rawNationalId.trim().toLowerCase();
    const accKey = normalizeIdentityKey(rawBankAcc);

    const codeMatch = codeKey ? lookup.byCode.get(codeKey) : undefined;
    const natMatch = natKey ? lookup.byNationalId.get(natKey) : undefined;
    const accMatch = accKey ? byBankAccount.get(accKey) : undefined;

    const matchedFields: DuplicateMatchField[] = [];
    if (codeMatch) matchedFields.push('کد پرسنلی');
    if (natMatch) matchedFields.push('کد ملی');
    if (accMatch) matchedFields.push('شماره حساب');

    if (matchedFields.length > 0 && duplicateHandling === 'block') {
      const conflictTarget = codeMatch ?? natMatch ?? accMatch!;
      conflicts.push({
        rowNumber: r + 1,
        fullName: rawFullName || conflictTarget.fullName,
        personnelCode: rawCode,
        nationalId: rawNationalId,
        bankAccount: rawBankAcc,
        matchedFields,
        existingEmployeeName: conflictTarget.fullName,
        existingPersonnelCode: conflictTarget.personnelCode,
      });
      removedDuplicatesCount += 1;
      continue;
    }

    const insKey = normalizeIdentityKey(rawInsuranceNumber);
    const insMatch = insKey ? lookup.byInsuranceNumber.get(insKey) : undefined;

    const matched =
      codeMatch ??
      natMatch ??
      accMatch ??
      insMatch ??
      findMatchedEmployee(
        lookup,
        codeKey,
        natKey,
        rawFullName,
        resolvedNames.lastName,
        rawBankAcc
      );

    const hasExplicitSalaryCell =
      salaryCol >= 0 && sanitizeCellText(row[salaryCol]) !== '';
    const parsedSalary = salaryCol >= 0 ? parseExcelNumber(row[salaryCol]) : 0;
    const parsedSeniority =
      seniorityCol >= 0 && sanitizeCellText(row[seniorityCol]) !== ''
        ? parseExcelNumber(row[seniorityCol])
        : undefined;
    const parsedOvertimeMode =
      overtimeModeCol >= 0 ? parseOvertimeBaseModeText(row[overtimeModeCol]) : null;
    const parsedCustomOvertime =
      customOvertimeCol >= 0 && sanitizeCellText(row[customOvertimeCol]) !== ''
        ? parseExcelNumber(row[customOvertimeCol])
        : undefined;
    const parsedInsCap =
      insCapCol >= 0 && sanitizeCellText(row[insCapCol]) !== ''
        ? parseExcelNumber(row[insCapCol])
        : undefined;
    const parsedChildren =
      childrenCol >= 0 && sanitizeCellText(row[childrenCol]) !== ''
        ? parseExcelNumber(row[childrenCol])
        : undefined;
    const parsedMarital =
      maritalCol >= 0 ? parseMaritalText(row[maritalCol]) : null;
    const parsedActive =
      statusCol >= 0 ? parseActiveStatusText(row[statusCol]) : null;
    const parsedMode =
      modeCol >= 0 ? parseSalaryModeText(row[modeCol]) : null;
    const parsedContract =
      contractCol >= 0 && sanitizeCellText(row[contractCol])
        ? parseEmploymentTypeText(row[contractCol])
        : null;
    const rawBankName =
      bankNameCol >= 0 ? sanitizeCellText(row[bankNameCol]) : '';
    const detectedBank = rawBankAcc ? detectBankFromSheba(rawBankAcc) : null;
    const rawSecondaryBankAcc =
      secondaryBankAccCol >= 0
        ? toEnglishDigits(sanitizeCellText(row[secondaryBankAccCol]))
        : '';
    const rawSecondaryBankName =
      secondaryBankNameCol >= 0
        ? sanitizeCellText(row[secondaryBankNameCol])
        : '';
    const detectedSecondaryBank = rawSecondaryBankAcc
      ? detectBankFromSheba(rawSecondaryBankAcc)
      : null;

    const parsedGender =
      genderCol >= 0 ? parseGenderText(row[genderCol]) : null;
    const rawFatherName =
      fatherNameCol >= 0 ? (row[fatherNameCol] ?? '').trim() : '';
    const rawBirthCertNo =
      birthCertificateNumberCol >= 0
        ? toEnglishDigits((row[birthCertificateNumberCol] ?? '').trim())
        : '';
    const rawBirthDate =
      birthDateCol >= 0 ? toEnglishDigits((row[birthDateCol] ?? '').trim()) : '';
    const rawBirthPlace =
      birthPlaceCol >= 0 ? (row[birthPlaceCol] ?? '').trim() : '';
    const rawProvince =
      provinceCol >= 0 ? (row[provinceCol] ?? '').trim() : '';
    const rawHomePhone =
      homePhoneCol >= 0 ? toEnglishDigits((row[homePhoneCol] ?? '').trim()) : '';
    const rawPostalCode =
      postalCol >= 0
        ? toEnglishDigits((row[postalCol] ?? '').replace(/[\s-]/g, '').trim())
        : '';
    const rawAddress =
      addressCol >= 0 ? (row[addressCol] ?? '').trim() : '';
    const rawOtEligNorm =
      overtimeEligibleCol >= 0
        ? normalizeHeaderText(row[overtimeEligibleCol] ?? '')
        : '';
    const parsedOvertimeEligible =
      rawOtEligNorm === 'خیر' ||
      rawOtEligNorm === 'ندارد' ||
      rawOtEligNorm === '0' ||
      rawOtEligNorm === 'no' ||
      rawOtEligNorm.includes('عدم') ||
      rawOtEligNorm.includes('غیرمشمول')
        ? false
        : rawOtEligNorm === 'بله' ||
            rawOtEligNorm === 'دارد' ||
            rawOtEligNorm === '1' ||
            rawOtEligNorm === 'yes' ||
            rawOtEligNorm.includes('شامل')
          ? true
          : null;

    if (matched) {
      const idx = workingList.findIndex((e) => e.id === matched.id);
      if (idx < 0) continue;
      const cur = workingList[idx];
      const canUpdateSalary = allowField('baseMonthlySalary') && hasExplicitSalaryCell;
      const nextSalary = canUpdateSalary ? parsedSalary : cur.baseMonthlySalary;
      const nextCustom = normalizeCustomTierAmounts(cur.customTierAmounts);
      const nextTiers =
        canUpdateSalary && nextSalary !== cur.baseMonthlySalary
          ? ([nextSalary, 0, 0, 0, 0, 0, 0, 0] as SalaryTierTuple)
          : normalizeManualSalaries(
              cur.manualSalaries,
              nextSalary,
              nextCustom
            );

      const curNames = resolveEmployeeNameParts(cur);
      const allowFirst = allowField('firstName');
      const allowLast = allowField('lastName');
      const nextFirstName =
        allowFirst && resolvedNames.firstName
          ? resolvedNames.firstName
          : curNames.firstName;
      const nextLastName =
        allowLast && resolvedNames.lastName
          ? resolvedNames.lastName
          : curNames.lastName;
      const nextFullName =
        allowFirst || allowLast
          ? composeEmployeeFullName(
              nextFirstName,
              nextLastName,
              rawFullName || cur.fullName
            ) || cur.fullName
          : cur.fullName;

      const importedLoc =
        allowField('workLocation') && locCol >= 0 ? row[locCol]?.trim() || '' : '';
      const importedDept =
        allowField('department') && deptCol >= 0 ? row[deptCol]?.trim() || '' : '';
      const nextWorkLocation = importedLoc || cur.workLocation;
      const nextDepartment =
        importedDept ||
        (allowField('department') &&
        deptCol < 0 &&
        importedLoc &&
        (!cur.department || cur.department === cur.workLocation)
          ? importedLoc
          : cur.department);

      const nextMarital =
        allowField('maritalStatus') && parsedMarital !== null
          ? parsedMarital
          : cur.maritalStatus;
      const nextChildren =
        allowField('childrenCount') && parsedChildren !== undefined
          ? Math.max(0, Math.round(parsedChildren))
          : cur.childrenCount;
      const curFlags = cur.allowanceFlags ?? DEFAULT_ALLOWANCE_FLAGS;

      const updatedEmp: Employee = {
        ...cur,
        personnelCode:
          allowField('personnelCode') && rawCode ? rawCode : cur.personnelCode,
        firstName: nextFirstName,
        lastName: nextLastName,
        fullName: nextFullName,
        fatherName:
          allowField('fatherName') && rawFatherName
            ? rawFatherName
            : cur.fatherName || '',
        gender:
          allowField('gender') && parsedGender !== null
            ? parsedGender
            : cur.gender ?? 'male',
        birthDate:
          allowField('birthDate') && rawBirthDate
            ? rawBirthDate
            : cur.birthDate || '',
        birthPlace:
          allowField('birthPlace') && rawBirthPlace
            ? rawBirthPlace
            : cur.birthPlace || '',
        birthCertificateNumber:
          allowField('birthCertificateNumber') && rawBirthCertNo
            ? rawBirthCertNo
            : cur.birthCertificateNumber || '',
        nationalId:
          allowField('nationalId') && rawNationalId
            ? rawNationalId
            : cur.nationalId,
        insuranceNumber:
          allowField('insuranceNumber') && rawInsuranceNumber
            ? rawInsuranceNumber
            : cur.insuranceNumber || '',
        department: nextDepartment,
        jobTitle:
          allowField('jobTitle') && jobCol >= 0 && row[jobCol]?.trim()
            ? row[jobCol].trim()
            : cur.jobTitle,
        workLocation: nextWorkLocation,
        serviceProvince:
          allowField('serviceProvince') && rawProvince
            ? rawProvince
            : cur.serviceProvince || 'آذربایجان غربی',
        address:
          allowField('address') && rawAddress ? rawAddress : cur.address || '',
        postalCode:
          allowField('postalCode') && rawPostalCode
            ? rawPostalCode
            : cur.postalCode || '',
        homePhone:
          allowField('homePhone') && rawHomePhone
            ? rawHomePhone
            : cur.homePhone || '',
        mobileNumber:
          allowField('mobileNumber') && mobileCol >= 0 && row[mobileCol]?.trim()
            ? toEnglishDigits(row[mobileCol].trim())
            : cur.mobileNumber,
        workPhone:
          allowField('workPhone') && phoneCol >= 0 && row[phoneCol]?.trim()
            ? toEnglishDigits(row[phoneCol].trim())
            : cur.workPhone,
        employmentType:
          allowField('employmentType') && parsedContract
            ? parsedContract.employmentType
            : cur.employmentType,
        customContractTitle:
          allowField('employmentType') && parsedContract
            ? parsedContract.employmentType === 'custom'
              ? parsedContract.customContractTitle ?? cur.customContractTitle
              : ''
            : cur.customContractTitle,
        salaryCalculationMode:
          allowField('salaryCalculationMode') && parsedMode !== null
            ? parsedMode
            : cur.salaryCalculationMode,
        allowanceFlags: {
          ...DEFAULT_ALLOWANCE_FLAGS,
          ...curFlags,
          marital:
            allowField('maritalStatus') &&
            maritalCol >= 0 &&
            parsedMarital !== null
              ? nextMarital === 'married'
              : curFlags.marital,
          child:
            allowField('childrenCount') &&
            childrenCol >= 0 &&
            parsedChildren !== undefined
              ? nextChildren > 0
              : curFlags.child,
        },
        baseMonthlySalary: nextSalary,
        contractBaseSalary: canUpdateSalary
          ? nextSalary
          : typeof cur.contractBaseSalary === 'number' &&
              Number.isFinite(cur.contractBaseSalary)
            ? cur.contractBaseSalary
            : cur.baseMonthlySalary,
        seniorityAllowance:
          allowField('seniorityAllowance') && parsedSeniority !== undefined
            ? parsedSeniority
            : (cur.seniorityAllowance ?? 0),
        overtimeEligible:
          allowField('overtimeEligible') && parsedOvertimeEligible !== null
            ? parsedOvertimeEligible
            : cur.overtimeEligible !== false,
        overtimeCalculationBase:
          allowField('overtimeCalculationBase') && parsedOvertimeMode !== null
            ? parsedOvertimeMode
            : cur.overtimeCalculationBase,
        customOvertimeBase:
          allowField('customOvertimeBase') && parsedCustomOvertime !== undefined
            ? parsedCustomOvertime
            : cur.customOvertimeBase,
        insuranceBaseCap:
          allowField('insuranceBaseCap') && parsedInsCap !== undefined
            ? parsedInsCap
            : cur.insuranceBaseCap,
        manualSalaries: nextTiers,
        customTierAmounts:
          canUpdateSalary && nextSalary !== cur.baseMonthlySalary ? {} : nextCustom,
        maritalStatus: nextMarital,
        childrenCount: nextChildren,
        bankName: allowField('bankName')
          ? rawBankName ||
            (allowField('bankAccount') ? detectedBank : null) ||
            cur.bankName
          : cur.bankName,
        bankAccount:
          allowField('bankAccount') && rawBankAcc ? rawBankAcc : cur.bankAccount,
        secondaryBankName: allowField('secondaryBankName')
          ? rawSecondaryBankName ||
            (allowField('secondaryBankAccount') ? detectedSecondaryBank : null) ||
            cur.secondaryBankName ||
            ''
          : cur.secondaryBankName || '',
        secondaryBankAccount:
          allowField('secondaryBankAccount') && rawSecondaryBankAcc
            ? rawSecondaryBankAcc
            : cur.secondaryBankAccount || '',
        hireDate:
          allowField('hireDate') && hireDateCol >= 0 && row[hireDateCol]?.trim()
            ? toEnglishDigits(row[hireDateCol].trim())
            : cur.hireDate,
        isActive:
          allowField('isActive') && parsedActive !== null
            ? parsedActive
            : cur.isActive,
      };
      workingList[idx] = updatedEmp;
      const oldCodeKey = cur.personnelCode.trim().toLowerCase();
      const newCodeKey = updatedEmp.personnelCode.trim().toLowerCase();
      if (oldCodeKey && oldCodeKey !== newCodeKey) lookup.byCode.delete(oldCodeKey);
      if (newCodeKey) {
        lookup.byCode.set(newCodeKey, updatedEmp);
      }

      const oldNatKey = cur.nationalId.trim().toLowerCase();
      const newNatKey = updatedEmp.nationalId.trim().toLowerCase();
      if (oldNatKey && oldNatKey !== newNatKey) lookup.byNationalId.delete(oldNatKey);
      if (newNatKey) {
        lookup.byNationalId.set(newNatKey, updatedEmp);
      }

      const oldInsKey = normalizeIdentityKey(cur.insuranceNumber);
      const newInsKey = normalizeIdentityKey(updatedEmp.insuranceNumber);
      if (oldInsKey && oldInsKey !== newInsKey) lookup.byInsuranceNumber.delete(oldInsKey);
      if (newInsKey) {
        lookup.byInsuranceNumber.set(newInsKey, updatedEmp);
      }

      const oldNameKey = normalizePersonNameKey(cur.fullName);
      const newNameKey = normalizePersonNameKey(updatedEmp.fullName);
      if (oldNameKey && oldNameKey !== newNameKey) lookup.byName.delete(oldNameKey);
      if (newNameKey) {
        lookup.byName.set(newNameKey, updatedEmp);
      }
      const oldCompactKey = compactPersianNameKey(cur.fullName);
      const newCompactKey = compactPersianNameKey(updatedEmp.fullName);
      if (oldCompactKey && oldCompactKey !== newCompactKey) {
        lookup.byCompactName.delete(oldCompactKey);
      }
      if (newCompactKey) {
        lookup.byCompactName.set(newCompactKey, updatedEmp);
      }

      const oldAccKey = normalizeIdentityKey(cur.bankAccount);
      const nextAccKey = normalizeIdentityKey(updatedEmp.bankAccount);
      if (oldAccKey && oldAccKey !== nextAccKey) {
        byBankAccount.delete(oldAccKey);
        lookup.byBankAccount.delete(oldAccKey);
      }
      if (nextAccKey) {
        byBankAccount.set(nextAccKey, updatedEmp);
        lookup.byBankAccount.set(nextAccKey, updatedEmp);
      }
      updatedCount += 1;
    } else {
      if (!rawFullName) {
        skippedCount += 1;
        continue;
      }
      // Do NOT auto-generate personnelCode or nationalId when absent — keep blank so user can edit later
      const codeToUse = allowField('personnelCode') ? rawCode : '';
      const workLocInput =
        allowField('workLocation') && locCol >= 0 ? row[locCol]?.trim() || '' : '';
      const dept =
        (allowField('department') && deptCol >= 0 ? row[deptCol]?.trim() : '') ||
        workLocInput ||
        SALARY_TIER_LABELS[0];
      const workLoc = workLocInput;
      // Preserve explicit or empty 0 base salary as 0
      const baseSalary =
        allowField('baseMonthlySalary') && salaryCol >= 0 ? parsedSalary : 0;
      const newBankAcc = allowField('bankAccount') ? rawBankAcc : '';
      const newDetectedBank = newBankAcc ? detectBankFromSheba(newBankAcc) : null;
      const newSecondaryBankAcc = allowField('secondaryBankAccount')
        ? rawSecondaryBankAcc
        : '';
      const newDetectedSecondaryBank = newSecondaryBankAcc
        ? detectBankFromSheba(newSecondaryBankAcc)
        : null;
      const newEmp: Employee = {
        id: `emp-imp-${nowSeed}-${r}`,
        personnelCode: codeToUse,
        firstName: resolvedNames.firstName,
        lastName: resolvedNames.lastName,
        fullName: rawFullName,
        fatherName: allowField('fatherName') ? rawFatherName : '',
        gender: (allowField('gender') ? parsedGender : null) ?? 'male',
        birthDate: allowField('birthDate') ? rawBirthDate : '',
        birthPlace: allowField('birthPlace') ? rawBirthPlace : '',
        birthCertificateNumber: allowField('birthCertificateNumber') ? rawBirthCertNo : '',
        nationalId: allowField('nationalId') ? rawNationalId : '',
        insuranceNumber: allowField('insuranceNumber') ? rawInsuranceNumber : '',
        department: dept,
        jobTitle:
          allowField('jobTitle') && jobCol >= 0 ? row[jobCol]?.trim() || '' : '',
        workLocation: workLoc,
        serviceProvince:
          (allowField('serviceProvince') ? rawProvince : '') || 'آذربایجان غربی',
        address: allowField('address') ? rawAddress : '',
        postalCode: allowField('postalCode') ? rawPostalCode : '',
        homePhone: allowField('homePhone') ? rawHomePhone : '',
        mobileNumber:
          allowField('mobileNumber') && mobileCol >= 0
            ? toEnglishDigits((row[mobileCol] ?? '').trim())
            : '',
        workPhone:
          allowField('workPhone') && phoneCol >= 0
            ? toEnglishDigits((row[phoneCol] ?? '').trim())
            : '',
        employmentType:
          (allowField('employmentType') ? parsedContract?.employmentType : null) ??
          'employed',
        customContractTitle: allowField('employmentType')
          ? parsedContract?.customContractTitle ?? ''
          : '',
        salaryCalculationMode:
          (allowField('salaryCalculationMode') ? parsedMode : null) ??
          'daily-divided',
        allowanceFlags: { ...DEFAULT_ALLOWANCE_FLAGS },
        baseMonthlySalary: baseSalary,
        contractBaseSalary: baseSalary,
        seniorityAllowance: allowField('seniorityAllowance')
          ? (parsedSeniority ?? 0)
          : 0,
        overtimeEligible:
          (allowField('overtimeEligible') ? parsedOvertimeEligible : null) ?? true,
        overtimeCalculationBase:
          (allowField('overtimeCalculationBase') ? parsedOvertimeMode : null) ??
          'base-only',
        customOvertimeBase: allowField('customOvertimeBase')
          ? (parsedCustomOvertime ?? 0)
          : 0,
        insuranceBaseCap: allowField('insuranceBaseCap')
          ? (parsedInsCap ?? 0)
          : 0,
        manualSalaries: [baseSalary, 0, 0, 0, 0, 0, 0, 0],
        customTierAmounts: {},
        changeHistory: [],
        maritalStatus:
          (allowField('maritalStatus') ? parsedMarital : null) ?? 'single',
        childrenCount: allowField('childrenCount')
          ? Math.max(0, Math.round(parsedChildren ?? 0))
          : 0,
        bankName:
          (allowField('bankName') ? rawBankName : '') ||
          newDetectedBank ||
          'بانک ملی ایران',
        bankAccount: newBankAcc,
        secondaryBankName:
          (allowField('secondaryBankName') ? rawSecondaryBankName : '') ||
          newDetectedSecondaryBank ||
          '',
        secondaryBankAccount: newSecondaryBankAcc,
        hireDate:
          allowField('hireDate') && hireDateCol >= 0 && row[hireDateCol]?.trim()
            ? toEnglishDigits(row[hireDateCol].trim())
            : '1405/01/01',
        isActive: (allowField('isActive') ? parsedActive : null) ?? true,
      };
      workingList.push(newEmp);
      if (codeToUse.trim()) {
        lookup.byCode.set(codeToUse.trim().toLowerCase(), newEmp);
      }
      if (newEmp.nationalId.trim()) {
        lookup.byNationalId.set(newEmp.nationalId.trim().toLowerCase(), newEmp);
      }
      const newEmpInsKey = normalizeIdentityKey(newEmp.insuranceNumber);
      if (newEmpInsKey) {
        lookup.byInsuranceNumber.set(newEmpInsKey, newEmp);
      }
      const newAccKey = normalizeIdentityKey(newEmp.bankAccount);
      if (newAccKey) {
        byBankAccount.set(newAccKey, newEmp);
        lookup.byBankAccount.set(newAccKey, newEmp);
      }
      const normFullNameKey = normalizePersonNameKey(rawFullName);
      if (normFullNameKey) {
        lookup.byName.set(normFullNameKey, newEmp);
      }
      const compactFullKey = compactPersianNameKey(rawFullName);
      if (compactFullKey) {
        lookup.byCompactName.set(compactFullKey, newEmp);
      }
      createdCount += 1;
    }
  }

  return {
    updatedEmployees: workingList,
    createdCount,
    updatedCount,
    skippedCount,
    removedDuplicatesCount,
    conflicts,
  };
}

export interface PayrollReportImportResult {
  updatedEmployees: Employee[];
  timesheetsToUpsert: MonthlyTimesheet[];
  matchedCount: number;
  contractUpdatedCount: number;
  timesheetUpdatedCount: number;
  skippedCount: number;
  totalAmount?: number;
}

/**
 * Imports a Payroll Report Excel/CSV file exported from ReportsPage (`buildPayrollReportXlsx`,
 * `generatePayrollCsv`, or `ParametricReportBuilder`) back into the ledger, applying
 * نوع قرارداد (`employmentType`), optional `حقوق پایه قرارداد`, and period attendance/variable columns.
 */
export function importPayrollReportFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  existingTimesheets: ReadonlyArray<MonthlyTimesheet>,
  periodKey: string
): PayrollReportImportResult {
  if (rows.length === 0) {
    return {
      updatedEmployees: [...employees],
      timesheetsToUpsert: [],
      matchedCount: 0,
      contractUpdatedCount: 0,
      timesheetUpdatedCount: 0,
      skippedCount: 0,
      totalAmount: 0,
    };
  }

  const lookup = buildEmployeeLookup(employees);
  const tsMap = new Map<string, MonthlyTimesheet>();
  for (const ts of existingTimesheets) {
    if (ts.periodKey === periodKey) {
      tsMap.set(ts.employeeId, ts);
    }
  }

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h.includes('کد پرسنلی') || h.includes('شماره کارمندی'))) score += 2;
    if (normCells.some((h) => h.includes('نام و نام خانوادگی') || h === 'نام')) score += 2;
    if (normCells.some((h) => h.includes('قرارداد') || h.includes('کارکرد') || h.includes('اضافه'))) score += 1;
    return score;
  });

  const headers = rows[headerRowIdx].map((c) => normalizeHeaderText(c));
  const codeCol = headers.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی')
  );
  const nationalIdCol = headers.findIndex((h) => h.includes('کد ملی'));
  const firstNameCol = headers.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = headers.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = headers.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameCol < 0 &&
        lastNameCol < 0 &&
        h.includes('نام') &&
        !h.includes('بانک') &&
        !h.includes('دپارتمان'))
  );

  const contractCol = headers.findIndex((h) => h.includes('قرارداد'));
  const deptCol = headers.findIndex((h) => h.includes('دپارتمان') || h === 'واحد');
  const jobCol = headers.findIndex((h) => h.includes('عنوان شغلی') || h === 'سمت');
  const workLocCol = headers.findIndex(
    (h) => h.includes('محل خدمت') && !h.includes('مرکز') && !h.includes('استان')
  );
  const contractBaseCol = headers.findIndex((h) => h.includes('حقوق پایه قرارداد'));

  const daysCol = headers.findIndex(
    (h) => h.includes('کارکرد موثر') || h === 'کارکرد' || h.includes('کارکرد (روز)')
  );
  const soroushCol = headers.findIndex(
    (h) =>
      (h.includes('حقوق واردشده') || h.includes('سروش')) &&
      !h.includes('قرارداد')
  );
  const overtimeHoursCol = headers.findIndex(
    (h) =>
      (h.includes('اضافه کار') || h.includes('اضافه‌کار')) &&
      !h.includes('مبلغ') &&
      !h.includes('شیفت') &&
      !h.includes('مبنای') &&
      !h.includes('شامل')
  );
  const holidayHoursCol = headers.findIndex(
    (h) => h.includes('تعطیل') && !h.includes('مبلغ')
  );
  const nightHoursCol = headers.findIndex(
    (h) => h.includes('شب') && !h.includes('مبلغ')
  );
  const missionCol = headers.findIndex(
    (h) => h.includes('ماموریت') && !h.includes('پاداش و ماموریت') && !h.includes('ساعت')
  );
  const bonusCol = headers.findIndex(
    (h) => h === 'پاداش' || (h.startsWith('پاداش') && !h.includes('ماموریت'))
  );
  const otherAllowCol = headers.findIndex((h) => h.includes('سایر مزایا'));
  const advanceCol = headers.findIndex(
    (h) => (h === 'مساعده' || h.startsWith('مساعده (')) && !h.includes('سایر کسورات')
  );
  const otherDedCol = headers.findIndex(
    (h) => h.includes('سایر کسورات') && !h.includes('مساعده')
  );

  const hasHeader =
    codeCol >= 0 ||
    nationalIdCol >= 0 ||
    fullNameCol >= 0 ||
    firstNameCol >= 0 ||
    lastNameCol >= 0 ||
    contractCol >= 0;

  if (!hasHeader) {
    return {
      updatedEmployees: [...employees],
      timesheetsToUpsert: [],
      matchedCount: 0,
      contractUpdatedCount: 0,
      timesheetUpdatedCount: 0,
      skippedCount: rows.length,
    };
  }

  const workingEmployees = employees.map((e) => ({ ...e }));
  const empIndexById = new Map<string, number>();
  workingEmployees.forEach((e, idx) => empIndexById.set(e.id, idx));

  const upsertedTimesheets = new Map<string, MonthlyTimesheet>();
  let matchedCount = 0;
  let contractUpdatedCount = 0;
  let timesheetUpdatedCount = 0;
  let skippedCount = 0;

  for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    const rawCode =
      codeCol >= 0 ? toEnglishDigits((row[codeCol] ?? '').trim()).toLowerCase() : '';
    const rawNationalId =
      nationalIdCol >= 0
        ? toEnglishDigits((row[nationalIdCol] ?? '').trim()).toLowerCase()
        : '';

    let rawName = '';
    let rawLastName = '';
    if (firstNameCol >= 0 && lastNameCol >= 0 && firstNameCol !== lastNameCol) {
      const fn = (row[firstNameCol] ?? '').trim();
      const ln = (row[lastNameCol] ?? '').trim();
      rawName = `${fn} ${ln}`.trim();
      rawLastName = ln;
    } else if (fullNameCol >= 0) {
      rawName = (row[fullNameCol] ?? '').trim();
      rawLastName = rawName;
    }

    const col0Norm = normalizeHeaderText(row[0] ?? '');
    const nameNorm = normalizeHeaderText(rawName);
    if (
      col0Norm.startsWith('جمع کل') ||
      col0Norm === 'جمع' ||
      nameNorm.startsWith('جمع کل') ||
      nameNorm.startsWith('مجموع')
    ) {
      continue;
    }

    const emp = findMatchedEmployee(
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      rawLastName
    );
    if (!emp) {
      skippedCount += 1;
      continue;
    }

    const empIdx = empIndexById.get(emp.id);
    if (empIdx === undefined) {
      skippedCount += 1;
      continue;
    }

    matchedCount += 1;
    const curEmp = workingEmployees[empIdx];
    let nextEmp: Employee = { ...curEmp };

    const rawContract = contractCol >= 0 ? (row[contractCol] ?? '').trim() : '';
    if (rawContract) {
      const parsedContract = parseEmploymentTypeText(rawContract);
      const nextCustomTitle =
        parsedContract.employmentType === 'custom'
          ? parsedContract.customContractTitle ?? curEmp.customContractTitle ?? ''
          : '';
      if (
        nextEmp.employmentType !== parsedContract.employmentType ||
        (parsedContract.employmentType === 'custom' &&
          (nextEmp.customContractTitle ?? '') !== nextCustomTitle)
      ) {
        contractUpdatedCount += 1;
      }
      nextEmp = {
        ...nextEmp,
        employmentType: parsedContract.employmentType,
        customContractTitle: nextCustomTitle,
      };
    }

    if (deptCol >= 0 && (row[deptCol] ?? '').trim()) {
      nextEmp.department = row[deptCol].trim();
    }
    if (jobCol >= 0 && (row[jobCol] ?? '').trim()) {
      nextEmp.jobTitle = row[jobCol].trim();
    }
    if (workLocCol >= 0 && (row[workLocCol] ?? '').trim()) {
      nextEmp.workLocation = row[workLocCol].trim();
    }
    if (contractBaseCol >= 0 && (row[contractBaseCol] ?? '').trim() !== '') {
      const parsedBase = parseExcelNumber(row[contractBaseCol]);
      nextEmp.contractBaseSalary = parsedBase;
      nextEmp.baseMonthlySalary = parsedBase;
    }

    workingEmployees[empIdx] = nextEmp;

    const hasTimesheetCol =
      daysCol >= 0 ||
      soroushCol >= 0 ||
      overtimeHoursCol >= 0 ||
      holidayHoursCol >= 0 ||
      nightHoursCol >= 0 ||
      missionCol >= 0 ||
      bonusCol >= 0 ||
      otherAllowCol >= 0 ||
      advanceCol >= 0 ||
      otherDedCol >= 0;

    if (hasTimesheetCol) {
      const baseTs =
        upsertedTimesheets.get(emp.id) ??
        tsMap.get(emp.id) ??
        createEmptyTimesheet(emp.id, periodKey);
      const updatedTs: MonthlyTimesheet = {
        ...baseTs,
        workingDays:
          daysCol >= 0 && (row[daysCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[daysCol])
            : baseTs.workingDays,
        enteredSalary:
          soroushCol >= 0 && (row[soroushCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[soroushCol])
            : baseTs.enteredSalary,
        overtimeHours:
          overtimeHoursCol >= 0 && (row[overtimeHoursCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[overtimeHoursCol])
            : baseTs.overtimeHours,
        holidayHours:
          holidayHoursCol >= 0 && (row[holidayHoursCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[holidayHoursCol])
            : baseTs.holidayHours,
        nightShiftHours:
          nightHoursCol >= 0 && (row[nightHoursCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[nightHoursCol])
            : baseTs.nightShiftHours,
        missionAllowance:
          missionCol >= 0 && (row[missionCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[missionCol])
            : baseTs.missionAllowance,
        bonus:
          bonusCol >= 0 && (row[bonusCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[bonusCol])
            : baseTs.bonus,
        otherAllowances:
          otherAllowCol >= 0 && (row[otherAllowCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[otherAllowCol])
            : baseTs.otherAllowances,
        advancePayment:
          advanceCol >= 0 && (row[advanceCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[advanceCol])
            : baseTs.advancePayment,
        otherDeductions:
          otherDedCol >= 0 && (row[otherDedCol] ?? '').trim() !== ''
            ? parseExcelNumber(row[otherDedCol])
            : baseTs.otherDeductions,
      };
      upsertedTimesheets.set(emp.id, updatedTs);
      timesheetUpdatedCount += 1;
    }
  }

  return {
    updatedEmployees: workingEmployees,
    timesheetsToUpsert: Array.from(upsertedTimesheets.values()),
    matchedCount,
    contractUpdatedCount,
    timesheetUpdatedCount,
    skippedCount,
  };
}

function parsePeriodKeyText(raw: string, fallbackPeriodKey: string): string {
  const cleaned = toEnglishDigits(raw.trim());
  if (!cleaned) return fallbackPeriodKey;

  const isoMatch = cleaned.match(/(\d{4})\s*[-/]\s*(\d{1,2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 1350 && year <= 1500 && month >= 1 && month <= 12) {
      return formatPeriodKey({ year, month });
    }
  }

  for (const jm of JALALI_MONTHS) {
    if (cleaned.includes(jm.label)) {
      const yearMatch = cleaned.match(/1[34]\d{2}/);
      const fallbackYear = Number(fallbackPeriodKey.split('-')[0]) || 1405;
      const year = yearMatch ? Number(yearMatch[0]) : fallbackYear;
      return formatPeriodKey({ year, month: jm.value });
    }
  }

  return fallbackPeriodKey;
}

function extractHoursFromPayslipLabel(label: string): number | null {
  const normalized = toEnglishDigits(label);
  const parenMatch = normalized.match(/\(([\d.]+)\s*(?:ساعت|روز)?\)/);
  if (parenMatch) {
    const num = Number(parenMatch[1]);
    return Number.isFinite(num) ? num : null;
  }
  const numMatch = normalized.match(/([\d.]+)\s*(?:ساعت|روز)/);
  if (numMatch) {
    const num = Number(numMatch[1]);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/**
 * Imports payslip Excel files back into employee/timesheet records:
 * 1. Formal single-employee payslip exported via `buildEmployeePayslipXlsx`
 * 2. Batch payslips / multi-month or single-month report sheets (`buildBatchPayslipsXlsx`, `buildPayrollReportXlsx`)
 */
export function importPayslipsFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  existingTimesheets: ReadonlyArray<MonthlyTimesheet>,
  fallbackPeriodKey: string
): PayrollReportImportResult {
  if (rows.length === 0) {
    return {
      updatedEmployees: [...employees],
      timesheetsToUpsert: [],
      matchedCount: 0,
      contractUpdatedCount: 0,
      timesheetUpdatedCount: 0,
      skippedCount: 0,
    };
  }

  const lookup = buildEmployeeLookup(employees);

  // Detect formal single-employee payslip layout (`buildEmployeePayslipXlsx`)
  const row0Norm = normalizeHeaderText(rows[0]?.[0] ?? '');
  const row1LabelNorm = normalizeHeaderText(rows[1]?.[0] ?? '');
  const isSingleFormalPayslip =
    row0Norm.includes('فیش حقوق') ||
    (row1LabelNorm.includes('نام و نام خانوادگی') && rows.length >= 6);

  if (isSingleFormalPayslip) {
    const bannerPeriod = parsePeriodKeyText(rows[0]?.[0] ?? '', fallbackPeriodKey);
    const fullName = (rows[1]?.[1] ?? '').trim();
    const codesRaw = toEnglishDigits((rows[1]?.[3] ?? '').trim());
    const [rawCodePart = '', rawNatPart = ''] = codesRaw.split('/').map((s) => s.trim());

    const matchedEmp = findMatchedEmployee(
      lookup,
      rawCodePart.toLowerCase(),
      rawNatPart.toLowerCase(),
      fullName,
      splitPersianFullName(fullName).lastName
    );
    if (!matchedEmp) {
      return {
        updatedEmployees: [...employees],
        timesheetsToUpsert: [],
        matchedCount: 0,
        contractUpdatedCount: 0,
        timesheetUpdatedCount: 0,
        skippedCount: 1,
      };
    }

    const existingTs =
      existingTimesheets.find(
        (t) => t.employeeId === matchedEmp.id && t.periodKey === bannerPeriod
      ) ?? createEmptyTimesheet(matchedEmp.id, bannerPeriod);

    let nextTs: MonthlyTimesheet = { ...existingTs };
    let nextEmp: Employee = { ...matchedEmp };
    let contractUpdatedCount = 0;

    // Row 3 (index 2): contract label
    const contractCell = (rows[2]?.[3] ?? '').split('—')[0]?.trim() ?? '';
    if (contractCell) {
      const parsedContract = parseEmploymentTypeText(contractCell);
      if (nextEmp.employmentType !== parsedContract.employmentType) {
        contractUpdatedCount = 1;
      }
      nextEmp = {
        ...nextEmp,
        employmentType: parsedContract.employmentType,
        customContractTitle:
          parsedContract.employmentType === 'custom'
            ? parsedContract.customContractTitle ?? nextEmp.customContractTitle ?? ''
            : '',
      };
    }

    // Row 4 (index 3): کارکرد مؤثر دوره
    const daysCell = rows[3]?.[1] ?? '';
    const parsedEffectiveDays = extractHoursFromPayslipLabel(daysCell);
    if (parsedEffectiveDays !== null && parsedEffectiveDays > 0) {
      nextTs.workingDays = parsedEffectiveDays;
    }

    // Ledger & Summary rows starting from index 6
    for (let r = 6; r < rows.length; r += 1) {
      const row = rows[r];
      if (!row) continue;
      const earnLabel = normalizeHeaderText(row[0] ?? '');
      const earnVal = parseExcelNumber(row[1] ?? '');
      const dedLabel = normalizeHeaderText(row[2] ?? '');
      const dedVal = parseExcelNumber(row[3] ?? '');

      if (earnLabel.includes('اضافه کار') || earnLabel.includes('اضافه‌کار')) {
        const hrs = extractHoursFromPayslipLabel(row[0] ?? '');
        if (hrs !== null) nextTs.overtimeHours = hrs;
      } else if (earnLabel.includes('تعطیل')) {
        const hrs = extractHoursFromPayslipLabel(row[0] ?? '');
        if (hrs !== null) nextTs.holidayHours = hrs;
      } else if (earnLabel.includes('شب کاری') || earnLabel.includes('شب‌کاری')) {
        const hrs = extractHoursFromPayslipLabel(row[0] ?? '');
        if (hrs !== null) nextTs.nightShiftHours = hrs;
      } else if (earnLabel.includes('شیفت روز') || earnLabel.includes('نوبت کاری')) {
        const hrs = extractHoursFromPayslipLabel(row[0] ?? '');
        if (hrs !== null) nextTs.dayShiftHours = hrs;
      } else if (earnLabel.includes('ماموریت')) {
        nextTs.missionAllowance = earnVal;
      } else if (earnLabel.includes('پاداش') || earnLabel.includes('کارانه')) {
        nextTs.bonus = earnVal;
      } else if (earnLabel.includes('سایر مزایا')) {
        nextTs.otherAllowances = earnVal;
      } else if (earnLabel.includes('توضیحات فیش') && (row[1] ?? '').trim()) {
        nextTs.note = (row[1] ?? '').trim();
      }

      if (dedLabel.includes('مساعده')) {
        nextTs.advancePayment = dedVal;
      } else if (dedLabel.includes('سایر کسورات')) {
        nextTs.otherDeductions = dedVal;
      }
    }

    const updatedEmployees = employees.map((e) =>
      e.id === matchedEmp.id ? nextEmp : e
    );

    return {
      updatedEmployees,
      timesheetsToUpsert: [nextTs],
      matchedCount: 1,
      contractUpdatedCount,
      timesheetUpdatedCount: 1,
      skippedCount: 0,
    };
  }

  // Batch table mode (supports multi-period files via optional `دوره` column)
  const headers = rows[0].map((c) => normalizeHeaderText(c));
  const periodCol = headers.findIndex(
    (h) => h === 'دوره' || h === 'کد دوره' || h.includes('دوره مالی')
  );

  if (periodCol < 0) {
    return importPayrollReportFromRows(
      rows,
      employees,
      existingTimesheets,
      fallbackPeriodKey
    );
  }

  // Group rows by periodKey and delegate each group while preserving row header
  const grouped = new Map<string, string[][]>();
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;
    const col0Norm = normalizeHeaderText(row[0] ?? '');
    if (col0Norm.startsWith('جمع کل') || col0Norm === 'جمع') continue;
    const pKey = parsePeriodKeyText(row[periodCol] ?? '', fallbackPeriodKey);
    const list = grouped.get(pKey) ?? [];
    list.push([...row]);
    grouped.set(pKey, list);
  }

  let workingEmployees = [...employees];
  const mergedTsMap = new Map<string, MonthlyTimesheet>();
  let totalMatched = 0;
  let totalContracts = 0;
  let totalTsUpdated = 0;
  let totalSkipped = 0;

  for (const [pKey, pRows] of grouped.entries()) {
    const res = importPayrollReportFromRows(
      [rows[0], ...pRows],
      workingEmployees,
      existingTimesheets,
      pKey
    );
    workingEmployees = res.updatedEmployees;
    for (const ts of res.timesheetsToUpsert) {
      mergedTsMap.set(ts.id, ts);
    }
    totalMatched += res.matchedCount;
    totalContracts += res.contractUpdatedCount;
    totalTsUpdated += res.timesheetUpdatedCount;
    totalSkipped += res.skippedCount;
  }

  return {
    updatedEmployees: workingEmployees,
    timesheetsToUpsert: Array.from(mergedTsMap.values()),
    matchedCount: totalMatched,
    contractUpdatedCount: totalContracts,
    timesheetUpdatedCount: totalTsUpdated,
    skippedCount: totalSkipped,
  };
}

export interface ImportedEmploymentDecreeUpdate {
  employeeId: string;
  baseMonthlySalary: number;
  dailySeniority: number;
  seniorityAllowance: number;
  dailyFee: number;
  manualOneDayPay: number;
  overtimeCalculationBase: OvertimeBaseMode;
  customOvertimeBase: number;
  insuranceBaseCap: number;
  salaryCalculationMode: SalaryCalculationMode;
  allowanceFlags: EmployeeAllowanceFlags;
  decreeRegistered: boolean;
}

export interface EmploymentDecreeImportResult {
  updates: ImportedEmploymentDecreeUpdate[];
  matchedCount: number;
  skippedCount: number;
}

function parseBooleanFlagCell(raw: string | undefined): boolean | null {
  const norm = normalizeHeaderText(raw ?? '');
  if (!norm) return null;
  if (
    norm === 'خیر' ||
    norm === 'ندارد' ||
    norm === '0' ||
    norm === 'no' ||
    norm === 'false' ||
    norm.includes('عدم') ||
    norm.includes('غیرمشمول')
  ) {
    return false;
  }
  if (
    norm === 'بله' ||
    norm === 'دارد' ||
    norm === '1' ||
    norm === 'yes' ||
    norm === 'true' ||
    norm.includes('مشمول') ||
    norm.includes('ثبت')
  ) {
    return true;
  }
  return null;
}

function parseDecreeRegistrationCell(raw: string | undefined): boolean | null {
  const norm = normalizeHeaderText(raw ?? '');
  if (!norm) return null;
  if (
    norm.includes('عدم ثبت') ||
    norm.includes('ثبت نشده') ||
    norm === 'خیر' ||
    norm === '0' ||
    norm === 'no' ||
    norm === 'false'
  ) {
    return false;
  }
  if (
    norm.includes('ثبت شده') ||
    norm.includes('ثبت‌شده') ||
    norm === 'ثبت' ||
    norm === 'بله' ||
    norm === '1' ||
    norm === 'yes' ||
    norm === 'true'
  ) {
    return true;
  }
  return null;
}

/**
 * Imports Employment Decrees (احکام استخدامی) from Excel/CSV rows into EmploymentDecreeUpdate records.
 * Supports:
 * 1. Full round-trip workbook exported via `buildEmploymentDecreesXlsx`
 * 2. Partial Excel sheets containing کد پرسنلی / کد ملی / نام + any decree columns
 * 3. Headerless 3-to-5 column quick sheets:
 *    - `[کد پرسنلی, نام و نام خانوادگی, مبنای کارکرد, پایه سنوات روزانه, محاسبه حقوق روزانه]`
 *    - `[ردیف, نام و نام خانوادگی, مبنای کارکرد, پایه سنوات روزانه, محاسبه حقوق روزانه]`
 */
export function importEmploymentDecreesFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  periodDays = 30
): EmploymentDecreeImportResult {
  if (rows.length === 0) {
    return { updates: [], matchedCount: 0, skippedCount: 0 };
  }

  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  const lookup = buildEmployeeLookup(employees);

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h.includes('کد پرسنلی') || h.includes('شماره کارمندی') || h === 'کد')) score += 2;
    if (normCells.some((h) => h.includes('نام و نام خانوادگی') || h === 'نام' || h === 'نام خانوادگی')) score += 2;
    if (normCells.some((h) => h.includes('حقوق روزانه') || h.includes('سنوات') || h.includes('سقف بیمه'))) score += 2;
    return score;
  });

  const headers = rows[headerRowIdx].map((c) => normalizeHeaderText(c));
  const rowIndexCol = headers.findIndex((h) => h === 'ردیف' || h === 'شماره ردیف');
  const codeCol = headers.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی')
  );
  const nationalIdCol = headers.findIndex((h) => h.includes('کد ملی'));
  const firstNameCol = headers.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = headers.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = headers.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameCol < 0 &&
        lastNameCol < 0 &&
        h.includes('نام') &&
        !h.includes('بانک') &&
        !h.includes('دپارتمان'))
  );

  const regCol = headers.findIndex(
    (h) =>
      h.includes('وضعیت ثبت') ||
      h.includes('ثبت حکم') ||
      h === 'وضعیت حکم' ||
      h === 'ثبت'
  );
  const manualOneDayCol = headers.findIndex(
    (h) =>
      h.includes('محاسبه حقوق روزانه') ||
      h.includes('حقوق روزانه دستی') ||
      h.includes('یک روز کارکرد') ||
      (h.includes('حقوق روزانه') && !h.includes('سنوات'))
  );
  const monthlySeniorityCol = headers.findIndex(
    (h) =>
      h.includes('پایه سنوات ماهانه') ||
      (h.includes('سنوات') && h.includes('ماهانه'))
  );
  const dailySeniorityCol = headers.findIndex(
    (h) =>
      h.includes('پایه سنوات روزانه') ||
      (h.includes('سنوات') && h.includes('روزانه')) ||
      (h === 'پایه سنوات' && monthlySeniorityCol < 0) ||
      (h.includes('سنوات') && !h.includes('ماهانه') && !h.includes('مبنای') && monthlySeniorityCol < 0)
  );
  const dailyFeeCol = headers.findIndex(
    (h) =>
      h.includes('مبنای محاسبه کارکرد') ||
      h.includes('مبنای کارکرد') ||
      h.includes('حق الزحمه روزانه') ||
      h.includes('حق‌الزحمه روزانه') ||
      h === 'نرخ روزانه'
  );
  const overtimeModeCol = headers.findIndex(
    (h) => h.includes('مبنای اضافه کار') || h.includes('مبنای اضافه‌کار')
  );
  const customOvertimeCol = headers.findIndex(
    (h) =>
      h.includes('جایگزین اضافه کار') ||
      h.includes('جایگزین اضافه‌کار') ||
      h.includes('اضافه کار دلخواه')
  );
  const salaryModeCol = headers.findIndex((h) => h.includes('روش محاسبه'));
  const insCapCol = headers.findIndex((h) => h.includes('سقف بیمه'));
  const contractBaseCol = headers.findIndex(
    (h) =>
      h.includes('حقوق پایه حکم') ||
      h.includes('حقوق پایه قرارداد') ||
      (h.includes('حقوق پایه') && !h.includes('یک روز'))
  );

  const housingFlagCol = headers.findIndex((h) => h.includes('حق مسکن'));
  const foodFlagCol = headers.findIndex((h) => h.includes('بن خواربار') || h.includes('خواربار'));
  const maritalFlagCol = headers.findIndex((h) => h.includes('عائله') || h.includes('حق تاهل'));
  const childFlagCol = headers.findIndex((h) => h.includes('حق اولاد') || h.includes('حق فرزند'));
  const otherFixedFlagCol = headers.findIndex((h) => h.includes('سایر مزایای ثابت'));

  const strongDecreeHeaderCount = [
    rowIndexCol,
    codeCol,
    nationalIdCol,
    firstNameCol,
    lastNameCol,
    fullNameCol,
    regCol,
    manualOneDayCol,
    dailySeniorityCol,
    monthlySeniorityCol,
    dailyFeeCol,
    overtimeModeCol,
    insCapCol,
    contractBaseCol,
  ].filter((idx) => idx >= 0).length;

  const headerRowHasMoney =
    strongDecreeHeaderCount < 2 &&
    rows[headerRowIdx].some((c) => {
      const cleaned = toEnglishDigits(c.trim()).replace(/[,٬،\s]/g, '');
      return /^\d{4,}$/.test(cleaned);
    });

  const hasHeader =
    !headerRowHasMoney &&
    strongDecreeHeaderCount > 0;

  const startRow = hasHeader ? headerRowIdx + 1 : 0;
  const updateMap = new Map<string, ImportedEmploymentDecreeUpdate>();
  let skippedCount = 0;

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    let rawCode = '';
    let rawNationalId = '';
    let rawName = '';
    let rawLastName = '';

    if (hasHeader) {
      rawCode =
        codeCol >= 0
          ? toEnglishDigits((row[codeCol] ?? '').trim()).toLowerCase()
          : '';
      rawNationalId =
        nationalIdCol >= 0
          ? toEnglishDigits((row[nationalIdCol] ?? '').trim()).toLowerCase()
          : '';

      if (firstNameCol >= 0 && lastNameCol >= 0 && firstNameCol !== lastNameCol) {
        const fn = (row[firstNameCol] ?? '').trim();
        const ln = (row[lastNameCol] ?? '').trim();
        rawName = `${fn} ${ln}`.trim();
        rawLastName = ln;
      } else if (fullNameCol >= 0) {
        rawName = (row[fullNameCol] ?? '').trim();
        rawLastName = rawName;
      } else if (lastNameCol >= 0) {
        rawName = (row[lastNameCol] ?? '').trim();
        rawLastName = rawName;
      } else if (firstNameCol >= 0) {
        rawName = (row[firstNameCol] ?? '').trim();
      }
    } else {
      const col0Trim = toEnglishDigits((row[0] ?? '').trim()).toLowerCase();
      if (lookup.byCode.has(col0Trim)) {
        rawCode = col0Trim;
      }
      rawName = (row[1] ?? '').trim();
      rawLastName = rawName;
    }

    const col0Norm = normalizeHeaderText(row[0] ?? '');
    const nameNorm = normalizeHeaderText(rawName);
    if (
      rawCode.startsWith('جمع') ||
      col0Norm.startsWith('جمع کل') ||
      col0Norm === 'جمع' ||
      nameNorm.startsWith('جمع کل') ||
      nameNorm.startsWith('مجموع')
    ) {
      continue;
    }

    const emp = findMatchedEmployee(
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      rawLastName
    );
    if (!emp || !emp.isActive) {
      skippedCount += 1;
      continue;
    }

    const prevBase = resolveEmployeeContractBaseSalary(emp);
    const prevSeniority = resolveEmployeeSeniority(
      { ...emp, decreeRegistered: true },
      safeDays
    );
    const prevDailyFee = Math.max(0, Math.round(Number(emp.dailyFee) || 0));
    const prevManualOneDay = Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0));
    const prevOvertimeMode = getEffectiveOvertimeBaseMode(emp);
    const prevCustomOvertime = Math.max(0, Math.round(Number(emp.customOvertimeBase) || 0));
    const prevInsCap = Math.max(0, Math.round(Number(emp.insuranceBaseCap) || 0));
    const prevSalaryMode = getEffectiveSalaryMode(emp);
    const prevFlags = normalizeAllowanceFlags(emp.allowanceFlags);
    const prevRegistered = emp.decreeRegistered !== false;

    const existingUpdate = updateMap.get(emp.id);

    const hasCell = (col: number) => col >= 0 && (row[col] ?? '').trim() !== '';

    let dailyFee = existingUpdate?.dailyFee ?? prevDailyFee;
    let dailySeniority = existingUpdate?.dailySeniority ?? prevSeniority.dailySeniority;
    let manualOneDayPay = existingUpdate?.manualOneDayPay ?? prevManualOneDay;
    const prevDailyInfo = resolveEmployeeDecreeWorkDayRate(
      { ...emp, decreeRegistered: true },
      safeDays
    );

    if (hasHeader) {
      if (hasCell(dailyFeeCol)) {
        const parsedDailyFee = parseExcelNumber(row[dailyFeeCol]);
        dailyFee =
          prevDailyFee === 0 && parsedDailyFee === prevDailyInfo.autoDailyFee
            ? 0
            : parsedDailyFee;
      }
      if (hasCell(dailySeniorityCol)) {
        dailySeniority = parseExcelNumber(row[dailySeniorityCol]);
      } else if (hasCell(monthlySeniorityCol)) {
        const monthlyVal = parseExcelNumber(row[monthlySeniorityCol]);
        dailySeniority = monthlyVal > 0 ? Math.round(monthlyVal / safeDays) : 0;
      }
      if (hasCell(manualOneDayCol)) {
        const parsedManualOneDay = parseExcelNumber(row[manualOneDayCol]);
        manualOneDayPay =
          prevManualOneDay === 0 && parsedManualOneDay === prevDailyInfo.oneDayRate
            ? 0
            : parsedManualOneDay;
      }
    } else {
      // Headerless quick sheet: [code/rowIdx, name, dailyFee, dailySeniority?, manualOneDayPay?]
      if ((row[2] ?? '').trim() !== '') {
        dailyFee = parseExcelNumber(row[2]);
      }
      if ((row[3] ?? '').trim() !== '') {
        dailySeniority = parseExcelNumber(row[3]);
      }
      if ((row[4] ?? '').trim() !== '') {
        manualOneDayPay = parseExcelNumber(row[4]);
      }
    }

    const baseMonthlySalary = hasCell(contractBaseCol)
      ? parseExcelNumber(row[contractBaseCol])
      : existingUpdate?.baseMonthlySalary ?? prevBase;

    const parsedOvertimeMode = hasCell(overtimeModeCol)
      ? parseOvertimeBaseModeText(row[overtimeModeCol])
      : null;
    const overtimeCalculationBase =
      parsedOvertimeMode ?? existingUpdate?.overtimeCalculationBase ?? prevOvertimeMode;

    const customOvertimeBase =
      overtimeCalculationBase === 'custom'
        ? hasCell(customOvertimeCol)
          ? parseExcelNumber(row[customOvertimeCol])
          : existingUpdate?.customOvertimeBase ?? prevCustomOvertime
        : 0;

    const insuranceBaseCap = hasCell(insCapCol)
      ? parseExcelNumber(row[insCapCol])
      : existingUpdate?.insuranceBaseCap ?? prevInsCap;

    const parsedSalaryMode = hasCell(salaryModeCol)
      ? parseSalaryModeText(row[salaryModeCol])
      : null;
    const salaryCalculationMode =
      parsedSalaryMode ?? existingUpdate?.salaryCalculationMode ?? prevSalaryMode;

    const parsedRegistered = hasCell(regCol)
      ? parseDecreeRegistrationCell(row[regCol])
      : null;
    const decreeRegistered =
      parsedRegistered ??
      (hasHeader ? true : existingUpdate?.decreeRegistered ?? prevRegistered);

    const nextFlags: EmployeeAllowanceFlags = {
      ...(existingUpdate?.allowanceFlags ?? prevFlags),
    };
    const housingFlag = hasCell(housingFlagCol)
      ? parseBooleanFlagCell(row[housingFlagCol])
      : null;
    if (housingFlag !== null) nextFlags.housing = housingFlag;

    const foodFlag = hasCell(foodFlagCol) ? parseBooleanFlagCell(row[foodFlagCol]) : null;
    if (foodFlag !== null) nextFlags.food = foodFlag;

    const maritalFlag = hasCell(maritalFlagCol)
      ? parseBooleanFlagCell(row[maritalFlagCol])
      : null;
    if (maritalFlag !== null) nextFlags.marital = maritalFlag;

    const childFlag = hasCell(childFlagCol) ? parseBooleanFlagCell(row[childFlagCol]) : null;
    if (childFlag !== null) nextFlags.child = childFlag;

    const otherFixedFlag = hasCell(otherFixedFlagCol)
      ? parseBooleanFlagCell(row[otherFixedFlagCol])
      : null;
    if (otherFixedFlag !== null) nextFlags.otherFixed = otherFixedFlag;

    updateMap.set(emp.id, {
      employeeId: emp.id,
      baseMonthlySalary,
      dailySeniority,
      seniorityAllowance: dailySeniority * safeDays,
      dailyFee,
      manualOneDayPay,
      overtimeCalculationBase,
      customOvertimeBase,
      insuranceBaseCap,
      salaryCalculationMode,
      allowanceFlags: nextFlags,
      decreeRegistered,
    });
  }

  const updates = Array.from(updateMap.values());
  return {
    updates,
    matchedCount: updates.length,
    skippedCount,
  };
}

export type SingleTierTarget =
  | { kind: 'standard'; tierIndex: number; label: string }
  | { kind: 'custom'; label: string }
  | { kind: 'auto-from-file'; fallbackLabel?: string };

export interface SingleTierImportResult {
  updatedEmployees: Employee[];
  resolvedTierLabel: string;
  resolvedStandardTierIndex: number | null;
  matchedEmployeeCount: number;
  updatedCount: number;
  skippedRowsCount: number;
  totalAmount: number;
  previewRows: Array<{
    label: string;
    detail: string;
    amount: number;
    badge?: string;
  }>;
  issues: TierImportIssue[];
}

function isStrictNumericOrZeroCell(raw: string): boolean {
  const cleaned = toEnglishDigits(raw.trim())
    .replace(/(تومان|تومن|ریال|رس)/gi, '')
    .replace(/[,٬،\s_\u200c\-]+/g, '');
  if (!cleaned) return false;
  return /^\d+(\.\d+)?$/.test(cleaned);
}

/**
 * Imports a single Salary Tier / Row (e.g. تولید صدا, خبر, or a custom معاونت/ردیف)
 * from Excel/CSV rows and merges ONLY that row into each matched employee while preserving
 * all other 7 standard tiers and custom tiers untouched.
 */
export function importSingleTierFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  target: SingleTierTarget,
  options?: {
    existingTiersByEmpId?: Map<string, SalaryTierTuple>;
    existingCustomTiersByEmpId?: Map<string, Record<string, number>>;
  }
): SingleTierImportResult {
  const fallbackName =
    target.kind === 'standard'
      ? SALARY_TIER_LABELS[target.tierIndex] ?? target.label
      : target.kind === 'custom'
        ? target.label.replace(/\s+/g, ' ').trim() || 'ردیف اختصاصی'
        : target.fallbackLabel?.replace(/\s+/g, ' ').trim() || '';

  if (rows.length === 0) {
    return {
      updatedEmployees: [...employees],
      resolvedTierLabel: fallbackName || 'ردیف جدید',
      resolvedStandardTierIndex:
        target.kind === 'standard' ? target.tierIndex : null,
      matchedEmployeeCount: 0,
      updatedCount: 0,
      skippedRowsCount: 0,
      totalAmount: 0,
      previewRows: [],
      issues: [],
    };
  }

  const lookup = buildEmployeeLookup(employees);

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h.includes('کد پرسنلی') || h.includes('شماره کارمندی') || h === 'کد')) score += 2;
    if (normCells.some((h) => h.includes('کد ملی'))) score += 2;
    if (normCells.some((h) => h.includes('نام و نام خانوادگی') || h === 'نام' || h === 'نام خانوادگی')) score += 2;
    if (normCells.some((h) => h.includes('مبلغ') || h.includes('حقوق') || h === 'جمع کل')) score += 2;
    if (normCells.some((h) => h.includes('ردیف حقوق') || h.includes('محل خدمت') || h === 'واحد')) score += 1;
    return score;
  });

  const rawHeaders = rows[headerRowIdx] ?? [];
  const headers = rawHeaders.map((c) => normalizeHeaderText(c));

  const codeCol = headers.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی')
  );
  const nationalIdCol = headers.findIndex((h) => h.includes('کد ملی'));
  const firstNameCol = headers.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = headers.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = headers.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameCol < 0 && lastNameCol < 0 && h === 'نام')
  );
  const tierTitleCol = headers.findIndex(
    (h) =>
      h.includes('ردیف حقوق') ||
      h === 'واحد' ||
      h === 'حوزه' ||
      h.includes('محل خدمت') ||
      h.includes('معاونت')
  );

  // Locate target amount column: explicit tier header match -> مبلغ (...) -> مبلغ -> جمع کل
  const normTargetLabel = fallbackName ? normalizeHeaderText(fallbackName) : '';
  let amountCol = -1;
  if (normTargetLabel) {
    amountCol = headers.findIndex(
      (h) => h === normTargetLabel || h === `مبلغ ${normTargetLabel}` || h.includes(`مبلغ ${normTargetLabel}`)
    );
  }
  if (amountCol < 0) {
    amountCol = headers.findIndex(
      (h) =>
        h === 'مبلغ' ||
        h.startsWith('مبلغ ') ||
        h.includes('حق الزحمه') ||
        h.includes('مبلغ حقوق') ||
        h.includes('پرداختی') ||
        h === 'ریال' ||
        h === 'تومان'
    );
  }
  if (amountCol < 0) {
    amountCol = headers.findIndex(
      (h) => h === 'جمع کل' || h === 'مجموع' || h === 'جمع'
    );
  }
  if (amountCol < 0 && target.kind === 'standard') {
    const labelNorm = normalizeHeaderText(SALARY_TIER_LABELS[target.tierIndex] ?? '');
    amountCol = headers.findIndex((h) => h === labelNorm || h.includes(labelNorm));
  }

  const recognizedHeadersCount = [
    codeCol,
    nationalIdCol,
    firstNameCol,
    lastNameCol,
    fullNameCol,
    amountCol,
    tierTitleCol,
  ].filter((idx) => idx >= 0).length;

  const firstRowLooksNumeric =
    recognizedHeadersCount < 2 &&
    rawHeaders.some((c) => looksMoneyOrNumberCell(c) && parseExcelNumber(c) >= 1000);
  const hasHeader = !firstRowLooksNumeric && recognizedHeadersCount >= 2;

  // Determine final tier label & index
  let resolvedLabel = fallbackName;
  if (!resolvedLabel && amountCol >= 0) {
    const rawAmtHeader = (rawHeaders[amountCol] ?? '').trim();
    const parenMatch = rawAmtHeader.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1]?.trim()) {
      resolvedLabel = parenMatch[1].replace(/\s+/g, ' ').trim();
    }
  }
  if (!resolvedLabel && hasHeader && tierTitleCol >= 0) {
    for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
      const candidate = (rows[r]?.[tierTitleCol] ?? '').replace(/\s+/g, ' ').trim();
      if (candidate && !candidate.startsWith('جمع')) {
        resolvedLabel = candidate;
        break;
      }
    }
  }
  if (!resolvedLabel) {
    resolvedLabel = 'ردیف جدید اکسل';
  }

  let resolvedStandardIdx: number | null = null;
  if (target.kind === 'standard') {
    resolvedStandardIdx = target.tierIndex;
    resolvedLabel = SALARY_TIER_LABELS[target.tierIndex] ?? resolvedLabel;
  } else {
    const strictIdx = resolveStrictTierIndexFromLocation(resolvedLabel);
    if (strictIdx !== null) {
      resolvedStandardIdx = strictIdx;
      resolvedLabel = SALARY_TIER_LABELS[strictIdx];
    }
  }

  const startRow = hasHeader ? headerRowIdx + 1 : 0;
  const parsedAmountByEmpId = new Map<string, number>();
  const issues: TierImportIssue[] = [];
  let skippedRowsCount = 0;

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    let rawCode = '';
    let rawNationalId = '';
    let fn = '';
    let ln = '';
    let rawName = '';
    let effAmtCol = amountCol;

    if (hasHeader) {
      rawCode =
        codeCol >= 0
          ? toEnglishDigits((row[codeCol] ?? '').trim()).toLowerCase()
          : '';
      rawNationalId =
        nationalIdCol >= 0
          ? toEnglishDigits((row[nationalIdCol] ?? '').trim()).toLowerCase()
          : '';
      fn = firstNameCol >= 0 ? (row[firstNameCol] ?? '').trim() : '';
      ln = lastNameCol >= 0 ? (row[lastNameCol] ?? '').trim() : '';
      rawName =
        firstNameCol >= 0 && lastNameCol >= 0 && firstNameCol !== lastNameCol
          ? `${fn} ${ln}`.trim()
          : fullNameCol >= 0
            ? (row[fullNameCol] ?? '').trim()
            : ln || fn;
    } else {
      // Headerless quick formats:
      // [code, fullName, amount] or [rowIdx, fullName, amount] or [code, first, last, amount]
      const c0 = (row[0] ?? '').trim();
      const c0Code = toEnglishDigits(c0).toLowerCase();
      if (lookup.byCode.has(c0Code)) {
        rawCode = c0Code;
      }
      if (row.length >= 4 && !looksMoneyOrNumberCell(row[2]) && looksMoneyOrNumberCell(row[3])) {
        fn = (row[1] ?? '').trim();
        ln = (row[2] ?? '').trim();
        rawName = `${fn} ${ln}`.trim();
        effAmtCol = 3;
      } else {
        rawName = (row[1] ?? '').trim();
        ln = rawName;
        effAmtCol = 2;
      }
    }

    const row0Norm = normalizeHeaderText(row[0] ?? '');
    const nameNorm = normalizeHeaderText(rawName);
    if (
      rawCode.startsWith('جمع') ||
      row0Norm.startsWith('جمع کل') ||
      row0Norm === 'جمع' ||
      nameNorm.startsWith('جمع کل') ||
      nameNorm.startsWith('مجموع')
    ) {
      continue;
    }

    const matchEval = findEmployeeMatchWithConfidence(
      employees,
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      ln,
      '',
      fn && ln ? `${ln} ${fn}`.trim() : '',
      fn
    );
    const emp = matchEval.employee;
    const excelRowNum = r + 1;
    const rawAmtCell = effAmtCol >= 0 ? (row[effAmtCol] ?? '').trim() : '';

    if (!emp) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: excelRowNum,
        location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
        rawName: rawName || rawCode || 'خالی',
        rawAmountText: rawAmtCell || 'خالی',
        reason:
          matchEval.status === 'close-candidates' && matchEval.candidates.length > 0
            ? `نام «${rawName}» با چند کارمند شباهت نزدیک دارد (${matchEval.candidates
                .slice(0, 3)
                .map((c) => c.fullName)
                .join('، ')}).`
            : `کارمند «${rawName || rawCode || 'خالی'}» در فهرست پرسنل یافت نشد.`,
      });
      continue;
    }

    if (!emp.isActive) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: excelRowNum,
        location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
        rawName: emp.fullName,
        rawAmountText: rawAmtCell || 'خالی',
        reason: `کارمند «${emp.fullName}» غیرفعال است و در جدول حقوق لحاظ نمی‌شود.`,
      });
      continue;
    }

    if (!rawAmtCell) {
      // Blank cell in a template leaves existing value untouched
      continue;
    }

    if (!isStrictNumericOrZeroCell(rawAmtCell)) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: excelRowNum,
        location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
        rawName: emp.fullName,
        rawAmountText: rawAmtCell,
        reason: `مبلغ «${rawAmtCell}» برای «${emp.fullName}» معتبر نیست.`,
      });
      continue;
    }

    const parsedAmount = Math.max(0, Math.round(parseExcelNumber(rawAmtCell)));
    parsedAmountByEmpId.set(emp.id, parsedAmount);
  }

  let updatedCount = 0;
  let totalAmount = 0;
  const previewRows: SingleTierImportResult['previewRows'] = [];

  const updatedEmployees = employees.map((emp) => {
    if (!parsedAmountByEmpId.has(emp.id)) return emp;
    const nextVal = parsedAmountByEmpId.get(emp.id)!;
    totalAmount += nextVal;

    const baseTiersFromOpt = options?.existingTiersByEmpId?.get(emp.id);
    const prevTiers: SalaryTierTuple = baseTiersFromOpt
      ? ([
          baseTiersFromOpt[0] ?? 0,
          baseTiersFromOpt[1] ?? 0,
          baseTiersFromOpt[2] ?? 0,
          baseTiersFromOpt[3] ?? 0,
          baseTiersFromOpt[4] ?? 0,
          baseTiersFromOpt[5] ?? 0,
          baseTiersFromOpt[6] ?? 0,
          baseTiersFromOpt[7] ?? 0,
        ] as SalaryTierTuple)
      : Array.isArray(emp.manualSalaries)
        ? ([
            Math.max(0, Math.round(Number(emp.manualSalaries[0]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[1]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[2]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[3]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[4]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[5]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[6]) || 0)),
            Math.max(0, Math.round(Number(emp.manualSalaries[7]) || 0)),
          ] as SalaryTierTuple)
        : ([0, 0, 0, 0, 0, 0, 0, 0] as SalaryTierTuple);

    const prevCustom = normalizeCustomTierAmounts(
      options?.existingCustomTiersByEmpId?.get(emp.id) ?? emp.customTierAmounts
    );

    const nextTiers: SalaryTierTuple = [...prevTiers] as SalaryTierTuple;
    const nextCustom: Record<string, number> = { ...prevCustom };
    let prevVal = 0;

    if (resolvedStandardIdx !== null) {
      prevVal = prevTiers[resolvedStandardIdx] ?? 0;
      nextTiers[resolvedStandardIdx] = nextVal;
    } else {
      prevVal = prevCustom[resolvedLabel] ?? 0;
      if (nextVal > 0) {
        nextCustom[resolvedLabel] = nextVal;
      } else {
        delete nextCustom[resolvedLabel];
      }
    }

    if (prevVal !== nextVal) {
      updatedCount += 1;
      previewRows.push({
        label: emp.fullName,
        detail: `${resolvedLabel}: ${formatMoney(prevVal)} ← ${formatMoney(nextVal)}`,
        amount: nextVal,
        badge: prevVal === 0 && nextVal > 0 ? 'ثبت جدید' : nextVal === 0 ? 'حذف/صفر' : 'ویرایش',
      });
    } else if (nextVal > 0) {
      previewRows.push({
        label: emp.fullName,
        detail: `${resolvedLabel}: بدون تغییر (${formatMoney(nextVal)})`,
        amount: nextVal,
      });
    }

    const total = sumManualSalaries(nextTiers) + sumCustomTierAmounts(nextCustom);
    return {
      ...emp,
      contractBaseSalary: emp.contractBaseSalary ?? emp.baseMonthlySalary,
      baseMonthlySalary: total,
      manualSalaries: nextTiers,
      customTierAmounts: nextCustom,
    };
  });

  return {
    updatedEmployees,
    resolvedTierLabel: resolvedLabel,
    resolvedStandardTierIndex: resolvedStandardIdx,
    matchedEmployeeCount: parsedAmountByEmpId.size,
    updatedCount,
    skippedRowsCount,
    totalAmount,
    previewRows,
    issues,
  };
}

export interface LoansImportResult {
  nextLoans: Loan[];
  createdCount: number;
  updatedCount: number;
  skippedRowsCount: number;
  totalMonthlyInstallment: number;
  totalRemainingBalance: number;
  previewRows: Array<{
    label: string;
    detail: string;
    amount: number;
    badge?: string;
  }>;
  issues: TierImportIssue[];
}

function parseLoanStatusText(raw: string): LoanStatus | null {
  const norm = normalizeHeaderText(raw);
  if (!norm) return null;
  if (norm.includes('تسویه') || norm === 'settled') return 'settled';
  if (norm.includes('متوقف') || norm.includes('توقف') || norm === 'paused') return 'paused';
  if (norm.includes('فعال') || norm.includes('بازپرداخت') || norm === 'active') return 'active';
  return null;
}

function normalizeImportedPeriodKey(raw: string, fallback: string): string {
  const cleaned = toEnglishDigits(raw.trim());
  if (!cleaned) return fallback;
  const slashMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})/);
  if (slashMatch) {
    const yr = Number(slashMatch[1]);
    const mo = Number(slashMatch[2]);
    if (yr >= 1350 && yr <= 1500 && mo >= 1 && mo <= 12) {
      return formatPeriodKey({ year: yr, month: mo });
    }
  }
  const matchedMonth = JALALI_MONTHS.find((m) => cleaned.includes(m.label));
  const yearMatch = cleaned.match(/(\d{4})/);
  if (matchedMonth && yearMatch) {
    return formatPeriodKey({ year: Number(yearMatch[1]), month: matchedMonth.value });
  }
  return fallback;
}

/**
 * Imports Loans & Deductions (مدیریت کسورات و وام کارمندان) from Excel/CSV rows.
 * Matches existing loans by (employeeId, title) to update, and creates new Loan items otherwise.
 */
export function importLoansDeductionsFromRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  employees: ReadonlyArray<Employee>,
  existingLoans: ReadonlyArray<Loan>,
  defaultPeriodKey = '1405-08'
): LoansImportResult {
  if (rows.length === 0) {
    return {
      nextLoans: [...existingLoans],
      createdCount: 0,
      updatedCount: 0,
      skippedRowsCount: 0,
      totalMonthlyInstallment: 0,
      totalRemainingBalance: 0,
      previewRows: [],
      issues: [],
    };
  }

  const lookup = buildEmployeeLookup(employees);

  const headerRowIdx = detectHeaderRowIndex(rows, (normCells) => {
    let score = 0;
    if (normCells.some((h) => h.includes('کد پرسنلی') || h.includes('شماره کارمندی') || h === 'کد')) score += 2;
    if (normCells.some((h) => h.includes('کد ملی'))) score += 2;
    if (normCells.some((h) => h.includes('نام و نام خانوادگی') || h === 'نام' || h === 'نام خانوادگی')) score += 2;
    if (normCells.some((h) => h.includes('وام') || h.includes('کسورات') || h.includes('قسط') || h.includes('مانده'))) score += 3;
    if (normCells.some((h) => h.includes('مبلغ کل') || h === 'مبلغ')) score += 1;
    return score;
  });

  const headers = (rows[headerRowIdx] ?? []).map((c) => normalizeHeaderText(c));
  const codeCol = headers.findIndex(
    (h) =>
      h === 'کد پرسنلی' ||
      h === 'شماره کارمندی' ||
      h === 'کد' ||
      h.includes('کد پرسنلی') ||
      h.includes('شماره کارمندی')
  );
  const nationalIdCol = headers.findIndex((h) => h.includes('کد ملی'));
  const firstNameCol = headers.findIndex((h) => h === 'نام' || h === 'نام کوچک');
  const lastNameCol = headers.findIndex(
    (h) => h === 'نام خانوادگی' || h === 'فامیلی'
  );
  const fullNameCol = headers.findIndex(
    (h) =>
      h.includes('نام و نام خانوادگی') ||
      h.includes('نام کارمند') ||
      (firstNameCol < 0 && lastNameCol < 0 && h === 'نام')
  );
  const titleCol = headers.findIndex(
    (h) =>
      h.includes('عنوان وام') ||
      h.includes('عنوان کسورات') ||
      h === 'عنوان' ||
      h.includes('شرح') ||
      h.includes('بابت') ||
      h.includes('نوع کسورات')
  );
  const totalAmountCol = headers.findIndex(
    (h) => h.includes('مبلغ کل') || h.includes('کل وام') || h.includes('اصل وام')
  );
  const installmentCol = headers.findIndex(
    (h) =>
      h.includes('قسط ماهانه') ||
      h.includes('مبلغ قسط') ||
      h.includes('کسر ماهانه') ||
      h.includes('مبلغ کسورات') ||
      h === 'قسط' ||
      h === 'مبلغ'
  );
  const remainingCol = headers.findIndex(
    (h) => h.includes('مانده بدهی') || h.includes('مانده وام') || h === 'مانده' || h.includes('باقی مانده')
  );
  const startPeriodCol = headers.findIndex(
    (h) => h.includes('دوره شروع') || h.includes('شروع بازپرداخت') || h === 'دوره'
  );
  const statusCol = headers.findIndex((h) => h === 'وضعیت' || h.includes('وضعیت وام'));

  const recognizedCount = [
    codeCol,
    nationalIdCol,
    firstNameCol,
    lastNameCol,
    fullNameCol,
    titleCol,
    totalAmountCol,
    installmentCol,
    remainingCol,
    statusCol,
  ].filter((i) => i >= 0).length;

  const hasHeader = recognizedCount >= 2;
  const startRow = hasHeader ? headerRowIdx + 1 : 0;

  const workingLoans: Loan[] = existingLoans.map((l) => ({ ...l }));
  const loanIndexByKey = new Map<string, number>();
  workingLoans.forEach((l, idx) => {
    const key = `${l.employeeId}__${normalizeHeaderText(l.title)}`;
    if (!loanIndexByKey.has(key)) {
      loanIndexByKey.set(key, idx);
    }
  });

  let createdCount = 0;
  let updatedCount = 0;
  let skippedRowsCount = 0;
  let totalMonthlyInstallment = 0;
  let totalRemainingBalance = 0;
  const previewRows: LoansImportResult['previewRows'] = [];
  const issues: TierImportIssue[] = [];
  const stamp = Date.now();
  let seq = 0;

  const parsedPeriodParts = defaultPeriodKey.split('-');
  const createdAtPersian = `${toPersianDigits(parsedPeriodParts[0] ?? '1405')}/${toPersianDigits(
    parsedPeriodParts[1] ?? '08'
  )}/01`;

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    let rawCode = '';
    let rawNationalId = '';
    let fn = '';
    let ln = '';
    let rawName = '';
    let rawTitle = 'وام / کسورات';

    if (hasHeader) {
      rawCode =
        codeCol >= 0
          ? toEnglishDigits((row[codeCol] ?? '').trim()).toLowerCase()
          : '';
      rawNationalId =
        nationalIdCol >= 0
          ? toEnglishDigits((row[nationalIdCol] ?? '').trim()).toLowerCase()
          : '';
      fn = firstNameCol >= 0 ? (row[firstNameCol] ?? '').trim() : '';
      ln = lastNameCol >= 0 ? (row[lastNameCol] ?? '').trim() : '';
      rawName =
        firstNameCol >= 0 && lastNameCol >= 0 && firstNameCol !== lastNameCol
          ? `${fn} ${ln}`.trim()
          : fullNameCol >= 0
            ? (row[fullNameCol] ?? '').trim()
            : ln || fn;
      if (titleCol >= 0 && (row[titleCol] ?? '').trim()) {
        rawTitle = (row[titleCol] ?? '').replace(/\s+/g, ' ').trim();
      }
    } else {
      // Quick headerless fallback: [code/rowIdx, name, installment, title?]
      const c0Code = toEnglishDigits((row[0] ?? '').trim()).toLowerCase();
      if (lookup.byCode.has(c0Code)) rawCode = c0Code;
      rawName = (row[1] ?? '').trim();
      ln = rawName;
      if ((row[3] ?? '').trim()) {
        rawTitle = (row[3] ?? '').replace(/\s+/g, ' ').trim();
      }
    }

    const row0Norm = normalizeHeaderText(row[0] ?? '');
    const nameNorm = normalizeHeaderText(rawName);
    if (
      rawCode.startsWith('جمع') ||
      row0Norm.startsWith('جمع کل') ||
      row0Norm === 'جمع' ||
      nameNorm.startsWith('جمع کل') ||
      nameNorm.startsWith('مجموع')
    ) {
      continue;
    }

    const matchEval = findEmployeeMatchWithConfidence(
      employees,
      lookup,
      rawCode,
      rawNationalId,
      rawName,
      ln,
      '',
      fn && ln ? `${ln} ${fn}`.trim() : '',
      fn
    );
    const emp = matchEval.employee;
    const excelRowNum = r + 1;

    const rawTotalCell =
      hasHeader && totalAmountCol >= 0 ? (row[totalAmountCol] ?? '').trim() : '';
    const rawInstallmentCell =
      hasHeader
        ? installmentCol >= 0
          ? (row[installmentCol] ?? '').trim()
          : ''
        : (row[2] ?? '').trim();
    const rawRemainingCell =
      hasHeader && remainingCol >= 0 ? (row[remainingCol] ?? '').trim() : '';

    if (!emp) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: excelRowNum,
        location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
        rawName: rawName || rawCode || rawNationalId || 'خالی',
        rawAmountText: rawInstallmentCell || rawTotalCell || 'خالی',
        reason: `کارمند «${rawName || rawCode || rawNationalId || 'خالی'}» در فهرست پرسنل یافت نشد.`,
      });
      continue;
    }

    // Check for explicitly malformed non-numeric cells
    if (
      (rawTotalCell && !isStrictNumericOrZeroCell(rawTotalCell)) ||
      (rawInstallmentCell && !isStrictNumericOrZeroCell(rawInstallmentCell)) ||
      (rawRemainingCell && !isStrictNumericOrZeroCell(rawRemainingCell))
    ) {
      skippedRowsCount += 1;
      issues.push({
        rowNumber: excelRowNum,
        location: `ردیف ${toPersianDigits(excelRowNum)} اکسل`,
        rawName: emp.fullName,
        rawAmountText: rawInstallmentCell || rawTotalCell || rawRemainingCell,
        reason: `مبلغ وام یا کسورات برای «${emp.fullName}» عدد معتبر نیست.`,
      });
      continue;
    }

    const parsedTotal = rawTotalCell ? Math.max(0, Math.round(parseExcelNumber(rawTotalCell))) : 0;
    const parsedInstallment = rawInstallmentCell
      ? Math.max(0, Math.round(parseExcelNumber(rawInstallmentCell)))
      : 0;
    const parsedRemaining = rawRemainingCell
      ? Math.max(0, Math.round(parseExcelNumber(rawRemainingCell)))
      : 0;

    // Skip template blank/zero rows cleanly
    if (parsedTotal === 0 && parsedInstallment === 0 && parsedRemaining === 0) {
      continue;
    }

    const remainingExplicitlyZero =
      remainingCol >= 0 && rawRemainingCell !== '' && parsedRemaining === 0;
    const safeTotal = Math.max(parsedTotal, parsedInstallment, parsedRemaining);
    const safeInstallment = Math.min(
      safeTotal,
      parsedInstallment > 0
        ? parsedInstallment
        : parsedRemaining > 0
          ? parsedRemaining
          : safeTotal
    );
    const parsedStatus =
      statusCol >= 0 ? parseLoanStatusText(row[statusCol] ?? '') : null;

    let safeRemaining: number;
    if (remainingExplicitlyZero) {
      safeRemaining = 0;
    } else if (remainingCol >= 0 && rawRemainingCell !== '') {
      safeRemaining = Math.min(safeTotal, parsedRemaining);
    } else if (parsedStatus === 'settled') {
      safeRemaining = 0;
    } else {
      safeRemaining = safeTotal;
    }

    const finalStatus: LoanStatus =
      safeRemaining === 0
        ? 'settled'
        : parsedStatus === 'settled'
          ? 'active'
          : parsedStatus ?? 'active';

    const startPeriod =
      startPeriodCol >= 0 && (row[startPeriodCol] ?? '').trim()
        ? normalizeImportedPeriodKey(row[startPeriodCol] ?? '', defaultPeriodKey)
        : defaultPeriodKey;

    const loanKey = `${emp.id}__${normalizeHeaderText(rawTitle)}`;
    const existingIdx = loanIndexByKey.get(loanKey);

    totalMonthlyInstallment += safeInstallment;
    totalRemainingBalance += safeRemaining;

    if (existingIdx !== undefined) {
      workingLoans[existingIdx] = {
        ...workingLoans[existingIdx],
        title: rawTitle,
        totalAmount: safeTotal,
        monthlyInstallment: safeInstallment,
        remainingBalance: safeRemaining,
        startPeriod,
        status: finalStatus,
      };
      updatedCount += 1;
      previewRows.push({
        label: `${emp.fullName} — ${rawTitle}`,
        detail: `قسط: ${formatMoney(safeInstallment)} · مانده: ${formatMoney(safeRemaining)}`,
        amount: safeInstallment,
        badge: 'بروزرسانی',
      });
    } else {
      const nextLoan: Loan = {
        id: `loan-xlsx-${stamp}-${seq}`,
        employeeId: emp.id,
        title: rawTitle,
        totalAmount: safeTotal,
        monthlyInstallment: safeInstallment,
        remainingBalance: safeRemaining,
        startPeriod,
        status: finalStatus,
        createdAt: createdAtPersian,
      };
      seq += 1;
      loanIndexByKey.set(loanKey, workingLoans.length);
      workingLoans.push(nextLoan);
      createdCount += 1;
      previewRows.push({
        label: `${emp.fullName} — ${rawTitle}`,
        detail: `قسط: ${formatMoney(safeInstallment)} · کل: ${formatMoney(safeTotal)}`,
        amount: safeInstallment,
        badge: 'ایجاد جدید',
      });
    }
  }

  return {
    nextLoans: workingLoans,
    createdCount,
    updatedCount,
    skippedRowsCount,
    totalMonthlyInstallment,
    totalRemainingBalance,
    previewRows,
    issues,
  };
}



