import React, { useState, useEffect, useCallback } from 'react';
import { Avatar, Btn, Modal, Field, SectionTitle, EmptyState } from './UI';
import * as api from '../utils/api';
import { APP_NAME } from '../config';
import { savePdf } from '../utils/pdf';
import { COLUMNS, dayStr, timeStr, showTime, minutesBetween, splitNames, parseDrills, drillCells, drillsCsv } from '../utils/drills';

// Comments that can be tapped instead of typed
const QUICK_COMMENTS = [
  'Some children needed help lining up.',
  'One child needed reminder to stay in line.',
  'Children reminded to walk, not run.',
  'Reminder given to stay together.',
];

// The running drill is kept on this device, so a refresh does not lose it
const KEY = 'fire_drill_running';
const readRunning = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const saveRunning = (r) => { try { r ? localStorage.setItem(KEY, JSON.stringify(r)) : localStorage.removeItem(KEY); } catch { /* still works without it */ } };

const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const longDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

function Tick({ on, onClick, children, big }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} style={{
      display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font)',
      minHeight: big ? 72 : 44, padding: big ? '12px 16px' : '6px 14px', borderRadius: big ? 18 : 22, fontWeight: 700, fontSize: big ? 17 : 14,
      border: `2px solid ${on ? '#2D7A5F' : 'var(--border)'}`, background: on ? '#2D7A5F' : 'var(--bg-elevated)', color: on ? '#fff' : 'var(--text)',
    }}>{children}</button>
  );
}

