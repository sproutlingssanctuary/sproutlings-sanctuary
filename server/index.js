const express   = require('express');
const bcrypt    = require('bcryptjs');
const jwt       = require('jsonwebtoken');
const path      = require('path');
const crypto    = require('crypto');
const { Pool, types } = require('pg');
types.setTypeParser(1082, v => v); // keep dates as plain YYYY-MM-DD

const app        = express();
const PORT       = process.env.PORT || 3001;
// The key that signs logins. A random one is made on first start and kept in the database.
let JWT_SECRET = process.env.JWT_SECRET || '';
const OLD_PUBLIC_KEY = 'sproutlings2024secretkey'; // was visible in the code, never accepted again
const STARTER_PASSWORD = 'admin1234';              // must be changed at the first sign-in
const MIN_PASSWORD = 8;

app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function query(sql, params = []) {
  const client = await pool.connect();
  try { const res = await client.query(sql, params); return res.rows; }
  finally { client.release(); }
}
async function queryOne(sql, params = []) { const r = await query(sql, params); return r[0]||null; }

// Counts tries in memory, so PINs and passwords cannot be guessed over and over
function limiter(max, windowMs) {
  const seen = new Map();
  const current = key => { const e = seen.get(key); if (e && e.until <= Date.now()) { seen.delete(key); return null; } return e || null; };
  return {
    blocked: key => (current(key)?.n || 0) >= max,
    hit: key => {
      const e = current(key);
      if (e) e.n++; else {
        if (seen.size > 5000) for (const k of [...seen.keys()]) current(k);
        seen.set(key, { n: 1, until: Date.now() + windowMs });
      }
    },
    clear: key => seen.delete(key),
  };
}

