export enum XLS_STYLE {
  DEFAULT = 0,
  TITLE_BANNER = 1,
  SUBTITLE_BANNER = 2,
  KPI_CARD_LABEL = 3,
  KPI_CARD_VAL_GREEN = 4,
  KPI_CARD_VAL_BLUE = 5,
  KPI_CARD_VAL_VIOLET = 6,
  KPI_CARD_VAL_AMBER = 7,
  SEC_BLUE = 8,
  SEC_EMERALD = 9,
  SEC_VIOLET = 10,
  SEC_TEAL = 11,
  TH_LEFT = 12,
  TH_RIGHT = 13,
  TH_CENTER = 14,
  TD_TEXT = 15,
  TD_TEXT_ALT = 16,
  TD_TEXT_CENTER = 17,
  TD_TEXT_CENTER_ALT = 18,
  TD_INDEX = 19,
  TD_INDEX_ALT = 20,
  TD_INT = 21,
  TD_INT_ALT = 22,
  TD_MONEY = 23,
  TD_MONEY_ALT = 24,
  TD_AMBER_MONEY = 25,
  TD_PROFIT_POS = 26,
  TD_PROFIT_NEG = 27,
  TD_PCT_POS = 28,
  TD_PCT_WARN = 29,
  TD_PCT_NEG = 30,
  TD_STATUS_OK = 31,
  TD_STATUS_WARN = 32,
  TOTAL_LABEL = 33,
  TOTAL_INT = 34,
  TOTAL_MONEY = 35,
  TOTAL_PROFIT_POS = 36,
  TOTAL_PROFIT_NEG = 37,
  TOTAL_PCT = 38,
}

export interface ExcelCell {
  value: string | number | boolean | null | undefined;
  type?: 'string' | 'number' | 'boolean';
  style?: XLS_STYLE | number;
  formula?: string;
}

export interface ExcelRow {
  height?: number;
  cells: ExcelCell[];
}

export interface ExcelRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface ExcelSheetData {
  name: string;
  tabColor?: string;
  showGridLines?: boolean;
  freezeRow?: number;
  landscape?: boolean;
  autoFilter?: ExcelRange;
  colWidths?: number[];
  merges?: ExcelRange[];
  rows: ExcelRow[];
}

const textEncoder = new TextEncoder();

// IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function sanitizeXmlText(input: unknown): string {
  const raw = input === null || input === undefined ? '' : String(input);
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(name: string, index: number, used: Set<string>): string {
  let clean = (name || `Sheet${index + 1}`)
    .replace(/[:\\/?*\[\]]/g, ' ')
    .trim()
    .slice(0, 31);
  if (!clean) clean = `Sheet${index + 1}`;
  let candidate = clean;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${counter++}`;
    candidate = `${clean.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function columnIndexToLetters(colIndex: number): string {
  let n = colIndex + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

export function computeAutoWidths(rows: ExcelRow[], minWidths: number[] = []): number[] {
  const maxCols = Math.max(
    minWidths.length,
    rows.reduce((m, r) => Math.max(m, r.cells.length), 0)
  );
  const widths = new Array<number>(maxCols).fill(12);
  for (let c = 0; c < maxCols; c++) {
    if (typeof minWidths[c] === 'number' && minWidths[c] > 0) {
      widths[c] = minWidths[c];
    }
  }
  rows.slice(0, 250).forEach((row) => {
    row.cells.forEach((cell, cIdx) => {
      if (cell.value !== null && cell.value !== undefined) {
        const len = String(cell.value).length + 3;
        if (len > widths[cIdx] && len <= 46) {
          widths[cIdx] = len;
        } else if (len > 46) {
          widths[cIdx] = Math.max(widths[cIdx], 46);
        }
      }
    });
  });
  return widths;
}

export function buildSimpleExcelSheet(
  name: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  tabColor?: string
): ExcelSheetData {
  const excelRows: ExcelRow[] = [];
  if (headers.length > 0) {
    excelRows.push({
      height: 22,
      cells: headers.map((h) => ({ value: h, style: XLS_STYLE.TH_LEFT })),
    });
  }
  rows.forEach((row, rIdx) => {
    const alt = rIdx % 2 === 1;
    excelRows.push({
      cells: row.map((val) => {
        if (typeof val === 'number' && Number.isFinite(val)) {
          return {
            value: val,
            type: 'number',
            style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY,
          };
        }
        return {
          value: val,
          style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT,
        };
      }),
    });
  });

  return {
    name,
    tabColor,
    freezeRow: headers.length > 0 ? 1 : undefined,
    landscape: true,
    colWidths: computeAutoWidths(excelRows),
    rows: excelRows,
  };
}

function buildStylesXml(currencySymbol = '৳'): string {
  const cleanCur = sanitizeXmlText((currencySymbol || '৳').replace(/"/g, ''));
  const moneyFormat = `&quot;${cleanCur}&quot; #,##0.00;&quot;${cleanCur}&quot; -#,##0.00;&quot;${cleanCur}&quot; 0.00`;

  // Custom numFmts: 164=int, 165=money, 166=pct
  const numFmtsXml = [
    '<numFmts count="3">',
    '<numFmt numFmtId="164" formatCode="#,##0"/>',
    `<numFmt numFmtId="165" formatCode="${moneyFormat}"/>`,
    '<numFmt numFmtId="166" formatCode="0.00&quot;%&quot;"/>',
    '</numFmts>',
  ].join('');

  // Fonts:
  // 0: Body regular (slate-900)
  // 1: Bold white 13pt (title banner)
  // 2: Regular slate-200 9.5pt (subtitle banner)
  // 3: Bold white 10pt (section/table headers)
  // 4: Bold slate-600 9pt (KPI card label)
  // 5: Bold emerald-700 13pt (KPI green)
  // 6: Bold blue-700 13pt (KPI blue)
  // 7: Bold violet-700 13pt (KPI violet)
  // 8: Bold amber-700 13pt (KPI amber)
  // 9: Bold emerald-700 10.5pt (profit pos / status ok)
  // 10: Bold rose-700 10.5pt (profit neg)
  // 11: Amber-700 10.5pt (warn / discount)
  // 12: Bold slate-900 10.5pt (totals)
  const fontsXml = [
    '<fonts count="13">',
    '<font><sz val="10.5"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '<font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    '<font><sz val="9.5"/><color rgb="FFE2E8F0"/><name val="Calibri"/></font>',
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    '<font><b/><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>',
    '<font><b/><sz val="13"/><color rgb="FF047857"/><name val="Calibri"/></font>',
    '<font><b/><sz val="13"/><color rgb="FF1D4ED8"/><name val="Calibri"/></font>',
    '<font><b/><sz val="13"/><color rgb="FF6D28D9"/><name val="Calibri"/></font>',
    '<font><b/><sz val="13"/><color rgb="FFB45309"/><name val="Calibri"/></font>',
    '<font><b/><sz val="10.5"/><color rgb="FF047857"/><name val="Calibri"/></font>',
    '<font><b/><sz val="10.5"/><color rgb="FFBE123C"/><name val="Calibri"/></font>',
    '<font><b/><sz val="10.5"/><color rgb="FFB45309"/><name val="Calibri"/></font>',
    '<font><b/><sz val="10.5"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '</fonts>',
  ].join('');

  // Fills:
  // 0: none, 1: gray125 (required by Excel)
  // 2: slate-900 (#0F172A) title
  // 3: slate-800 (#1E293B) subtitle
  // 4: slate-100 (#F1F5F9) KPI label / totals
  // 5: slate-50 (#F8FAFC) alt row / KPI card
  // 6: blue-700 (#1D4ED8)
  // 7: emerald-700 (#047857)
  // 8: violet-700 (#6D28D9)
  // 9: teal-700 (#0F766E)
  // 10: slate-700 (#334155) table header
  // 11: emerald-50 (#ECFDF5)
  // 12: rose-50 (#FFF1F2)
  // 13: amber-50 (#FFFBEB)
  const fillsXml = [
    '<fills count="14">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF047857"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF6D28D9"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF334155"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF1F2"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/></patternFill></fill>',
    '</fills>',
  ].join('');

  // Borders:
  // 0: none
  // 1: thin light grid (#E2E8F0)
  // 2: total row (top medium #0F172A, bottom double #0F172A)
  const bordersXml = [
    '<borders count="3">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="medium"><color rgb="FF0F172A"/></top><bottom style="double"><color rgb="FF0F172A"/></bottom><diagonal/></border>',
    '</borders>',
  ].join('');

  const xf = (
    numFmtId: number,
    fontId: number,
    fillId: number,
    borderId: number,
    alignH: 'left' | 'right' | 'center' = 'left'
  ) =>
    `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${alignH}" vertical="center"/></xf>`;

  // Index order MUST match XLS_STYLE enum 0..38 exactly!
  const cellXfsList = [
    xf(0, 0, 0, 0, 'left'), // 0: DEFAULT
    xf(0, 1, 2, 0, 'left'), // 1: TITLE_BANNER
    xf(0, 2, 3, 0, 'left'), // 2: SUBTITLE_BANNER
    xf(0, 4, 4, 1, 'center'), // 3: KPI_CARD_LABEL
    xf(165, 5, 5, 1, 'center'), // 4: KPI_CARD_VAL_GREEN
    xf(165, 6, 5, 1, 'center'), // 5: KPI_CARD_VAL_BLUE
    xf(165, 7, 5, 1, 'center'), // 6: KPI_CARD_VAL_VIOLET
    xf(166, 8, 5, 1, 'center'), // 7: KPI_CARD_VAL_AMBER
    xf(0, 3, 6, 0, 'left'), // 8: SEC_BLUE
    xf(0, 3, 7, 0, 'left'), // 9: SEC_EMERALD
    xf(0, 3, 8, 0, 'left'), // 10: SEC_VIOLET
    xf(0, 3, 9, 0, 'left'), // 11: SEC_TEAL
    xf(0, 3, 10, 1, 'left'), // 12: TH_LEFT
    xf(0, 3, 10, 1, 'right'), // 13: TH_RIGHT
    xf(0, 3, 10, 1, 'center'), // 14: TH_CENTER
    xf(0, 0, 0, 1, 'left'), // 15: TD_TEXT
    xf(0, 0, 5, 1, 'left'), // 16: TD_TEXT_ALT
    xf(0, 0, 0, 1, 'center'), // 17: TD_TEXT_CENTER
    xf(0, 0, 5, 1, 'center'), // 18: TD_TEXT_CENTER_ALT
    xf(164, 0, 0, 1, 'center'), // 19: TD_INDEX
    xf(164, 0, 5, 1, 'center'), // 20: TD_INDEX_ALT
    xf(164, 0, 0, 1, 'right'), // 21: TD_INT
    xf(164, 0, 5, 1, 'right'), // 22: TD_INT_ALT
    xf(165, 0, 0, 1, 'right'), // 23: TD_MONEY
    xf(165, 0, 5, 1, 'right'), // 24: TD_MONEY_ALT
    xf(165, 11, 13, 1, 'right'), // 25: TD_AMBER_MONEY
    xf(165, 9, 11, 1, 'right'), // 26: TD_PROFIT_POS
    xf(165, 10, 12, 1, 'right'), // 27: TD_PROFIT_NEG
    xf(166, 9, 11, 1, 'right'), // 28: TD_PCT_POS
    xf(166, 11, 13, 1, 'right'), // 29: TD_PCT_WARN
    xf(166, 10, 12, 1, 'right'), // 30: TD_PCT_NEG
    xf(0, 9, 11, 1, 'center'), // 31: TD_STATUS_OK
    xf(0, 11, 13, 1, 'center'), // 32: TD_STATUS_WARN
    xf(0, 12, 4, 2, 'left'), // 33: TOTAL_LABEL
    xf(164, 12, 4, 2, 'right'), // 34: TOTAL_INT
    xf(165, 12, 4, 2, 'right'), // 35: TOTAL_MONEY
    xf(165, 9, 11, 2, 'right'), // 36: TOTAL_PROFIT_POS
    xf(165, 10, 12, 2, 'right'), // 37: TOTAL_PROFIT_NEG
    xf(166, 12, 4, 2, 'right'), // 38: TOTAL_PCT
  ];

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    numFmtsXml,
    fontsXml,
    fillsXml,
    bordersXml,
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    `<cellXfs count="${cellXfsList.length}">${cellXfsList.join('')}</cellXfs>`,
    '</styleSheet>',
  ].join('');
}

function buildWorksheetXml(sheet: ExcelSheetData): string {
  const maxCols = Math.max(
    sheet.colWidths?.length || 0,
    sheet.rows.reduce((max, r) => Math.max(max, r.cells.length), 0),
    1
  );
  const widths = sheet.colWidths || computeAutoWidths(sheet.rows);

  const colsXml = Array.from({ length: maxCols }, (_, idx) => {
    const w = widths[idx] ?? 14;
    return `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`;
  }).join('');

  const buildCellXml = (colIdx: number, rowNumber: number, cell: ExcelCell): string => {
    const ref = `${columnIndexToLetters(colIdx)}${rowNumber}`;
    const styleIdx = typeof cell.style === 'number' ? cell.style : 0;

    if (cell.formula) {
      const cleanFormula = sanitizeXmlText(cell.formula);
      const cached =
        typeof cell.value === 'number' && Number.isFinite(cell.value)
          ? `<v>${cell.value}</v>`
          : '';
      return `<c r="${ref}" s="${styleIdx}"><f>${cleanFormula}</f>${cached}</c>`;
    }

    if (
      (cell.type === 'number' || typeof cell.value === 'number') &&
      typeof cell.value === 'number' &&
      Number.isFinite(cell.value)
    ) {
      return `<c r="${ref}" t="n" s="${styleIdx}"><v>${cell.value}</v></c>`;
    }

    if (cell.type === 'boolean' || typeof cell.value === 'boolean') {
      return `<c r="${ref}" t="b" s="${styleIdx}"><v>${cell.value ? 1 : 0}</v></c>`;
    }

    const text = sanitizeXmlText(cell.value);
    return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${text}</t></is></c>`;
  };

  const rowsXml = sheet.rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const htAttr = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      const cellsXml = row.cells
        .map((cell, cIdx) => buildCellXml(cIdx, rowNum, cell))
        .join('');
      return `<row r="${rowNum}"${htAttr}>${cellsXml}</row>`;
    })
    .join('');

  const lastRow = Math.max(1, sheet.rows.length);
  const lastCol = columnIndexToLetters(maxCols - 1);

  const tabColorXml = sheet.tabColor
    ? `<sheetPr><tabColor rgb="${sanitizeXmlText(sheet.tabColor)}"/></sheetPr>`
    : '';

  const showGridAttr = sheet.showGridLines === false ? ' showGridLines="0"' : '';
  const paneXml =
    sheet.freezeRow && sheet.freezeRow > 0
      ? `<pane ySplit="${sheet.freezeRow}" topLeftCell="A${sheet.freezeRow + 1}" activePane="bottomLeft" state="frozen"/>`
      : '';

  const autoFilterXml = sheet.autoFilter
    ? `<autoFilter ref="${columnIndexToLetters(sheet.autoFilter.startCol - 1)}${sheet.autoFilter.startRow}:${columnIndexToLetters(sheet.autoFilter.endCol - 1)}${sheet.autoFilter.endRow}"/>`
    : '';

  const mergesXml =
    sheet.merges && sheet.merges.length > 0
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map(
            (m) =>
              `<mergeCell ref="${columnIndexToLetters(m.startCol - 1)}${m.startRow}:${columnIndexToLetters(m.endCol - 1)}${m.endRow}"/>`
          )
          .join('')}</mergeCells>`
      : '';

  const pageSetupXml = sheet.landscape
    ? '<pageSetup orientation="landscape" paperSize="9"/>'
    : '';

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    tabColorXml,
    `<dimension ref="A1:${lastCol}${lastRow}"/>`,
    `<sheetViews><sheetView workbookViewId="0"${showGridAttr}>${paneXml}</sheetView></sheetViews>`,
    '<sheetFormatPr defaultRowHeight="18"/>',
    `<cols>${colsXml}</cols>`,
    `<sheetData>${rowsXml}</sheetData>`,
    autoFilterXml,
    mergesXml,
    pageSetupXml,
    '</worksheet>',
  ].join('');
}

interface ZipEntry {
  path: string;
  data: Uint8Array;
}

function createUncompressedZip(entries: ZipEntry[]): Uint8Array {
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    ((Math.max(1980, now.getFullYear()) - 1980) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.path);
    const data = entry.data;
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true);
    lView.setUint16(4, 20, true);
    lView.setUint16(6, 0x0800, true);
    lView.setUint16(8, 0, true);
    lView.setUint16(10, dosTime, true);
    lView.setUint16(12, dosDate, true);
    lView.setUint32(14, crc, true);
    lView.setUint32(18, data.length, true);
    lView.setUint32(22, data.length, true);
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cView = new DataView(centralHeader.buffer);
    cView.setUint32(0, 0x02014b50, true);
    cView.setUint16(4, 20, true);
    cView.setUint16(6, 20, true);
    cView.setUint16(8, 0x0800, true);
    cView.setUint16(10, 0, true);
    cView.setUint16(12, dosTime, true);
    cView.setUint16(14, dosDate, true);
    cView.setUint32(16, crc, true);
    cView.setUint32(20, data.length, true);
    cView.setUint32(24, data.length, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint16(30, 0, true);
    cView.setUint16(32, 0, true);
    cView.setUint16(34, 0, true);
    cView.setUint16(36, 0, true);
    cView.setUint32(38, 0, true);
    cView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(4, 0, true);
  eView.setUint16(6, 0, true);
  eView.setUint16(8, entries.length, true);
  eView.setUint16(10, entries.length, true);
  eView.setUint32(12, centralSize, true);
  eView.setUint32(16, offset, true);
  eView.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let pos = 0;
  for (const part of localParts) {
    output.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    output.set(part, pos);
    pos += part.length;
  }
  output.set(eocd, pos);
  return output;
}

export function buildXlsxWorkbookBytes(
  sheetsInput: ExcelSheetData[],
  currencySymbol = '৳'
): Uint8Array {
  const usedNames = new Set<string>();
  const sheets = (
    sheetsInput.length > 0
      ? sheetsInput
      : [buildSimpleExcelSheet('Data', ['Info'], [['Empty']])]
  ).map((s, idx) => ({
    ...s,
    safeName: sanitizeSheetName(s.name, idx, usedNames),
  }));

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    sheetOverrides,
    '</Types>',
  ].join('');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('');

  const workbookSheetsXml = sheets
    .map(
      (s, i) =>
        `<sheet name="${sanitizeXmlText(s.safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<sheets>${workbookSheetsXml}</sheets>`,
    '</workbook>',
  ].join('');

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    sheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join(''),
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    '</Relationships>',
  ].join('');

  const stylesXml = buildStylesXml(currencySymbol);

  const zipEntries: ZipEntry[] = [
    { path: '[Content_Types].xml', data: textEncoder.encode(contentTypesXml) },
    { path: '_rels/.rels', data: textEncoder.encode(rootRelsXml) },
    { path: 'xl/workbook.xml', data: textEncoder.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: textEncoder.encode(workbookRelsXml) },
    { path: 'xl/styles.xml', data: textEncoder.encode(stylesXml) },
    ...sheets.map((s, i) => ({
      path: `xl/worksheets/sheet${i + 1}.xml`,
      data: textEncoder.encode(buildWorksheetXml(s)),
    })),
  ];

  return createUncompressedZip(zipEntries);
}

export function downloadXlsxWorkbook(
  fileName: string,
  sheets: ExcelSheetData[],
  currencySymbol = '৳'
): void {
  const bytes = buildXlsxWorkbookBytes(sheets, currencySymbol);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