export default function FireDrills() {
  const [drills, setDrills]     = useState([]);
  const [children, setChildren] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');
  const [notice, setNotice]     = useState('');
  const [year, setYear]         = useState('');
  const [run, setRun]           = useState(readRunning);
  const [now, setNow]           = useState(Date.now());
  const [form, setForm]         = useState(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving]     = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, kids] = await Promise.all([api.getDrills(), api.getChildrenFull()]);
      setDrills(list); setChildren(kids); setError('');
    } catch (e) { setError('Could not load fire drills. ' + e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!run) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [run]);

  const update = (r) => { setRun(r); saveRunning(r); };

  const start = async () => {
    const startedAt = Date.now(); // the clock starts at the tap, before anything loads
    setNotice('');
    update({ startedAt, kids: [], out: [] });
    try {
      const today = await api.getToday();
      const kids = [];
      today.filter(r => r.check_in && !r.check_out).forEach(r => { if (!kids.some(k => k.id === r.child_id)) kids.push({ id: r.child_id, name: r.name, initials: r.initials, color: r.color }); });
      update({ startedAt, kids, out: [] });
    } catch { setError('The timer is running, but the names could not load. You can add them after you stop.'); }
  };
  const toggleOut = (id) => update({ ...run, out: run.out.includes(id) ? run.out.filter(x => x !== id) : [...run.out, id] });

  const blank = () => ({
    // Same person and initials as the last drill, to save typing
    staff: drills[0]?.staff || '', initials: drills[0]?.initials || '', issues: 'None', modifications: 'None', other: '', names: [],
  });
  const stop = () => {
    const end = Date.now(), missing = run.kids.filter(k => !run.out.includes(k.id));
    if (missing.length && !window.confirm(`Not ticked as out: ${missing.map(k => k.name).join(', ')}.\n\nStop the timer anyway?`)) return;
    setFormError('');
    setForm({
      ...blank(), timed: true, date: dayStr(new Date(run.startedAt)), start_time: timeStr(new Date(run.startedAt)), end_time: timeStr(new Date(end)),
      duration_min: String(Math.max(0.1, Math.round((end - run.startedAt) / 6000) / 10)), names: run.kids.map(k => k.name),
      issues: missing.length ? `Not ticked as out: ${missing.map(k => k.name).join(', ')}` : 'None',
    });
  };
  const cancelRun = () => { if (window.confirm('Cancel this drill? The time will not be saved.')) update(null); };

  const openNew = () => { setFormError(''); setForm({ ...blank(), date: dayStr(new Date()), start_time: '', end_time: '', duration_min: '' }); };
  const openEdit = (d) => {
    const known = children.map(c => c.name), names = splitNames(d.children);
    setFormError('');
    setForm({ ...d, duration_min: String(d.duration_min ?? ''), names: names.filter(n => known.includes(n)), other: names.filter(n => !known.includes(n)).join(', ') });
  };
  const set = (key) => (e) => { const v = e.target.value; setForm(f => ({ ...f, [key]: v })); };
  const setTime = (key) => (e) => {
    const v = e.target.value;
    setForm(f => { const n = { ...f, [key]: v }, m = minutesBetween(n.start_time, n.end_time); return { ...n, duration_min: m === null ? n.duration_min : String(m) }; });
  };
  const toggleComment = (c) => setForm(f => {
    const now = (f.issues || '').trim();
    if (now.includes(c)) return { ...f, issues: now.replace(c, '').replace(/ {2,}/g, ' ').trim() || 'None' };
    return { ...f, issues: !now || /^none\.?$/i.test(now) ? c : `${now} ${c}` };
  });
  const toggleName = (name) => setForm(f => ({ ...f, names: f.names.includes(name) ? f.names.filter(n => n !== name) : [...f.names, name] }));

  const save = async () => {
    const names = [...form.names, ...splitNames(form.other)].filter((n, i, a) => a.indexOf(n) === i);
    if (!form.date || !form.start_time || !form.end_time) { setFormError('Please enter the date, start time and end time.'); return; }
    if (!names.length) { setFormError('Please choose the children who were present.'); return; }
    setSaving(true); setFormError('');
    try {
      const data = { ...form, children: names.join(', '), duration_min: form.duration_min === '' ? null : Number(form.duration_min) };
      if (form.id) await api.updateDrill(form.id, data); else await api.addDrill(data);
      if (form.timed) update(null);
      setForm(null); setNotice('Fire drill saved.');
      await load();
    } catch (e) { setFormError(e.message); }
    finally { setSaving(false); }
  };
  const remove = async (d) => {
    if (!window.confirm(`Delete the fire drill on ${d.date}? This cannot be undone.`)) return;
    try { await api.deleteDrill(d.id); await load(); } catch (e) { setError('Could not delete. ' + e.message); }
  };

  const importFile = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    setError(''); setNotice('');
    try {
      const list = parseDrills(await file.text());
      if (!window.confirm(`Add ${list.length} fire drills from this file?`)) return;
      const r = await api.importDrills(list);
      setNotice(`${r.added} fire drills added.${r.skipped ? ` ${r.skipped} were already here, so they were skipped.` : ''}`);
      setYear(''); await load();
    } catch (err) { setError(err.message); }
  };

  const shown = drills.filter(d => !year || d.date.startsWith(year));
  const years = [...new Set(drills.map(d => d.date.slice(0, 4)))];

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + drillsCsv(shown)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `fire_drills${year ? `_${year}` : ''}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportPdf = () => savePdf(`Fire drills${year ? ` ${year}` : ''}`, {
    title: `${APP_NAME} - Fire Drill Record${year ? ` ${year}` : ''}`,
    columns: COLUMNS.map((label, i) => ({ label, width: [10, 8, 8, 8, 24, 13, 17, 14, 7][i] })),
    rows: [...shown].reverse().map(drillCells),
  });

  if (loading) return <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)', fontWeight: 600 }}>Loading</div>;

  const month = dayStr(new Date()).slice(0, 7), monthName = new Date().toLocaleDateString('en-CA', { month: 'long' });
  const done = drills.find(d => d.date.startsWith(month));

  return (
    <div>
      <div className="no-print">
        <SectionTitle action={!run && <Btn onClick={openNew} variant="ghost">+ Add past drill</Btn>}>Fire Drills</SectionTitle>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 14 }}>{error}</div>}
        {notice && <div role="status" style={{ color: 'var(--primary)', fontWeight: 700, marginBottom: 14 }}>{notice}</div>}

        <section style={{ background: 'var(--bg-elevated)', borderRadius: 24, padding: 24, boxShadow: 'var(--shadow)', marginBottom: 32 }}>
          {!run ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 260px' }}>
                <h3 style={{ fontSize: 22, fontWeight: 600, color: done ? 'var(--primary)' : 'var(--warn-text)' }}>
                  {done ? `${monthName}'s drill is done` : `${monthName}'s drill is not done yet`}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: 15, fontWeight: 500, marginTop: 4 }}>
                  {done ? `Done on ${longDate(done.date)}, ${done.duration_min} min.` : 'Tap Start when the alarm sounds. The children who are signed in are listed for you.'}
                </p>
              </div>
              <button onClick={start} style={{ background: '#C84C3C', color: '#fff', borderRadius: 20, padding: '20px 34px', fontFamily: 'var(--font-head)', fontSize: 22, fontWeight: 600, cursor: 'pointer' }}>Start fire drill</button>
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
                <div>
                  <div role="timer" style={{ fontFamily: 'var(--font-head)', fontSize: 64, fontWeight: 600, lineHeight: 1, color: 'var(--danger)', fontVariantNumeric: 'tabular-nums' }}>{clock(now - run.startedAt)}</div>
                  <p style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-secondary)', marginTop: 6 }}>
                    Started at {showTime(timeStr(new Date(run.startedAt)))}. {run.kids.length > 0 && `${run.out.length} of ${run.kids.length} out safely.`}
                  </p>
                </div>
                <button onClick={stop} style={{ background: '#C84C3C', color: '#fff', borderRadius: 20, padding: '20px 40px', fontFamily: 'var(--font-head)', fontSize: 24, fontWeight: 600, cursor: 'pointer' }}>Stop</button>
              </div>
              {run.kids.length === 0
                ? <p style={{ color: 'var(--text-secondary)', fontWeight: 500, marginBottom: 14 }}>No children are signed in. You can choose the names after you stop.</p>
                : <>
                  <p style={{ color: 'var(--text)', fontWeight: 700, marginBottom: 10 }}>Tap each child when they are out safely</p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12, marginBottom: 16 }}>
                    {run.kids.map(k => { const on = run.out.includes(k.id); return (
                      <Tick key={k.id} big on={on} onClick={() => toggleOut(k.id)}><Avatar child={k} size={44} /><span>{k.name}<br /><span style={{ fontSize: 14, fontWeight: 500 }}>{on ? 'Out safely' : 'Not out yet'}</span></span></Tick>
                    ); })}
                  </div>
                </>}
              <button onClick={cancelRun} style={{ background: 'none', color: 'var(--text-secondary)', fontWeight: 700, fontSize: 14, padding: '10px 0', textDecoration: 'underline', cursor: 'pointer' }}>Cancel this drill</button>
            </div>
          )}
        </section>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <h3 style={{ fontSize: 21, fontWeight: 600, color: 'var(--text)', flex: '1 1 160px' }}>Drill record</h3>
          {years.length > 1 && (
            <select aria-label="Year" value={year} onChange={e => setYear(e.target.value)} style={{ width: 130 }}>
              <option value="">All years</option>{years.map(y => <option key={y}>{y}</option>)}
            </select>
          )}
          <label style={{ position: 'relative', overflow: 'hidden', cursor: 'pointer', fontSize: 13, fontWeight: 700, padding: '9px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', color: 'var(--text)' }}>
            Import file<input type="file" accept=".csv,text/csv" onChange={importFile} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', fontSize: 0 }} />
          </label>
          <Btn onClick={() => window.print()} variant="ghost" size="sm" disabled={!shown.length}>Print</Btn>
          <Btn onClick={exportPdf} variant="success" size="sm" disabled={!shown.length}>Export PDF</Btn>
          <Btn onClick={exportCsv} variant="success" size="sm" disabled={!shown.length}>Export CSV</Btn>
        </div>

        {shown.length === 0 ? <EmptyState icon="alert" message="No fire drills recorded yet." /> : (
          <div style={{ display: 'grid', gap: 12 }}>
            {shown.map(d => (
              <div key={d.id} style={{ background: 'var(--bg-elevated)', borderRadius: 18, padding: '16px 20px', border: '1px solid var(--border)', display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <div style={{ flex: '1 1 170px' }}>
                  <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text)' }}>{longDate(d.date)}</div>
                  <div style={{ fontSize: 14, color: 'var(--text-secondary)', fontWeight: 500 }}>{showTime(d.start_time)} to {showTime(d.end_time)}</div>
                  <div style={{ fontSize: 14, color: 'var(--text)', fontWeight: 700 }}>{d.duration_min} min</div>
                </div>
                <div style={{ flex: '3 1 260px', fontSize: 14, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                  <div><strong style={{ color: 'var(--text)' }}>Children ({splitNames(d.children).length}):</strong> {d.children}</div>
                  <div><strong style={{ color: 'var(--text)' }}>Staff:</strong> {d.staff || 'Not entered'}{d.initials && `, initials ${d.initials}`}</div>
                  <div><strong style={{ color: 'var(--text)' }}>Issues or concerns:</strong> {d.issues || 'None'}</div>
                  <div><strong style={{ color: 'var(--text)' }}>Modifications needed:</strong> {d.modifications || 'None'}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Btn onClick={() => openEdit(d)} variant="ghost" size="sm">Edit</Btn>
                  <button onClick={() => remove(d)} aria-label={`Delete drill on ${d.date}`} style={{ background: 'none', color: 'var(--danger)', fontWeight: 700, fontSize: 13, padding: 8, cursor: 'pointer' }}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* The printed page looks like the paper log, oldest first */}
      <div className="print-only drill-print">
        <h2>{APP_NAME}: Fire Drill Record{year && ` ${year}`}</h2>
        <table>
          <thead><tr>{COLUMNS.map(c => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{[...shown].reverse().map(d => <tr key={d.id}>{drillCells(d).map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
        </table>
      </div>

      {form && (
        <Modal title={form.id ? 'Edit Fire Drill' : form.timed ? 'Save Fire Drill' : 'Add Past Drill'} onClose={() => setForm(null)} width={560}>
          <Field label="Date" required><input type="date" value={form.date} max={dayStr(new Date())} onChange={set('date')} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12 }}>
            <Field label="Start time" required><input type="time" value={form.start_time} onChange={setTime('start_time')} /></Field>
            <Field label="End time" required><input type="time" value={form.end_time} onChange={setTime('end_time')} /></Field>
            <Field label="Duration (min)"><input type="number" min="0" step="0.1" inputMode="decimal" value={form.duration_min} onChange={set('duration_min')} /></Field>
          </div>
          <Field label="Children present" required>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {[...new Set([...children.map(c => c.name), ...form.names])].map(n => <Tick key={n} on={form.names.includes(n)} onClick={() => toggleName(n)}>{n}</Tick>)}
            </div>
          </Field>
          <Field label="Other names (put a comma between names)"><input value={form.other} onChange={set('other')} placeholder="Children not in the list above" /></Field>
          <Field label="Staff present"><input value={form.staff} onChange={set('staff')} /></Field>
          <Field label="Any issues or concerns"><textarea rows={2} value={form.issues} onChange={set('issues')} />
            <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', margin: '8px 0' }}>Tap what happened during this drill</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {QUICK_COMMENTS.map(c => <Tick key={c} on={(form.issues || '').includes(c)} onClick={() => toggleComment(c)}>{c}</Tick>)}
            </div>
          </Field>
          <Field label="Modifications needed"><textarea rows={2} value={form.modifications} onChange={set('modifications')} /></Field>
          <Field label="Initials"><input value={form.initials} onChange={set('initials')} /></Field>
          {formError && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 13, marginBottom: 10 }}>{formError}</div>}
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <Btn onClick={() => setForm(null)} variant="ghost" full>{form.timed ? 'Back to timer' : 'Cancel'}</Btn>
            <Btn onClick={save} variant="primary" full disabled={saving}>{saving ? 'Saving...' : 'Save'}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
