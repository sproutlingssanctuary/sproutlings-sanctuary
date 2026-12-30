import React, { useState, useEffect, useCallback } from 'react';
import { Avatar, Btn, EmptyState, Modal, Field } from './UI';
import Icon from './Icon';
import * as api from '../utils/api';
import { DailyAlert } from './AttendanceHistory';
import { closedReason } from '../utils/outdoor';
import { calcAgeDisplay, calcAgeMonths, turnsThree, nextBirthday } from '../utils/age';

// A diaper check is suggested when this many hours pass without a change
const DIAPER_HOURS = 2;
const BIRTHDAY_DAYS = 30;
// From 4:30 PM, a reminder lists children who are still signed in (the app closes the day at 5:00 PM)
const PICKUP_FROM = 16 * 60 + 30;

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function fmt(ts) {
  const ms = Number(ts);
  return ms > 0 ? new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '—';
}

function span(ms) {
  const mins = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(mins / 60), m = mins % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function QRModal({ url, onClose }) {
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}`;
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
    }} onClick={onClose}>
      <div className="glass slide-up" style={{
        borderRadius: 'var(--radius)', padding: 40, maxWidth: 420, width: '90%',
        textAlign: 'center', boxShadow: 'var(--shadow-lg)',
      }} onClick={e => e.stopPropagation()}>
        <h2 style={{ fontSize: 22, fontWeight: 900, marginBottom: 8 }}>Parent Check-In QR Code</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 24, fontWeight: 500 }}>
          Parents scan this to open the check-in kiosk on their phone
        </p>
        <img src={qrUrl} alt="QR" style={{ width: 250, height: 250, borderRadius: 'var(--radius-sm)', border: '1.5px solid var(--border)', marginBottom: 20 }} />
        <div style={{
          background: 'var(--bg)', borderRadius: 'var(--radius-sm)', padding: '10px 16px',
          fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all', marginBottom: 24, fontWeight: 500,
        }}>{url}</div>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
          <button onClick={() => window.print()} className="ripple-btn btn-glow" style={{
            padding: '12px 24px', borderRadius: 'var(--radius-sm)', border: 'none',
            background: 'var(--primary)', color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer',
          }}>Print QR Code</button>
          <button onClick={onClose} style={{
            padding: '12px 24px', borderRadius: 'var(--radius-sm)',
            border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
            fontWeight: 800, fontSize: 14, cursor: 'pointer', color: 'var(--text-secondary)',
          }}>Close</button>
        </div>
      </div>
    </div>
  );
}


function Panel({ title, icon, action, children }) {
  return (
    <section style={{ background: 'var(--bg-elevated)', borderRadius: 20, padding: 22, boxShadow: 'var(--shadow)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        {icon && <span style={{ color: 'var(--primary)', display: 'inline-flex' }}><Icon name={icon} size={22} /></span>}
        <h3 style={{ fontSize: 19, fontWeight: 600, color: 'var(--text)', flex: 1 }}>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ child, detail, strong, right }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)' }}>
      <Avatar child={child} size={42} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text)' }}>{child.name}</div>
        <div style={{ fontSize: 14, fontWeight: strong ? 700 : 500, color: strong ? 'var(--warn-text)' : 'var(--text-secondary)' }}>{detail}</div>
      </div>
      {right}
    </div>
  );
}

// The caregiver signs a child out with the real time and who came
function PickupModal({ item, onClose, onSaved }) {
  const start = new Date();
  const [time, setTime] = useState(item.auto ? '' : `${pad(start.getHours())}:${pad(start.getMinutes())}`);
  const [who, setWho] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!time || !who.trim()) { setError('Please enter the pickup time and who came.'); return; }
    setSaving(true); setError('');
    try {
      await api.recordPickup(item.visit.id, { check_out: new Date(`${item.visit.date}T${time}:00`).getTime(), who });
      onSaved();
    } catch (e) { setError(e.message); setSaving(false); }
  };
  return (
    <Modal title={`Sign out ${item.child.name}`} onClose={onClose} width={420}>
      <Field label="Real pickup time" required><input type="time" value={time} onChange={e => setTime(e.target.value)} /></Field>
      <Field label="Picked up by" required><input value={who} onChange={e => setWho(e.target.value)} placeholder="Name" /></Field>
      {error && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 14, marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
        <Btn onClick={onClose} variant="ghost" full>Cancel</Btn>
        <Btn onClick={save} full disabled={saving}>{saving ? 'Saving...' : 'Sign out'}</Btn>
      </div>
    </Modal>
  );
}

const Quiet = ({ children }) => <p style={{ color: 'var(--text-muted)', fontSize: 15, fontWeight: 500 }}>{children}</p>;

export default function Dashboard({ onOpen }) {
  const [today, setToday]       = useState([]);
  const [children, setChildren] = useState([]);
  const [diapers, setDiapers]   = useState([]);
  const [drills, setDrills]     = useState(null);
  const [outdoor, setOutdoor]   = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');
  const [showQR, setShowQR]     = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pickup, setPickup]     = useState(null);

  const load = useCallback(async () => {
    try {
      const from = new Date(); from.setDate(from.getDate() - 14);
      const [recs, kids, changes, drillList, inspections] = await Promise.all([
        api.getToday(), api.getChildrenFull(), api.getDiapers({ date_from: dayStr(from) }), api.getDrills(), api.getOutdoor(),
      ]);
      setToday(recs); setChildren(kids); setDiapers(changes); setDrills(drillList); setOutdoor(inspections); setError('');
    } catch (e) { setError('Could not refresh. ' + e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(load, 30000); return () => clearInterval(id); }, [load]);

  const clearToday = async () => {
    if (!window.confirm("Delete ALL of today's attendance records? This cannot be undone.")) return;
    setClearing(true);
    try { await Promise.all(today.map(r => api.deleteAttendance(r.id))); }
    catch (e) { alert('Could not delete some records: ' + e.message); }
    finally { await load(); setClearing(false); }
  };
  const deleteRecord = async (id) => {
    if (!window.confirm('Delete this record?')) return;
    try { await api.deleteAttendance(id); await load(); }
    catch (e) { alert('Could not delete: ' + e.message); }
  };
  const markAbsent = async (child) => {
    if (!window.confirm(`Mark ${child.name} as absent for today?`)) return;
    try { await api.markAbsent(child.id); await load(); } catch (e) { alert(e.message); }
  };

  if (loading) return <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)', fontWeight: 500 }}>Loading dashboard...</div>;

  const now = Date.now(), todayDate = dayStr(new Date());
  const lastVisit = (c) => today.filter(r => r.child_id === c.id && r.check_in).sort((a, b) => Number(b.check_in) - Number(a.check_in))[0];
  const kids = children.map(c => {
    const visit = lastVisit(c);
    const mine = diapers.filter(d => d.child_id === c.id); // newest first
    const months = calcAgeMonths(c.dob);
    return {
      child: c, visit,
      here: !!visit && !visit.check_out,
      home: !!visit && !!visit.check_out,
      absent: !visit && today.some(r => r.child_id === c.id),
      // Under 3, or had a change in the last two weeks
      wearsDiapers: mine.length > 0 || (months !== null && months < 36),
      lastChange: mine.find(d => d.date === todayDate),
      three: turnsThree(c.dob), birthday: nextBirthday(c.dob),
    };
  });
  const here = kids.filter(k => k.here), home = kids.filter(k => k.home), absent = kids.filter(k => k.absent);
  const autoClosed = home.filter(k => (k.visit.who || '').includes('auto check-out')).map(k => ({ ...k, auto: true }));
  const clock = new Date(), closingSoon = clock.getHours() * 60 + clock.getMinutes() >= PICKUP_FROM;
  const toConfirm = [...(closingSoon ? here : []), ...autoClosed];
  const waiting = kids.filter(k => !k.here && !k.home && !k.absent);
  const since = (k) => Math.max(Number(k.lastChange?.changed_at || 0), Number(k.visit?.check_in || 0));
  const due = here.filter(k => k.wearsDiapers && now - since(k) >= DIAPER_HOURS * 3600000).sort((a, b) => since(a) - since(b));
  const three = kids.filter(k => k.three?.soon).sort((a, b) => (a.child.dob < b.child.dob ? -1 : 1));
  const birthdays = kids.filter(k => k.birthday && k.birthday.days <= BIRTHDAY_DAYS).sort((a, b) => a.birthday.days - b.birthday.days);
  const outdoorDue = outdoor && !closedReason(todayDate) && !outdoor.some(r => r.date === todayDate);
  const drillDue = drills && !drills.some(d => d.date.startsWith(todayDate.slice(0, 7)));
  const noDob = children.filter(c => !c.dob).length;
  const noPin = children.filter(c => !c.pin).length;
  const when = (d) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);

  return (
    <div>
      {showQR && <QRModal url={window.location.origin} onClose={() => setShowQR(false)} />}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 22 }}>
        <div>
          <h2 style={{ fontSize: 34, fontWeight: 600, color: 'var(--text)', lineHeight: 1.15 }}>{greeting()}</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: 16, fontWeight: 500, marginTop: 4 }}>
            {new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}.{' '}
            {here.length} here, {home.length} gone home, {waiting.length} not arrived{absent.length ? `, ${absent.length} absent` : ''}.
          </p>
        </div>
        <Btn onClick={() => setShowQR(true)} variant="ghost" size="sm">QR code for parents</Btn>
      </div>

      {error && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 14 }}>{error}</div>}
      {pickup && <PickupModal item={pickup} onClose={() => setPickup(null)} onSaved={() => { setPickup(null); load(); }} />}
      {toConfirm.length > 0 && (
        <div style={{ marginBottom: 22 }}>
          <Panel title="Pickup check" icon="alert">
            <Quiet>These children were not signed out by a parent. Add the real pickup time and who came.</Quiet>
            <div style={{ marginTop: 10 }}>
              {toConfirm.map(k => (
                <Row key={k.child.id} child={k.child} strong detail={k.auto ? `Closed by the app at ${fmt(k.visit.check_out)}` : 'Still signed in'}
                  right={<Btn onClick={() => setPickup(k)} size="sm">{k.auto ? 'Add real time' : 'Sign out'}</Btn>} />
              ))}
            </div>
          </Panel>
        </div>
      )}
      <DailyAlert allKids={children} todayRecords={today} onRefresh={load} />

      <div className="dash-grid">
        <div className="dash-stack">
          <Panel title={`Here now (${here.length})`} icon="child">
            {here.length === 0 ? <Quiet>No children are signed in yet.</Quiet> : here.map(k => (
              <Row key={k.child.id} child={k.child}
                detail={<>{calcAgeDisplay(k.child.dob, k.child.age)}, in since {fmt(k.visit.check_in)}{k.visit.who ? ` with ${k.visit.who}` : ''}
                  {k.child.notes && <span style={{ display: 'block', color: 'var(--danger)', fontWeight: 700 }}>Note: {k.child.notes}</span>}</>}
                right={<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>{k.wearsDiapers && <div style={{ textAlign: 'right', fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>Last diaper<br /><strong style={{ color: 'var(--text)' }}>{k.lastChange ? fmt(k.lastChange.changed_at) : 'None today'}</strong></div>}<Btn onClick={() => setPickup(k)} variant="ghost" size="sm">Sign out</Btn></div>}
              />
            ))}
          </Panel>

          {waiting.length > 0 && (
            <Panel title={`Not arrived (${waiting.length})`}>
              {waiting.map(k => (
                <Row key={k.child.id} child={k.child} detail={calcAgeDisplay(k.child.dob, k.child.age)}
                  right={<Btn onClick={() => markAbsent(k.child)} variant="ghost" size="sm">Mark absent</Btn>} />
              ))}
            </Panel>
          )}

          {home.length > 0 && (
            <Panel title={`Gone home (${home.length})`}>
              {home.map(k => (
                <Row key={k.child.id} child={k.child}
                  detail={`${fmt(k.visit.check_in)} to ${fmt(k.visit.check_out)} (${span(Number(k.visit.check_out) - Number(k.visit.check_in))})`} />
              ))}
            </Panel>
          )}
        </div>

        <div className="dash-stack">
          <Panel title="Diaper check" icon="diaper" action={<Btn onClick={() => onOpen('diapers')} size="sm">Record</Btn>}>
            {due.length === 0
              ? <Quiet>{here.some(k => k.wearsDiapers) ? 'Everyone is up to date.' : 'No one to check right now.'}</Quiet>
              : due.map(k => (
                <Row key={k.child.id} child={k.child} strong
                  detail={k.lastChange && Number(k.lastChange.changed_at) >= Number(k.visit.check_in)
                    ? `Changed ${span(now - since(k))} ago`
                    : `No change since arriving ${span(now - since(k))} ago`} />
              ))}
          </Panel>

          {outdoorDue && (
            <Panel title="Outdoor inspection" icon="alert" action={<Btn onClick={() => onOpen('outdoor')} size="sm">Open</Btn>}>
              <p style={{ color: 'var(--warn-text)', fontSize: 15, fontWeight: 700 }}>Today's outdoor inspection is not done yet.</p>
            </Panel>
          )}

          {drillDue && (
            <Panel title="Fire drill" icon="alert" action={<Btn onClick={() => onOpen('drills')} size="sm">Open</Btn>}>
              <p style={{ color: 'var(--warn-text)', fontSize: 15, fontWeight: 700 }}>
                {new Date().toLocaleDateString('en-CA', { month: 'long' })}'s drill is not done yet.
              </p>
              {drills[0] && <Quiet>Last drill: {new Date(drills[0].date + 'T12:00:00').toLocaleDateString('en-CA', { month: 'long', day: 'numeric' })}</Quiet>}
            </Panel>
          )}

          <Panel title="Turning 3 soon" icon="grow" action={<Btn onClick={() => onOpen('transitions')} variant="ghost" size="sm">Plan</Btn>}>
            {three.length === 0 ? <Quiet>No one in the next 3 months.</Quiet>
              : three.map(k => <Row key={k.child.id} child={k.child} detail={`${calcAgeDisplay(k.child.dob)}, turns 3 on ${k.three.date}`} />)}
          </Panel>

          <Panel title="Birthdays coming up" icon="cake">
            {birthdays.length === 0 ? <Quiet>None in the next {BIRTHDAY_DAYS} days.</Quiet>
              : birthdays.map(k => <Row key={k.child.id} child={k.child} strong={k.birthday.days === 0} detail={`Turns ${k.birthday.turning} ${when(k.birthday.days)}, ${k.birthday.date}`} />)}
          </Panel>

          {noPin > 0 && (
            <button onClick={() => onOpen('children')} style={{ textAlign: 'left', background: 'none', color: 'var(--warn-text)', fontWeight: 700, fontSize: 14, padding: '4px 6px', textDecoration: 'underline' }}>
              {noPin === 1 ? '1 child has' : `${noPin} children have`} no PIN. Add one so only the family can sign in and out.
            </button>
          )}

          {noDob > 0 && (
            <button onClick={() => onOpen('children')} style={{ textAlign: 'left', background: 'none', color: 'var(--primary)', fontWeight: 700, fontSize: 14, padding: '4px 6px', textDecoration: 'underline' }}>
              {noDob === 1 ? '1 child has' : `${noDob} children have`} no birth date. Add it to see ages and birthdays.
            </button>
          )}
        </div>
      </div>

      <Panel title="Today's timeline" action={today.length > 0 && <Btn onClick={clearToday} disabled={clearing} variant="ghost" size="sm">{clearing ? 'Clearing...' : 'Clear today'}</Btn>}>
        {today.length === 0 ? <EmptyState icon="sprout" message="Nothing recorded yet today." /> : (
          <div style={{ maxHeight: 380, overflowY: 'auto' }}>
            {[...today].sort((a, b) => Math.max(Number(b.check_in), Number(b.check_out)) - Math.max(Number(a.check_in), Number(a.check_out))).map(r => {
              const c = children.find(k => k.id === r.child_id) || { id: r.child_id, name: r.name, initials: r.initials, color: r.color };
              const what = !r.check_in && !r.check_out ? 'Marked absent' : r.check_out ? `Signed out at ${fmt(r.check_out)}` : `Signed in at ${fmt(r.check_in)}`;
              return <Row key={r.id} child={c} detail={`${what}${r.who ? `, ${r.who}` : ''}`}
                right={<button onClick={() => deleteRecord(r.id)} aria-label={`Delete record for ${c.name}`} style={{ background: 'none', color: 'var(--danger)', fontWeight: 700, fontSize: 13, padding: 10 }}>Delete</button>} />;
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
