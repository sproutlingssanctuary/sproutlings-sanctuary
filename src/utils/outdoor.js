// The outdoor inspection month: which days there are, and what each row says
export const CHECKS = [
  { id: 'garbage',   label: 'Garbage / Debris',     head: 'Garbage / Debris (✓\u00A0/\u00A0✗)' },
  { id: 'glass',     label: 'Broken Glass',         head: 'Broken Glass (✓\u00A0/\u00A0✗)' },
  { id: 'feces',     label: 'Animal Feces',         head: 'Animal Feces (✓\u00A0/\u00A0✗)' },
  { id: 'equipment', label: 'Equipment Condition',  head: 'Equipment Condition (✓\u00A0/\u00A0✗)' },
  { id: 'surface',   label: 'Impact Surface Depth', head: 'Impact Surface Depth (✓\u00A0/\u00A0✗)' },
];
export const HEADS = ['DATE', 'DAY', ...CHECKS.map(c => c.head), 'Notes / Status', 'Inspector Initials'];
export const ALL_CLEAR = 'No problem found.';

const pad = (n) => String(n).padStart(2, '0');
export const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (date) => new Date(date + 'T12:00:00');
export const dayName = (date) => at(date).toLocaleDateString('en-CA', { weekday: 'long' });
export const monthTitle = (month) => at(month + '-01').toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
export function moveMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return dayStr(new Date(y, m - 1 + by, 1)).slice(0, 7);
}

// Statutory holidays in British Columbia
function goodFriday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return dayStr(new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1 - 2));
}
export function holiday(date) {
  const [y, m, d] = date.split('-').map(Number), md = date.slice(5);
  const fixed = { '01-01': "New Year's Day", '07-01': 'Canada Day', '09-30': 'Truth and Reconciliation Day', '11-11': 'Remembrance Day', '12-25': 'Christmas Day' }[md];
  if (fixed) return fixed;
  if (date === goodFriday(y)) return 'Good Friday';
  if (at(date).getDay() !== 1) return '';
  const nth = Math.ceil(d / 7);
  if (m === 2 && nth === 3) return 'Family Day';
  if (m === 5 && d >= 18 && d <= 24) return 'Victoria Day';
  if (m === 8 && nth === 1) return 'B.C. Day';
  if (m === 9 && nth === 1) return 'Labour Day';
  if (m === 10 && nth === 2) return 'Thanksgiving';
  return '';
}
export function closedReason(date) {
  const day = at(date).getDay();
  return holiday(date) || (day === 0 || day === 6 ? 'Closed (Weekend)' : '');
}

// One row for each day. A saved record always wins over the automatic weekend or holiday.
export function monthRows(month, records) {
  const [y, m] = month.split('-').map(Number), days = new Date(y, m, 0).getDate(), byDate = new Map(records.map(r => [r.date, r]));
  return Array.from({ length: days }, (_, i) => {
    const date = `${month}-${pad(i + 1)}`, rec = byDate.get(date);
    const closed = rec ? (rec.status === 'closed' ? rec.notes || 'Closed' : '') : closedReason(date);
    return { date, day: dayName(date), rec, closed, done: !!rec && rec.status === 'checked' };
  });
}
