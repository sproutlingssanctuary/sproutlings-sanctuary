// Reading and writing fire drill sheets (same columns as the paper/Excel log)
export const COLUMNS = ['Date', 'Start Time', 'End Time', 'Duration (min)', 'Children Present', 'Staff Present', 'Any Issues/Concerns', 'Modifications Needed', 'Initials'];

const pad = (n) => String(n).padStart(2, '0');
export const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeStr = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function showTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

export function minutesBetween(start, end) {
  if (!start || !end) return null;
  const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const d = mins(end) - mins(start);
  return d >= 0 ? d : null;
}

export const splitNames = (s) => (s || '').split(/[,\n]/).map(n => n.trim()).filter(Boolean);

// "3:05 PM", "15:13" or "12.45" -> "HH:MM"
export function readTime(v) {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?$/i.exec((v || '').trim());
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  return h < 24 && Number(m[2]) < 60 ? `${pad(h)}:${m[2]}` : null;
}

function readDate(v) {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec((v || '').trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? dayStr(d) : null;
}

function csvRows(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

export function parseDrills(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, ''));
  const top = rows.findIndex(r => r.some(c => c.trim() === 'Date') && r.some(c => c.trim() === 'Start Time'));
  if (top < 0) throw new Error('This file does not have the fire drill columns (Date, Start Time, End Time...).');
  const head = rows[top].map(c => c.trim());
  const drills = [];
  rows.slice(top + 1).forEach((r, i) => {
    if (!r.some(c => c.trim())) return;
    const get = (name) => (r[head.indexOf(name)] || '').trim().replace(/^'(?=[=+\-@])/, '');
    const line = top + i + 2, date = readDate(get('Date')), start = readTime(get('Start Time')), end = readTime(get('End Time'));
    if (!date) throw new Error(`Row ${line}: the date must look like 2026-11-05.`);
    if (!start || !end) throw new Error(`Row ${line}: please check the start and end times.`);
    const mins = parseFloat(get('Duration (min)'));
    drills.push({
      date, start_time: start, end_time: end, duration_min: Number.isFinite(mins) ? mins : minutesBetween(start, end),
      children: splitNames(get('Children Present')).join(', '), staff: get('Staff Present'),
      issues: get('Any Issues/Concerns'), modifications: get('Modifications Needed'), initials: get('Initials'),
    });
  });
  if (!drills.length) throw new Error('No fire drills were found in this file.');
  return drills;
}

export const drillCells = (d) => [d.date, showTime(d.start_time), showTime(d.end_time), d.duration_min ?? '', d.children, d.staff, d.issues, d.modifications, d.initials];

export function drillsCsv(list) {
  const q = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  return [COLUMNS, ...list.map(drillCells)].map(r => r.map(q).join(',')).join('\r\n');
}