async function initDb() {
  await query(`
    CREATE TABLE IF NOT EXISTS staff (
      id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL, role TEXT DEFAULT 'staff',
      created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT * 1000
    );
    CREATE TABLE IF NOT EXISTS children (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, age INTEGER,
      initials TEXT, color TEXT DEFAULT '#3A8C6E', parents TEXT,
      emergency_contact TEXT, notes TEXT, pin TEXT, photo TEXT,
      active INTEGER DEFAULT 1,
      created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT * 1000
    );
    CREATE TABLE IF NOT EXISTS attendance (
      id SERIAL PRIMARY KEY, child_id INTEGER NOT NULL,
      date TEXT NOT NULL, check_in BIGINT, check_out BIGINT, who TEXT
    );
    CREATE TABLE IF NOT EXISTS daily_logs (
      id SERIAL PRIMARY KEY, child_id INTEGER NOT NULL,
      date TEXT NOT NULL, type TEXT NOT NULL, note TEXT,
      created_by TEXT, created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT * 1000
    );
  `);
  await query(`
    ALTER TABLE children ADD COLUMN IF NOT EXISTS dob DATE;
    ALTER TABLE attendance ADD COLUMN IF NOT EXISTS absent INTEGER DEFAULT 0;
    CREATE TABLE IF NOT EXISTS transitions (
      id SERIAL PRIMARY KEY, child_id INTEGER NOT NULL,
      expected_exit_date DATE, status TEXT DEFAULT 'active', notes TEXT
    );
    CREATE TABLE IF NOT EXISTS diaper_changes (
      id SERIAL PRIMARY KEY, child_id INTEGER NOT NULL,
      date TEXT NOT NULL, changed_at BIGINT NOT NULL, kind TEXT NOT NULL,
      note TEXT, created_by TEXT
    );
    CREATE INDEX IF NOT EXISTS diaper_changes_date ON diaper_changes (date);
    CREATE TABLE IF NOT EXISTS outdoor_inspections (
      date TEXT PRIMARY KEY, status TEXT NOT NULL,
      garbage INTEGER, glass INTEGER, feces INTEGER, equipment INTEGER, surface INTEGER,
      notes TEXT, initials TEXT, entered_on TEXT
    );
    CREATE TABLE IF NOT EXISTS fire_drills (
      id SERIAL PRIMARY KEY, date TEXT NOT NULL,
      start_time TEXT NOT NULL, end_time TEXT NOT NULL, duration_min DOUBLE PRECISION,
      children TEXT, staff TEXT, issues TEXT, modifications TEXT, initials TEXT
    );
  `);
  if (!JWT_SECRET || JWT_SECRET === OLD_PUBLIC_KEY) {
    await query('CREATE TABLE IF NOT EXISTS app_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
    await query("INSERT INTO app_secrets (name,value) VALUES ('login_key',$1) ON CONFLICT (name) DO NOTHING", [crypto.randomBytes(48).toString('hex')]);
    JWT_SECRET = (await queryOne("SELECT value FROM app_secrets WHERE name='login_key'")).value;
  }
  const s = await queryOne('SELECT id FROM staff LIMIT 1');
  if (!s) {
    await query(`INSERT INTO staff (username,password_hash,role) VALUES ($1,$2,'admin')`,
      ['admin', bcrypt.hashSync(STARTER_PASSWORD, 10)]);
    console.log('Admin account created. Choose a new password at the first sign-in.');
  }
  console.log('Database ready');
}

// ─── Daycare time & automatic 5:00 PM check-out ─────────────────────────────
// B.C. stays on UTC-7 all year (no clock changes since March 8, 2026).
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
const BC_OFFSET_MS = 7 * HOUR_MS;
const CLOSING_HOUR = 17; // 5:00 PM — change this number to change the closing time
const AUTO_NOTE = 'auto check-out';

// Today's date at the daycare, e.g. "2026-12-25"
function daycareToday() {
  return new Date(Date.now() - BC_OFFSET_MS).toISOString().slice(0, 10);
}

// Whole months between a birth date and another day (both YYYY-MM-DD)
function ageMonths(dob, onDate = daycareToday()) {
  const p = s => /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  const b = p(dob), n = p(onDate);
  if (!b || !n) return null;
  const months = (n[1] - b[1]) * 12 + (n[2] - b[2]) - (Number(n[3]) < Number(b[3]) ? 1 : 0);
  return months < 0 ? null : months;
}
function ageYears(dob, age) {
  const m = ageMonths(dob);
  return m == null ? (age || null) : Math.floor(m / 12);
}
// Months until a child turns 3, then years
function ageText(months, years) {
  if (months == null) return years == null ? '' : `${years} years`;
  return months < 36 ? `${months} months` : `${Math.floor(months / 12)} years`;
}

// Checks out every child who was left checked in, at 5:00 PM on the day they
// arrived. A child who arrives after 5:00 PM is left alone until the next day.
async function autoCheckOut() {
  const now = Date.now();
  const startOfToday = Math.floor((now - BC_OFFSET_MS) / DAY_MS) * DAY_MS + BC_OFFSET_MS;
  const closing = `(((check_in - ${BC_OFFSET_MS}) / ${DAY_MS}) * ${DAY_MS} + ${BC_OFFSET_MS + CLOSING_HOUR * HOUR_MS})`;
  const rows = await query(
    `UPDATE attendance
        SET check_out = GREATEST(check_in, ${closing}),
            who = CASE WHEN COALESCE(who,'') = '' THEN $3 ELSE who || ' (' || $3 || ')' END
      WHERE check_in IS NOT NULL AND check_out IS NULL
        AND (check_in < $2::bigint OR (check_in < ${closing} AND ${closing} <= $1::bigint))
      RETURNING id`,
    [now, startOfToday, AUTO_NOTE]
  );
  if (rows.length) console.log(`Auto check-out: ${rows.length} record(s)`);
  return rows.length;
}

// Same, but a failure never blocks the page that is loading
async function autoCheckOutSafely() {
  try { await autoCheckOut(); } catch(e) { console.error('Auto check-out failed:', e.message); }
}

function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try { req.user = jwt.verify(token, JWT_SECRET); }
  catch { return res.status(401).json({ error: 'Invalid token' }); }
  // Still using the starter password: only choosing a new one is allowed
  if (req.user.must_change && !(req.method === 'PUT' && req.path === `/api/staff/${req.user.id}/password`))
    return res.status(401).json({ error: 'Please choose a new password' });
  next();
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

const signToken = (s, extra = {}) => jwt.sign({ id: s.id, username: s.username, role: s.role, ...extra }, JWT_SECRET, { expiresIn: '12h' });
const loginByPlace = limiter(8, 15 * 60000), loginByName = limiter(60, 15 * 60000);

app.post('/api/auth/login', async (req, res) => {
  try {
    const username = String(req.body.username || ''), password = String(req.body.password || '');
    const place = `${req.ip}|${username}`;
    if (loginByPlace.blocked(place) || loginByName.blocked(username))
      return res.status(429).json({ error: 'Too many wrong passwords. Please wait 15 minutes.' });
    const s = await queryOne('SELECT * FROM staff WHERE username=$1', [username]);
    if (!s || !bcrypt.compareSync(password, s.password_hash)) {
      loginByPlace.hit(place); loginByName.hit(username);
      return res.status(403).json({ error: 'Wrong username or password' });
    }
    loginByPlace.clear(place);
    const must_change = password === STARTER_PASSWORD;
    res.json({ token: signToken(s, must_change ? { must_change } : {}), must_change, user: { id: s.id, username: s.username, role: s.role } });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/children/full', auth, async (_req, res) => {
  try { res.json(await query('SELECT * FROM children WHERE active=1 ORDER BY name')); }
  catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/children', auth, async (req, res) => {
  try {
    const { name, age, dob, initials, color, parents, emergency_contact, notes, pin, photo } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });
    const ini = initials || name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
    const r = await query(
      `INSERT INTO children (name,age,initials,color,parents,emergency_contact,notes,pin,photo,dob) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [name, ageYears(dob, age), ini, color||'#3A8C6E', parents||'', emergency_contact||'', notes||'', pin||'', photo||null, dob||null]
    );
    res.json({ id: r[0].id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/children/:id', auth, async (req, res) => {
  try {
    const { name, age, dob, initials, color, parents, emergency_contact, notes, pin, photo } = req.body;
    await query(
      `UPDATE children SET name=$1,age=COALESCE($2,age),initials=$3,color=$4,parents=$5,emergency_contact=$6,notes=$7,pin=$8,photo=$9,dob=$10 WHERE id=$11`,
      [name, ageYears(dob, age), initials, color, parents||'', emergency_contact||'', notes||'', pin||'', photo||null, dob||null, req.params.id]
    );
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/children/:id', auth, adminOnly, async (req, res) => {
  try { await query('UPDATE children SET active=0 WHERE id=$1', [req.params.id]); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// ─── Parent screen (no login) ───────────────────────────────────────────────
// Sends as little as possible: a name search, and one child's details after the PIN.
const kioskSearches = limiter(60, 60000);
const pinByPlace = limiter(5, 15 * 60000), pinByChild = limiter(30, DAY_MS);

app.get('/api/kiosk/search', async (req, res) => {
  try {
    if (kioskSearches.blocked(req.ip)) return res.status(429).json({ error: 'Too many searches. Please wait a minute.' });
    kioskSearches.hit(req.ip);
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q.length < 3) return res.json([]);
    const rows = await query('SELECT id,name,initials,color,pin FROM children WHERE active=1 ORDER BY name');
    res.json(rows
      .filter(c => { const n = c.name.toLowerCase(); return n.startsWith(q) || n.split(/\s+/).some(w => w.startsWith(q)); })
      .slice(0, 6)
      .map(({ pin, ...c }) => ({ ...c, has_pin: !!pin })));
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/kiosk/count', async (_req, res) => {
  try {
    const r = await queryOne('SELECT COUNT(DISTINCT child_id)::int AS here FROM attendance WHERE date=$1 AND check_in IS NOT NULL AND check_out IS NULL', [daycareToday()]);
    res.json({ here: r.here });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Returns the child when the PIN is right (or none is set). Otherwise answers the request and returns null.
async function childWithPin(req, res) {
  const { childId, pin } = req.body;
  const c = Number.isInteger(childId) ? await queryOne('SELECT * FROM children WHERE id=$1 AND active=1', [childId]) : null;
  if (!c) { res.status(404).json({ error: 'Child not found' }); return null; }
  if (!c.pin) return c;
  const place = `${req.ip}|${c.id}`;
  if (pinByPlace.blocked(place) || pinByChild.blocked(c.id)) {
    res.status(429).json({ error: 'Too many wrong PINs. Please ask your caregiver.' }); return null;
  }
  if (String(pin || '') !== c.pin) {
    pinByPlace.hit(place); pinByChild.hit(c.id);
    res.status(403).json({ error: 'Wrong PIN. Please try again.' }); return null;
  }
  pinByPlace.clear(place);
  return c;
}

app.post('/api/kiosk/open', async (req, res) => {
  try {
    const c = await childWithPin(req, res);
    if (!c) return;
    await autoCheckOutSafely();
    const last = await queryOne('SELECT check_in,check_out FROM attendance WHERE child_id=$1 AND date=$2 AND check_in IS NOT NULL ORDER BY check_in DESC LIMIT 1', [c.id, daycareToday()]);
    res.json({
      id: c.id, age: c.age, age_months: ageMonths(c.dob),
      birthday_today: !!c.dob && c.dob.slice(5, 10) === daycareToday().slice(5),
      check_in: last ? last.check_in : null, check_out: last ? last.check_out : null,
    });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/attendance/checkin', async (req, res) => {
  try {
    const { childId, who } = req.body;
    if (!await childWithPin(req, res)) return;
    const today = daycareToday();
    const now = Date.now();
    const r = await query(
      `INSERT INTO attendance (child_id,date,check_in,who) VALUES ($1,$2,$3,$4) RETURNING id`,
      [childId, today, now, who||'']
    );
    await clearAbsent(childId, today).catch(e => console.error('Could not clear absent mark:', e.message));
    res.json({ id: r[0].id, checkIn: now });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/attendance/checkout', async (req, res) => {
  try {
    const { childId, who } = req.body;
    if (!await childWithPin(req, res)) return;
    const today = daycareToday();
    const now = Date.now();
    const open = await queryOne(
      `SELECT id FROM attendance WHERE child_id=$1 AND date=$2 AND check_out IS NULL ORDER BY check_in DESC LIMIT 1`,
      [childId, today]
    );
    if (!open) return res.status(400).json({ error: 'No open check-in' });
    await query(`UPDATE attendance SET check_out=$1,who=$2 WHERE id=$3`, [now, who||'', open.id]);
    res.json({ ok: true, checkOut: now });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/attendance/today', auth, async (_req, res) => {
  try {
    await autoCheckOutSafely();
    const today = daycareToday();
    res.json(await query(
      `SELECT a.*,c.name,c.initials,c.color,c.age FROM attendance a JOIN children c ON a.child_id=c.id WHERE a.date=$1 ORDER BY a.check_in DESC`,
      [today]
    ));
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/attendance/history', auth, async (req, res) => {
  try {
    await autoCheckOutSafely();
    const { child_id, date_from, date_to, limit=200 } = req.query;
    let q = `SELECT a.*,c.name,c.initials,c.color FROM attendance a JOIN children c ON a.child_id=c.id WHERE 1=1`;
    const p = [];
    if (child_id)  { p.push(child_id);  q += ` AND a.child_id=$${p.length}`; }
    if (date_from) { p.push(date_from); q += ` AND a.date>=$${p.length}`; }
    if (date_to)   { p.push(date_to);   q += ` AND a.date<=$${p.length}`; }
    p.push(Number(limit)); q += ` ORDER BY a.date DESC,a.check_in DESC LIMIT $${p.length}`;
    res.json(await query(q, p));
  } catch(e) { res.status(500).json({ error: e.message }); }
});
// A visit replaces an "absent" mark for the same day
function clearAbsent(childId, date) {
  return query('DELETE FROM attendance WHERE child_id=$1 AND date=$2 AND check_in IS NULL AND check_out IS NULL', [childId, date]);
}

app.post('/api/attendance/absent', auth, async (req, res) => {
  try {
    const { childId } = req.body, today = daycareToday();
    const child = await queryOne('SELECT id FROM children WHERE id=$1 AND active=1', [childId]);
    if (!child) return res.status(400).json({ error: 'Child not found' });
    const have = await queryOne('SELECT id FROM attendance WHERE child_id=$1 AND date=$2 LIMIT 1', [childId, today]);
    if (have) return res.json({ id: have.id });
    const r = await query('INSERT INTO attendance (child_id,date,absent) VALUES ($1,$2,1) RETURNING id', [childId, today]);
    res.json({ id: r[0].id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Staff add a visit that was never checked in on the day
app.post('/api/attendance/manual', auth, async (req, res) => {
  try {
    const { childId, date, check_in, check_out, who } = req.body;
    const bad = msg => res.status(400).json({ error: msg });
    const inMs = Number(check_in), outMs = check_out ? Number(check_out) : null;
    if (!childId) return bad('Please choose a child');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return bad('Please choose a date');
    if (date > daycareToday()) return bad('The date cannot be in the future');
    if (!inMs) return bad('Please enter the check-in time');
    if (new Date(inMs - BC_OFFSET_MS).toISOString().slice(0, 10) !== date) return bad('The check-in time does not match the date');
    if (outMs !== null && !(outMs > inMs)) return bad('Check-out must be after check-in');
    if (inMs > Date.now() || outMs > Date.now()) return bad('The time cannot be in the future');
    const child = await queryOne('SELECT id,name FROM children WHERE id=$1 AND active=1', [childId]);
    if (!child) return bad('Child not found');
    const exists = await queryOne('SELECT id FROM attendance WHERE child_id=$1 AND date=$2 AND check_in IS NOT NULL LIMIT 1', [childId, date]);
    if (exists) return res.status(409).json({ error: `${child.name} already has a record on ${date}. Find that day in History and edit it instead.` });
    await clearAbsent(childId, date);
    const by = (who || '').trim();
    const r = await query(
      `INSERT INTO attendance (child_id,date,check_in,check_out,who) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [childId, date, inMs, outMs, by ? `${by} (added later)` : 'added later']
    );
    res.json({ id: r[0].id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/attendance/:id', auth, async (req, res) => {
  try { await query('DELETE FROM attendance WHERE id=$1', [req.params.id]); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});
// The caregiver signs a child out with the real pickup time and who came.
// Works while the child is signed in, or to correct an automatic 5:00 PM check-out.
app.post('/api/attendance/:id/pickup', auth, async (req, res) => {
  try {
    const bad = msg => res.status(400).json({ error: msg });
    const out = Number(req.body.check_out), who = String(req.body.who || '').trim();
    if (!who) return bad('Please enter who picked up the child');
    if (!out) return bad('Please enter the pickup time');
    const r = await queryOne('SELECT * FROM attendance WHERE id=$1', [req.params.id]);
    if (!r || !r.check_in) return res.status(404).json({ error: 'Record not found' });
    const wasAuto = !!r.check_out && String(r.who || '').includes(AUTO_NOTE);
    if (r.check_out && !wasAuto) return res.status(409).json({ error: 'This child is already signed out' });
    if (out > Date.now()) return bad('The pickup time cannot be in the future');
    if (out <= Number(r.check_in)) return bad('Pickup must be after sign-in');
    if (new Date(out - BC_OFFSET_MS).toISOString().slice(0, 10) !== r.date) return bad('The pickup time does not match the date');
    const note = wasAuto ? 'signed out by caregiver, time added later' : 'signed out by caregiver';
    await query('UPDATE attendance SET check_out=$1,who=$2 WHERE id=$3', [out, `${who} (${note})`, r.id]);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/attendance/auto-signout', auth, async (_req, res) => {
  try { res.json({ ok: true, signed_out: await autoCheckOut() }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/attendance/:id', auth, async (req, res) => {
  try {
    const { check_in, check_out, who } = req.body;
    await query('UPDATE attendance SET check_in=$1,check_out=$2,who=$3 WHERE id=$4',
      [check_in||null, check_out||null, who||'', req.params.id]);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/logs', auth, async (req, res) => {
  try {
    const { date, child_id } = req.query;
    let q = `SELECT l.*,c.name,c.initials,c.color FROM daily_logs l JOIN children c ON l.child_id=c.id WHERE 1=1`;
    const p = [];
    if (date)     { p.push(date);     q += ` AND l.date=$${p.length}`; }
    if (child_id) { p.push(child_id); q += ` AND l.child_id=$${p.length}`; }
    res.json(await query(q+' ORDER BY l.created_at DESC', p));
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/logs', auth, async (req, res) => {
  try {
    const { childId, date, type, note } = req.body;
    if (!childId||!note) return res.status(400).json({ error: 'childId and note required' });
    const r = await query(
      `INSERT INTO daily_logs (child_id,date,type,note,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [childId, date||new Date().toISOString().slice(0,10), type||'note', note, req.user.username, Date.now()]
    );
    res.json({ id: r[0].id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/logs/:id', auth, async (req, res) => {
  try { await query('DELETE FROM daily_logs WHERE id=$1', [req.params.id]); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// ─── Diaper changes ──────────────────────────────────────────────────────────
const DIAPER_KINDS = ['wet', 'poop', 'both', 'dry'];
app.get('/api/diapers', auth, async (req, res) => {
  try {
    const { date_from, date_to, child_id } = req.query;
    let q = `SELECT d.*,c.name FROM diaper_changes d JOIN children c ON d.child_id=c.id WHERE 1=1`;
    const p = [];
    if (child_id)  { p.push(child_id);  q += ` AND d.child_id=$${p.length}`; }
    if (date_from) { p.push(date_from); q += ` AND d.date>=$${p.length}`; }
    if (date_to)   { p.push(date_to);   q += ` AND d.date<=$${p.length}`; }
    res.json(await query(q + ' ORDER BY d.changed_at DESC, d.id DESC', p));
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/diapers', auth, async (req, res) => {
  try {
    const { childId, kind, changed_at, note } = req.body;
    const at = changed_at === undefined ? Date.now() : Number(changed_at);
    if (!DIAPER_KINDS.includes(kind)) return res.status(400).json({ error: 'Please choose wet, poop, both or dry' });
    if (!Number.isFinite(at) || at <= 0) return res.status(400).json({ error: 'Please enter a date and time' });
    if (at > Date.now() + 60000) return res.status(400).json({ error: 'The time cannot be in the future' });
    const child = await queryOne('SELECT id FROM children WHERE id=$1 AND active=1', [childId]);
    if (!child) return res.status(400).json({ error: 'Please choose a child' });
    const date = new Date(at - BC_OFFSET_MS).toISOString().slice(0, 10);
    const r = await query(
      `INSERT INTO diaper_changes (child_id,date,changed_at,kind,note,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [childId, date, at, kind, (note||'').trim(), req.user.username]
    );
    res.json({ id: r[0].id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/diapers/:id', auth, async (req, res) => {
  try { await query('DELETE FROM diaper_changes WHERE id=$1', [req.params.id]); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

// ─── Outdoor play area inspections ───────────────────────────────────────────
const OUTDOOR_CHECKS = ['garbage', 'glass', 'feces', 'equipment', 'surface'];
const OUTDOOR_COLS = ['date', 'status', ...OUTDOOR_CHECKS, 'notes', 'initials', 'entered_on'].join(',');
// Returns the values to save for one day, or throws a message for the person
function outdoorValues(date, b) {
  const fail = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
  const today = daycareToday(), notes = String(b.notes || '').trim(), initials = String(b.initials || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || Number.isNaN(Date.parse(date))) fail('Please choose a date');
  if (b.status === 'closed') return [date, 'closed', null, null, null, null, null, notes || 'Closed', '', today];
  if (b.status !== 'checked') fail('Please choose inspected or closed');
  if (date > today) fail('An inspection cannot be saved for a future date');
  const checks = OUTDOOR_CHECKS.map(k => b[k]);
  if (checks.some(v => v !== 0 && v !== 1)) fail('Please answer all 5 checks');
  if (checks.includes(0) && !notes) fail('Please write what the problem was');
  if (!initials) fail('Please add your initials');
  return [date, 'checked', ...checks, notes, initials, today];
}
const outdoorInsert = `INSERT INTO outdoor_inspections (${OUTDOOR_COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (date)`;

app.get('/api/outdoor', auth, async (_req, res) => {
  try { res.json(await query('SELECT * FROM outdoor_inspections ORDER BY date DESC')); } catch(e) { drillError(res, e); }
});
app.post('/api/outdoor/days', auth, async (req, res) => {
  try {
    const ok = Object.fromEntries(OUTDOOR_CHECKS.map(k => [k, 1]));
    const list = (Array.isArray(req.body.dates) ? req.body.dates : []).slice(0, 62).map(d => outdoorValues(d, { ...req.body, ...ok }));
    let added = 0; // days that already have a record are never changed here
    for (const v of list) added += (await query(`${outdoorInsert} DO NOTHING RETURNING date`, v)).length;
    res.json({ added });
  } catch(e) { drillError(res, e); }
});
app.put('/api/outdoor/:date', auth, async (req, res) => {
  try {
    await query(`${outdoorInsert} DO UPDATE SET status=$2,garbage=$3,glass=$4,feces=$5,equipment=$6,surface=$7,notes=$8,initials=$9,
      entered_on=CASE WHEN outdoor_inspections.status=$2 THEN outdoor_inspections.entered_on ELSE $10 END`, outdoorValues(req.params.date, req.body));
    res.json({ ok: true });
  } catch(e) { drillError(res, e); }
});
app.delete('/api/outdoor/:date', auth, async (req, res) => {
  try { await query('DELETE FROM outdoor_inspections WHERE date=$1', [req.params.date]); res.json({ ok: true }); } catch(e) { drillError(res, e); }
});

// ─── Fire drills ─────────────────────────────────────────────────────────────
const DRILL_COLS = 'date,start_time,end_time,duration_min,children,staff,issues,modifications,initials';
// Returns the values to save, or throws a message for the person
function drillValues(b) {
  const fail = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) fail('Please enter the date');
  if (b.date > daycareToday()) fail('The date cannot be in the future');
  if (!time.test(b.start_time || '') || !time.test(b.end_time || '')) fail('Please enter the start and end times');
  if (b.end_time < b.start_time) fail('The end time must be after the start time');
  const mins = b.duration_min == null || b.duration_min === '' ? null : Number(b.duration_min);
  if (mins !== null && !(mins >= 0 && mins < 1440)) fail('Please check the duration');
  if (!String(b.children || '').trim()) fail('Please choose the children who were present');
  return [b.date, b.start_time, b.end_time, mins, ...['children', 'staff', 'issues', 'modifications', 'initials'].map(k => String(b[k] || '').trim())];
}
const drillError = (res, e) => res.status(e.status || 500).json({ error: e.message });
const insertDrill = v => query(`INSERT INTO fire_drills (${DRILL_COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, v);

app.get('/api/drills', auth, async (_req, res) => {
  try { res.json(await query('SELECT * FROM fire_drills ORDER BY date DESC, start_time DESC')); } catch(e) { drillError(res, e); }
});
app.post('/api/drills', auth, async (req, res) => {
  try { res.json({ id: (await insertDrill(drillValues(req.body)))[0].id }); } catch(e) { drillError(res, e); }
});
app.post('/api/drills/import', auth, async (req, res) => {
  try {
    const list = (Array.isArray(req.body.drills) ? req.body.drills : []).map(drillValues); // check all before saving any
    let added = 0;
    for (const v of list) {
      if (await queryOne('SELECT id FROM fire_drills WHERE date=$1 AND start_time=$2', [v[0], v[1]])) continue;
      await insertDrill(v); added++;
    }
    res.json({ added, skipped: list.length - added });
  } catch(e) { drillError(res, e); }
});
app.put('/api/drills/:id', auth, async (req, res) => {
  try {
    await query('UPDATE fire_drills SET date=$1,start_time=$2,end_time=$3,duration_min=$4,children=$5,staff=$6,issues=$7,modifications=$8,initials=$9 WHERE id=$10', [...drillValues(req.body), req.params.id]);
    res.json({ ok: true });
  } catch(e) { drillError(res, e); }
});
app.delete('/api/drills/:id', auth, async (req, res) => {
  try { await query('DELETE FROM fire_drills WHERE id=$1', [req.params.id]); res.json({ ok: true }); } catch(e) { drillError(res, e); }
});

// ─── Transitions ─────────────────────────────────────────────────────────────
app.get('/api/transitions', auth, async (_req, res) => {
  try { res.json(await query('SELECT * FROM transitions ORDER BY expected_exit_date')); }
  catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/transitions', auth, async (req, res) => {
  try {
    const { childId, expected_exit_date, status, notes } = req.body;
    if (!childId) return res.status(400).json({ error: 'Please choose a child' });
    const r = await query(
      `INSERT INTO transitions (child_id,expected_exit_date,status,notes) VALUES ($1,$2,$3,$4) RETURNING id`,
      [childId, expected_exit_date||null, status||'active', notes||'']
    );
    res.json({ id: r[0].id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/transitions/:id', auth, async (req, res) => {
  try {
    const { expected_exit_date, status, notes } = req.body;
    await query('UPDATE transitions SET expected_exit_date=$1,status=$2,notes=$3 WHERE id=$4',
      [expected_exit_date||null, status||'active', notes||'', req.params.id]);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/transitions/:id', auth, async (req, res) => {
  try { await query('DELETE FROM transitions WHERE id=$1', [req.params.id]); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/staff', auth, adminOnly, async (_req, res) => {
  try { res.json(await query('SELECT id,username,role,created_at FROM staff ORDER BY id')); }
  catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/staff', auth, adminOnly, async (req, res) => {
  try {
    const { username, password, role } = req.body;
    if (!username||!password) return res.status(400).json({ error: 'Username and password required' });
    if (String(password).length < MIN_PASSWORD || password === STARTER_PASSWORD) return res.status(400).json({ error: `Please use a different password with at least ${MIN_PASSWORD} characters` });
    const r = await query(
      `INSERT INTO staff (username,password_hash,role,created_at) VALUES ($1,$2,$3,$4) RETURNING id`,
      [username, bcrypt.hashSync(password,10), role||'staff', Date.now()]
    );
    res.json({ id: r[0].id });
  } catch(e) { res.status(400).json({ error: 'Username already exists' }); }
});
app.delete('/api/staff/:id', auth, adminOnly, async (req, res) => {
  try { await query('DELETE FROM staff WHERE id=$1', [req.params.id]); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/staff/:id/password', auth, async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (req.user.role !== 'admin' && String(req.user.id) !== req.params.id) return res.status(403).json({ error: 'You can only change your own password' });
    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD) return res.status(400).json({ error: `Please use at least ${MIN_PASSWORD} characters` });
    if (newPassword === STARTER_PASSWORD) return res.status(400).json({ error: 'Please choose a different password' });
    await query('UPDATE staff SET password_hash=$1 WHERE id=$2', [bcrypt.hashSync(newPassword,10), req.params.id]);
    res.json({ ok: true, ...(String(req.user.id) === req.params.id ? { token: signToken(req.user) } : {}) });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/attendance-csv', auth, async (req, res) => {
  try {
    await autoCheckOutSafely();
    const { date_from, date_to, child_id } = req.query;
    let q = `SELECT a.date,c.name,c.age,c.dob,a.check_in,a.check_out,a.who FROM attendance a JOIN children c ON a.child_id=c.id WHERE 1=1`;
    const p = [];
    if (child_id)  { p.push(child_id);  q += ` AND a.child_id=$${p.length}`; }
    if (date_from) { p.push(date_from); q += ` AND a.date>=$${p.length}`; }
    if (date_to)   { p.push(date_to);   q += ` AND a.date<=$${p.length}`; }
    const rows = await query(q+' ORDER BY a.date DESC,c.name', p);
    const ft = ts => ts ? new Date(Number(ts) - BC_OFFSET_MS).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'}) : '';
    const fd = (a,b) => a&&b ? Math.round((Number(b)-Number(a))/60000)+' min' : '';
    let csv = 'Date,Child,Age,Check In,Check Out,By\n';
    rows.forEach(r => { csv += `${r.date},"${r.name}",${ageText(ageMonths(r.dob, r.date), r.age)},${ft(r.check_in)},${ft(r.check_out)},"${r.who||''}"\n`; });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=attendance_${new Date().toISOString().slice(0,10)}.csv`);
    res.send(csv);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(__dirname, '../dist');
  app.use(require('express').static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

initDb().then(() => {
  autoCheckOutSafely();
  setInterval(autoCheckOutSafely, 60000); // check every minute
  app.listen(PORT, () => console.log(`\n🌱 Sproutlings Sanctuary on port ${PORT}\n`));
}).catch(err => { console.error(err); process.exit(1); });
