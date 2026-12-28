// Makes a small Excel file (.xlsx) for the outdoor inspection sheet, without extra libraries
import { HEADS, CHECKS } from './outdoor';

const esc = (v) => String(v ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let pos = 0;
  const bytes = (...v) => new Uint8Array(v.flatMap(([n, size]) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255)));
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    const info = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x5A21, 2], [crc(d), 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
    parts.push(bytes([0x04034B50, 4], ...info), n, d);
    dir.push(bytes([0x02014B50, 4], [20, 2], ...info, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]), n);
    pos += 30 + n.length + d.length;
  }
  const size = dir.reduce((s, p) => s + p.length, 0);
  return new Blob([...parts, ...dir, bytes([0x06054B50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [pos, 4], [0, 2])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
const font = (size, name, color, bold) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="${name}"/></font>`;
const xf = (f, align = '') => `<xf numFmtId="0" fontId="${f}" fillId="0" borderId="0" xfId="0" applyFont="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`;
// 0 normal, 1 title, 2 heading, 3 tick, 4 cross, 5 notes, 6 initials, 7 closed
const STYLES = `${X}<styleSheet xmlns="${NS}"><fonts count="7">${font(11, 'Calibri', '000000')}${font(16, 'Georgia', '0000FF', 1)}${font(11, 'Georgia', '000000', 1)}${font(12, 'Segoe UI Symbol', '555555', 1)}${font(12, 'Segoe UI Symbol', 'C00000', 1)}${font(11, 'Georgia', '34A853', 1)}${font(11, 'Georgia', '000000')}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${xf(0)}${xf(1)}${xf(2, 'horizontal="center" vertical="bottom" wrapText="1"')}${xf(3, 'horizontal="center"')}${xf(4, 'horizontal="center"')}${xf(2, 'horizontal="left" vertical="top" wrapText="1"')}${xf(5)}${xf(6)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function outdoorXlsx(title, month, rows) {
  const cell = (col, r, v, s) => (v === '' || v == null ? '' : `<c r="${'ABCDEFGHI'[col]}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
  const body = [`<row r="1" ht="26" customHeight="1">${cell(0, 1, title, 1)}</row>`, `<row r="3" ht="48" customHeight="1">${HEADS.map((h, i) => cell(i, 3, h, 2)).join('')}</row>`];
  rows.forEach((d, i) => {
    const r = i + 4, c = [cell(0, r, d.date, 0), cell(1, r, d.day, 0)];
    if (d.closed) c.push(cell(2, r, d.closed, 7));
    if (d.done) c.push(...CHECKS.map((k, j) => cell(j + 2, r, d.rec[k.id] ? '✓' : '✗', d.rec[k.id] ? 3 : 4)), cell(7, r, d.rec.notes, 5), cell(8, r, d.rec.initials, 6));
    body.push(`<row r="${r}">${c.join('')}</row>`);
  });
  const widths = [13, 13, 17, 14, 14, 15, 18, 30, 11].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const sheet = `${X}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><cols>${widths}</cols><sheetData>${body.join('')}</sheetData><pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>`;
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${esc(month)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES], ['xl/worksheets/sheet1.xml', sheet],
  ]);
}
