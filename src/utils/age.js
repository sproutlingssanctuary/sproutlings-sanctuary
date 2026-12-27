// Ages are shown in months until a child turns 3, then in years.
export const MONTHS_UNTIL_YEARS = 36;

// Birth dates are plain "YYYY-MM-DD" text, so time zones can never shift the day
function parts(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob || '');
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

export function calcAgeMonths(dob) {
  const b = parts(dob);
  if (!b) return null;
  const n = new Date();
  let months = (n.getFullYear() - b.y) * 12 + (n.getMonth() + 1 - b.m);
  if (n.getDate() < b.d) months--;
  return months < 0 ? null : months;
}

export function formatAge(months, fallbackYears) {
  if (months == null) return fallbackYears != null ? `Age ${fallbackYears}` : 'Age ?';
  if (months < 1) return 'Under 1 month';
  if (months < MONTHS_UNTIL_YEARS) return `${months} month${months === 1 ? '' : 's'}`;
  return `${Math.floor(months / 12)} years`;
}

export function calcAgeDisplay(dob, fallbackYears) {
  return formatAge(calcAgeMonths(dob), fallbackYears);
}

// For children under 3: the day they turn 3 and how many months are left
export function turnsThree(dob) {
  const b = parts(dob), months = calcAgeMonths(dob);
  if (!b || months == null || months >= MONTHS_UNTIL_YEARS) return null;
  const left = MONTHS_UNTIL_YEARS - months;
  return {
    date: new Date(b.y + 3, b.m - 1, b.d).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }),
    monthsLeft: left,
    leftText: left <= 1 ? 'in less than 1 month' : `in about ${left} months`,
    soon: left <= 3,
  };
}

// The next birthday: how many days away, and the age the child will be
export function nextBirthday(dob) {
  const b = parts(dob);
  if (!b) return null;
  const n = new Date(), today = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  let next = new Date(n.getFullYear(), b.m - 1, b.d);
  if (next < today) next = new Date(n.getFullYear() + 1, b.m - 1, b.d);
  return {
    days: Math.round((next - today) / 86400000),
    turning: next.getFullYear() - b.y,
    date: next.toLocaleDateString('en-CA', { month: 'long', day: 'numeric' }),
  };
}
