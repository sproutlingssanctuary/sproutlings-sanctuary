// Makes a PDF table (letter size, sideways), without extra libraries.
// A cell is text, { text, bold, color, span } or { mark: true/false } for a tick or cross.
const W = 792, H = 612, M = 36;
const SPECIAL = { '\u2013': 150, '\u2014': 151, '\u2018': 145, '\u2019': 146, '\u201C': 147, '\u201D': 148, '\u2022': 149, '\u2026': 133, '\u20AC': 128 };

// The built-in PDF fonts know Western letters only, so other accents are simplified
function latin(v) {
  return [...String(v ?? '').replace(/[\u00A0\t]/g, ' ')].map(c => {
    if (c === '\n' || c.charCodeAt(0) < 256) return c;
    if (SPECIAL[c]) return String.fromCharCode(SPECIAL[c]);
    const plain = c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return plain && plain.charCodeAt(0) < 256 ? plain : '?';
  }).join('');
}
const esc = (s) => s.replace(/([\\()])/g, '\\$1');
const n = (x) => (Math.round(x * 100) / 100).toString();
const rgb = (hex) => [1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

export function tablePdf({ title, subtitle, columns, rows, size = 9, pad = 3, serif = false, lines = true, titleColor = '#000000' }) {
  const ctx = document.createElement('canvas').getContext('2d');
  const family = serif ? '"Times New Roman", Times, serif' : 'Helvetica, Arial, sans-serif';
  const width = (s, sz, bold) => { ctx.font = `${bold ? 'bold ' : ''}100px ${family}`; return ctx.measureText(s).width * sz / 100; };
  const wrap = (text, max, bold) => latin(text).split('\n').flatMap(par => {
    const out = []; let line = '';
    par.split(' ').forEach(word => {
      let w = word;
      if (line && width(`${line} ${w}`, size, bold) <= max) { line += ` ${w}`; return; }
      if (line) out.push(line);
      while (w.length > 1 && width(w, size, bold) > max) { let k = w.length - 1; while (k > 1 && width(w.slice(0, k), size, bold) > max) k--; out.push(w.slice(0, k)); w = w.slice(k); }
      line = w;
    });
    return [...out, line];
  });

  const total = columns.reduce((s, c) => s + c.width, 0), colW = columns.map(c => c.width / total * (W - 2 * M));
  const lineH = size * 1.2, pages = []; let ops, y;
  const put = (s, x, yy, sz, bold, color = '#000000') => ops.push(`BT /${bold ? 'F2' : 'F1'} ${n(sz)} Tf ${rgb(color)} rg ${n(x)} ${n(yy)} Td (${esc(s)}) Tj ET`);
  const mark = (ok, cx, cy) => {
    const r = size * 0.55, a = (dx, dy) => `${n(cx + dx * r)} ${n(cy + dy * r)}`;
    ops.push(`${rgb(ok ? '#707070' : '#C00000')} rg ${n(cx - r)} ${n(cy - r)} ${n(2 * r)} ${n(2 * r)} re f 1 1 1 RG 1.2 w`);
    ops.push(ok ? `${a(-0.55, 0)} m ${a(-0.15, -0.42)} l ${a(0.6, 0.45)} l S` : `${a(-0.45, -0.45)} m ${a(0.45, 0.45)} l ${a(-0.45, 0.45)} m ${a(0.45, -0.45)} l S`);
  };
  const layout = (cells, head) => {
    let col = 0;
    const parts = cells.map((c, i) => {
      const cell = c && typeof c === 'object' ? c : { text: c }, from = col, span = cell.span || 1;
      col += span;
      const w = colW.slice(from, from + span).reduce((s, v) => s + v, 0), bold = head || cell.bold;
      return { ...cell, bold, x: M + colW.slice(0, from).reduce((s, v) => s + v, 0), w, align: head ? columns[i].headAlign || columns[i].align : span > 1 ? 'left' : columns[from].align, lines: cell.mark === undefined ? wrap(cell.text, w - 2 * 3, bold) : [''] };
    });
    return { parts, head, h: Math.max(...parts.map(p => p.lines.length)) * lineH + 2 * pad };
  };
  const draw = (row) => {
    row.parts.forEach(p => {
      const cx = p.x + p.w / 2;
      if (p.mark !== undefined) { mark(p.mark, cx, y - row.h / 2); return; }
      const top = row.head ? y - (row.h - 2 * pad - p.lines.length * lineH) : y; // headings sit at the bottom
      p.lines.forEach((s, i) => put(s, p.align === 'center' ? cx - width(s, size, p.bold) / 2 : p.x + 3, top - pad - size * 0.95 - i * lineH, size, p.bold, p.color));
    });
    y -= row.h;
    if (lines || row.head) ops.push(`${rgb(row.head ? '#000000' : '#BBBBBB')} RG ${row.head ? 0.8 : 0.4} w ${M} ${n(y)} m ${W - M} ${n(y)} l S`);
  };
  const head = layout(columns.map(c => c.label), true);
  const newPage = () => {
    ops = []; pages.push(ops); y = H - M;
    if (pages.length === 1) {
      put(latin(title), M, y - 14, 16, true, titleColor); y -= 22;
      if (subtitle) { put(latin(subtitle), M, y - 10, 10, false, '#444444'); y -= 16; }
      y -= 4;
    }
    draw(head);
  };
  newPage();
  rows.map(r => layout(r)).forEach(r => { if (y - r.h < M) newPage(); draw(r); });
  if (pages.length > 1) pages.forEach((p, i) => { ops = p; const s = `Page ${i + 1} of ${pages.length}`; put(s, W - M - width(s, 8), 20, 8, false, '#444444'); });

  const objs = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ...(serif ? ['Times-Roman', 'Times-Bold'] : ['Helvetica', 'Helvetica-Bold']).map(f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`),
    `<< /Title (${esc(latin(title))}) >>`];
  pages.forEach((p, i) => {
    const body = p.join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([Uint8Array.from(out, c => c.charCodeAt(0))], { type: 'application/pdf' });
}

export function savePdf(name, options) {
  const url = URL.createObjectURL(tablePdf(options)), a = document.createElement('a');
  a.href = url; a.download = `${name}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
