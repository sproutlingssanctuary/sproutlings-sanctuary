import React, { useState, useEffect, useCallback } from 'react';
import { Avatar, Btn, Modal, Field, SectionTitle, EmptyState } from './UI';
import * as api from '../utils/api';
import { calcAgeDisplay } from '../utils/age';
import { savePdf } from '../utils/pdf';
import { APP_NAME } from '../config';

const KINDS = [
  { id: 'wet',  label: 'Wet',   color: '#1F6F9F' },
  { id: 'poop', label: 'Poop',  color: '#8A5A2B' },
  { id: 'both', label: 'Both',  color: '#7A4FA3' },
  { id: 'dry',  label: 'Dry',   color: '#2D7A5F' },
];
const kindOf = (id) => KINDS.find(k => k.id === id) || { label: id, color: '#666' };

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtTime = (ts) => new Date(Number(ts)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const fmtDay = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

function ago(ts) {
  const mins = Math.max(0, Math.floor((Date.now() - Number(ts)) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const m = mins % 60;
  return `${Math.floor(mins / 60)} h${m ? ` ${m} min` : ''} ago`;
}

export default function Diapers() {
  const [children, setChildren] = useState([]);
  const [here, setHere]         = useState(new Set());
  const [today, setToday]       = useState([]);
  const [records, setRecords]   = useState([]);
  const [showAll, setShowAll]   = useState(false);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');
  const [saving, setSaving]     = useState(false);
  const [last, setLast]         = useState(null);
  const [form, setForm]         = useState(null);
  const [formError, setFormError] = useState('');
  const [from, setFrom] = useState(dayStr(new Date()));
  const [to, setTo]     = useState(dayStr(new Date()));
  const [who, setWho]   = useState('');

  const load = useCallback(async () => {
    try {
      const day = dayStr(new Date());
      const [kids, att, now, recs] = await Promise.all([
        api.getChildrenFull(), api.getToday(),
        api.getDiapers({ date_from: day, date_to: day }),
        api.getDiapers({ date_from: from, date_to: to, ...(who ? { child_id: who } : {}) }),
      ]);
      setChildren(kids);
      setHere(new Set(att.filter(r => r.check_in && !r.check_out).map(r => r.child_id)));
      setToday(now); setRecords(recs); setError('');
    } catch (e) { setError('Could not load diaper records. ' + e.message); }
    finally { setLoading(false); }
  }, [from, to, who]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  const quickAdd = async (child, kind) => {
    setSaving(true); setError('');
    try {
      const { id } = await api.addDiaper({ childId: child.id, kind });
      setLast({ id, text: `${child.name}: ${kindOf(kind).label} saved at ${fmtTime(Date.now())}` });
      await load();
    } catch (e) { setError('Not saved. ' + e.message); }
    finally { setSaving(false); }
  };

  const remove = async (id, ask = true) => {
    if (ask && !window.confirm('Delete this diaper change?')) return;
    try {
      await api.deleteDiaper(id);
      setLast(l => (l && l.id === id ? null : l));
      await load();
    } catch (e) { setError('Could not delete. ' + e.message); }
  };

  const openForm = () => {
    const d = new Date();
    setFormError('');
    setForm({ childId: '', kind: 'wet', date: dayStr(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, note: '' });
  };
  const set = (key) => (e) => { const v = e.target.value; setForm(f => ({ ...f, [key]: v })); };

  const saveForm = async () => {
    if (!form.childId || !form.date || !form.time) { setFormError('Please choose the child, date and time.'); return; }
    setSaving(true); setFormError('');
    try {
      await api.addDiaper({
        childId: Number(form.childId), kind: form.kind, note: form.note,
        changed_at: new Date(`${form.date}T${form.time}:00`).getTime(),
      });
      setForm(null);
      await load();
    } catch (e) { setFormError(e.message); }
    finally { setSaving(false); }
  };

  const exportCsv = () => {
    const q = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@]/.test(s)) s = "'" + s; // stop spreadsheets running it as a formula
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [['Date', 'Time', 'Child', 'Diaper', 'Note'], ...records.map(r => [r.date, fmtTime(r.changed_at), r.name, kindOf(r.kind).label, r.note])];
    const url = URL.createObjectURL(new Blob([lines.map(l => l.map(q).join(',')).join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `diapers_${from}_to_${to}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportPdf = () => savePdf(`Diaper changes ${from} to ${to}`, {
    title: `${APP_NAME} - Diaper Changes`,
    subtitle: `${from === to ? fmtDay(from) : `${fmtDay(from)} to ${fmtDay(to)}`}${who ? `, ${children.find(c => String(c.id) === who)?.name || ''}` : ''}`,
    columns: [{ label: 'Date', width: 14 }, { label: 'Time', width: 9 }, { label: 'Child', width: 22 }, { label: 'Diaper', width: 9 }, { label: 'Note', width: 30 }],
    rows: records.map(r => [fmtDay(r.date), fmtTime(r.changed_at), r.name, kindOf(r.kind).label, r.note]),
  });

  if (loading) return <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)', fontWeight: 600 }}>Loading</div>;

  const shown = showAll ? children : children.filter(c => here.has(c.id));
  const label = { display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)', marginBottom: 6 };

  return (
    <div>
      <SectionTitle action={<Btn onClick={openForm} variant="primary">+ Add earlier change</Btn>}>Diaper Changes</SectionTitle>

      {error && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 14 }}>{error}</div>}
      {last && (
        <div role="status" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
          background: 'var(--primary-glow)', borderRadius: 'var(--radius-sm)', padding: '10px 16px', marginBottom: 16, fontWeight: 700, color: 'var(--text)',
        }}>
          <span>{last.text}</span>
          <Btn onClick={() => remove(last.id, false)} variant="ghost" size="sm">Undo</Btn>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, fontWeight: 600 }}>
          {showAll ? 'All children' : 'Children signed in now'}. Tap a button to save a change at this moment.
        </p>
        <Btn onClick={() => setShowAll(v => !v)} variant="ghost" size="sm">{showAll ? 'Show signed-in only' : 'Show all children'}</Btn>
      </div>

      {shown.length === 0 && <EmptyState icon="-" message={showAll ? 'No children enrolled yet.' : 'No children are signed in right now.'} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 16, marginBottom: 36 }}>
        {shown.map(c => {
          const mine = today.filter(r => r.child_id === c.id); // newest first
          return (
            <div key={c.id} className="card-premium" style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <Avatar child={c} size={46} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: 16, color: 'var(--text)' }}>{c.name}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 500 }}>{calcAgeDisplay(c.dob, c.age)}</div>
                </div>
                <div style={{ textAlign: 'right', fontSize: 13, color: 'var(--text-secondary)', fontWeight: 700 }}>{mine.length} today</div>
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', marginBottom: 12 }}>
                {mine[0] ? `Last: ${kindOf(mine[0].kind).label}, ${fmtTime(mine[0].changed_at)} (${ago(mine[0].changed_at)})` : 'No change yet today'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                {KINDS.map(k => (
                  <button key={k.id} onClick={() => quickAdd(c, k.id)} disabled={saving} aria-label={`${k.label} diaper for ${c.name}`}
                    style={{
                      minHeight: 48, borderRadius: 'var(--radius-sm)', border: 'none', background: k.color, color: '#fff',
                      fontFamily: 'var(--font)', fontWeight: 800, fontSize: 14, cursor: 'pointer', opacity: saving ? 0.6 : 1,
                    }}>{k.label}</button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <SectionTitle action={
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Btn onClick={exportPdf} variant="success" disabled={!records.length}>Export PDF</Btn>
          <Btn onClick={exportCsv} variant="success" disabled={!records.length}>Export CSV</Btn>
        </div>
      }>Diaper History</SectionTitle>
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: 2, minWidth: 180 }}>
          <label style={label} htmlFor="dp-child">Child</label>
          <select id="dp-child" value={who} onChange={e => setWho(e.target.value)}>
            <option value="">All Children</option>
            {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 150 }}>
          <label style={label} htmlFor="dp-from">From</label>
          <input id="dp-from" type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} />
        </div>
        <div style={{ flex: 1, minWidth: 150 }}>
          <label style={label} htmlFor="dp-to">To</label>
          <input id="dp-to" type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} />
        </div>
      </div>

      {records.length === 0 ? <EmptyState icon="-" message="No diaper changes for these dates." /> : (
        <>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, fontWeight: 700, marginBottom: 12 }}>
            {records.length} total: {KINDS.map(k => `${records.filter(r => r.kind === k.id).length} ${k.label.toLowerCase()}`).join(', ')}
          </p>
          <div className="glass" style={{ borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--border)' }}>
            {records.map(r => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '12px 20px', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
                <span style={{ flex: '1 1 130px', color: 'var(--text-secondary)', fontWeight: 600 }}>{fmtDay(r.date)}</span>
                <span style={{ flex: '0 0 76px', fontWeight: 800, color: 'var(--text)' }}>{fmtTime(r.changed_at)}</span>
                <span style={{ flex: '2 1 140px', fontWeight: 800, color: 'var(--text)' }}>{r.name}</span>
                <span style={{ background: kindOf(r.kind).color, color: '#fff', padding: '3px 12px', borderRadius: 100, fontWeight: 800, fontSize: 12 }}>{kindOf(r.kind).label}</span>
                <span style={{ flex: '2 1 120px', color: 'var(--text-secondary)' }}>{r.note}</span>
                <button onClick={() => remove(r.id)} aria-label={`Delete change for ${r.name} at ${fmtTime(r.changed_at)}`}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', fontWeight: 800, fontSize: 13, padding: 8 }}>Delete</button>
              </div>
            ))}
          </div>
        </>
      )}

      {form && (
        <Modal title="Add Earlier Change" onClose={() => setForm(null)} width={420}>
          <Field label="Child" required>
            <select value={form.childId} onChange={set('childId')}>
              <option value="">Choose a child</option>
              {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Diaper" required>
            <select value={form.kind} onChange={set('kind')}>
              {KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </Field>
          <Field label="Date" required><input type="date" value={form.date} max={dayStr(new Date())} onChange={set('date')} /></Field>
          <Field label="Time" required><input type="time" value={form.time} onChange={set('time')} /></Field>
          <Field label="Note"><input value={form.note} onChange={set('note')} placeholder="e.g. rash, cream used" /></Field>
          {formError && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 13, marginBottom: 10 }}>{formError}</div>}
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <Btn onClick={() => setForm(null)} variant="ghost" full>Cancel</Btn>
            <Btn onClick={saveForm} variant="primary" full disabled={saving}>{saving ? 'Saving...' : 'Save'}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
