import React, { useState, useEffect, useCallback } from 'react';
import { Btn, Modal, Field, SectionTitle } from './UI';
import * as api from '../utils/api';
import { APP_NAME } from '../config';
import { CHECKS, HEADS, ALL_CLEAR, dayStr, dayName, monthTitle, moveMonth, monthRows, closedReason } from '../utils/outdoor';
import { outdoorXlsx } from '../utils/xlsx';
import { savePdf } from '../utils/pdf';

const longDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
const Mark = ({ ok }) => <span className={ok ? 'mark-ok' : 'mark-bad'} role="img" aria-label={ok ? 'OK' : 'Problem'}>{ok ? '✓' : '✗'}</span>;

function Choice({ on, color, onClick, children, label }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} onClick={onClick} style={{
      minWidth: 54, minHeight: 46, padding: '6px 14px', borderRadius: 14, fontFamily: 'var(--font)', fontWeight: 800, fontSize: 15, cursor: 'pointer',
      border: `2px solid ${on ? color : 'var(--border)'}`, background: on ? color : 'var(--bg-elevated)', color: on ? '#fff' : 'var(--text)',
    }}>{children}</button>
  );
}

export default function OutdoorInspection() {
  const today = dayStr(new Date());
  const [records, setRecords] = useState([]);
  const [month, setMonth]     = useState(today.slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [notice, setNotice]   = useState('');
  const [form, setForm]       = useState(null); // one day
  const [bulk, setBulk]       = useState(null); // several days
  const [formError, setFormError] = useState('');
  const [saving, setSaving]   = useState(false);

  const load = useCallback(async () => {
    try { setRecords(await api.getOutdoor()); setError(''); }
    catch (e) { setError('Could not load inspections. ' + e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = monthRows(month, records);
  const lastInitials = records.find(r => r.initials)?.initials || ''; // newest first
  const todayRec = records.find(r => r.date === today), todayClosed = todayRec ? todayRec.status === 'closed' : !!closedReason(today);

  const openDay = (date) => {
    const r = records.find(x => x.date === date), reason = closedReason(date);
    setFormError('');
    setForm(r
      ? { ...r, saved: true, notes: r.notes || '', initials: r.initials || lastInitials }
      : { date, status: reason || date > today ? 'closed' : 'checked', notes: reason, initials: lastInitials });
  };
  const setCheck = (id, ok) => setForm(f => {
    const n = { ...f, [id]: ok }, all = CHECKS.every(c => n[c.id] === 1);
    return { ...n, notes: all && !n.notes.trim() ? ALL_CLEAR : !all && n.notes === ALL_CLEAR ? '' : n.notes };
  });
  const allClear = () => setForm(f => ({ ...f, ...Object.fromEntries(CHECKS.map(c => [c.id, 1])), notes: ALL_CLEAR }));

  const save = async () => {
    if (form.status === 'checked') {
      if (CHECKS.some(c => form[c.id] !== 0 && form[c.id] !== 1)) { setFormError('Please answer all 5 checks.'); return; }
      if (CHECKS.some(c => form[c.id] === 0) && !form.notes.trim()) { setFormError('Please write what the problem was and what you did.'); return; }
      if (!form.initials.trim()) { setFormError('Please add your initials.'); return; }
    }
    setSaving(true); setFormError('');
    try { await api.saveOutdoor(form.date, form); setForm(null); setNotice('Saved.'); await load(); }
    catch (e) { setFormError(e.message); }
    finally { setSaving(false); }
  };
  const clearDay = async () => {
    if (!window.confirm(`Clear the record for ${form.date}?`)) return;
    try { await api.deleteOutdoor(form.date); setForm(null); await load(); } catch (e) { setFormError(e.message); }
  };

  const openBulk = () => { setFormError(''); setBulk({ kind: 'checked', dates: [], reason: 'Closed (Holidays)', initials: lastInitials }); };
  const free = rows.filter(r => !r.rec && !r.closed); // weekdays with nothing saved
  const choices = bulk ? free.filter(r => bulk.kind === 'closed' || r.date <= today).map(r => r.date) : [];
  const saveBulk = async () => {
    if (!bulk.dates.length) { setFormError('Please tap the days.'); return; }
    if (bulk.kind === 'checked' && !bulk.initials.trim()) { setFormError('Please add your initials.'); return; }
    if (bulk.kind === 'closed' && !bulk.reason.trim()) { setFormError('Please write why you were closed.'); return; }
    if (bulk.kind === 'checked' && !window.confirm(`Confirm that you inspected the outdoor play area on ${bulk.dates.length === 1 ? 'this day' : `each of these ${bulk.dates.length} days`} and found no problem.`)) return;
    setSaving(true); setFormError('');
    try {
      const { added } = await api.saveOutdoorDays({ dates: bulk.dates, status: bulk.kind, notes: bulk.kind === 'closed' ? bulk.reason : ALL_CLEAR, initials: bulk.initials });
      setBulk(null); setNotice(`${added} ${added === 1 ? 'day' : 'days'} saved.`); await load();
    } catch (e) { setFormError(e.message); }
    finally { setSaving(false); }
  };

  const title = `${APP_NAME} - Outdoor Play Area Daily Inspection - ${monthTitle(month)}`;
  const exportExcel = () => {
    const url = URL.createObjectURL(outdoorXlsx(title, monthTitle(month), rows)), a = document.createElement('a');
    a.href = url; a.download = `Outdoor inspection - ${monthTitle(month)}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportPdf = () => savePdf(`Outdoor inspection - ${monthTitle(month)}`, {
    title, titleColor: '#0000FF', serif: true, lines: false, size: 9.5, pad: 1.9,
    columns: [{ label: 'DATE', width: 9 }, { label: 'DAY', width: 9 }, ...CHECKS.map(c => ({ label: c.label, width: 10, align: 'center' })), { label: 'Notes / Status', width: 22 }, { label: 'Inspector Initials', width: 8 }],
    rows: rows.map(r => [r.date, r.day, ...(r.closed ? [{ text: r.closed, span: 7 }] : r.done
      ? [...CHECKS.map(c => ({ mark: !!r.rec[c.id] })), { text: r.rec.notes, bold: true }, { text: r.rec.initials, bold: true, color: '#1E8E3E' }]
      : [{ text: '', span: 7 }])]),
  });

  if (loading) return <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)', fontWeight: 600 }}>Loading</div>;

  const missing = free.filter(r => r.date < today).length, count = rows.filter(r => r.done).length;
  const link = { background: 'none', cursor: 'pointer', color: 'var(--primary)', fontWeight: 700, fontSize: 14, padding: '10px 4px', textDecoration: 'underline' };

  return (
    <div>
      <div className="no-print">
        <SectionTitle>Outdoor Inspection</SectionTitle>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 14 }}>{error}</div>}
        {notice && <div role="status" style={{ color: 'var(--primary)', fontWeight: 700, marginBottom: 14 }}>{notice}</div>}

        <section style={{ background: 'var(--bg-elevated)', borderRadius: 24, padding: 24, boxShadow: 'var(--shadow)', marginBottom: 28, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px' }}>
            <h3 style={{ fontSize: 22, fontWeight: 600, color: todayRec || todayClosed ? 'var(--primary)' : 'var(--warn-text)' }}>
              {todayClosed ? 'Closed today' : todayRec ? "Today's inspection is done" : "Today's inspection is not done yet"}
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 15, fontWeight: 500, marginTop: 4 }}>{longDate(today)}</p>
          </div>
          <Btn onClick={() => openDay(today)} variant={todayRec || todayClosed ? 'ghost' : 'primary'}>{todayRec || todayClosed ? 'Open today' : 'Inspect now'}</Btn>
        </section>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <Btn onClick={() => setMonth(m => moveMonth(m, -1))} variant="ghost" size="sm">Previous month</Btn>
          <h3 style={{ fontSize: 21, fontWeight: 600, color: 'var(--text)', flex: '1 1 170px', textAlign: 'center' }}>{monthTitle(month)}</h3>
          <Btn onClick={() => setMonth(m => moveMonth(m, 1))} variant="ghost" size="sm">Next month</Btn>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <p style={{ flex: '1 1 220px', color: 'var(--text-secondary)', fontSize: 15, fontWeight: 600 }}>
            {count} {count === 1 ? 'day' : 'days'} inspected{missing > 0 && <span style={{ color: 'var(--warn-text)' }}>, {missing} not filled in</span>}
          </p>
          <Btn onClick={openBulk} variant="ghost" size="sm" disabled={!free.length}>Fill in several days</Btn>
          <Btn onClick={() => window.print()} variant="ghost" size="sm">Print</Btn>
          <Btn onClick={exportPdf} variant="success" size="sm">Export PDF</Btn>
          <Btn onClick={exportExcel} variant="success" size="sm">Export Excel</Btn>
        </div>

        <div style={{ overflowX: 'auto', background: 'var(--bg-elevated)', borderRadius: 18, border: '1px solid var(--border)' }}>
          <table className="outdoor-table">
            <thead><tr><th>Date</th><th>Day</th>{CHECKS.map(c => <th key={c.id} className="mid">{c.label}</th>)}<th>Notes / Status</th><th>Initials</th><th aria-label="Edit" /></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.date} className={r.closed ? 'closed' : r.date === today ? 'today' : undefined}>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.date}</td><td>{r.day}</td>
                  {r.closed ? <td colSpan={7}>{r.closed}</td> : r.done
                    ? <>{CHECKS.map(c => <td key={c.id} className="mid"><Mark ok={!!r.rec[c.id]} /></td>)}
                      <td style={{ fontWeight: 700 }}>{r.rec.notes}{r.rec.entered_on > r.date && <span style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>Entered {r.rec.entered_on}</span>}</td>
                      <td style={{ fontWeight: 800, color: 'var(--primary)' }}>{r.rec.initials}</td></>
                    : <td colSpan={7} style={{ color: r.date < today ? 'var(--warn-text)' : 'var(--text-muted)' }}>{r.date <= today ? 'Not filled in' : ''}</td>}
                  <td><button onClick={() => openDay(r.date)} aria-label={`Edit ${r.date}`} style={{ ...link, padding: 6 }}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="print-only outdoor-print">
        <h2>{title}</h2>
        <table>
          <thead><tr>{HEADS.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.date}><td>{r.date}</td><td>{r.day}</td>
              {r.closed ? <td colSpan={7} className="why">{r.closed}</td> : r.done
                ? <>{CHECKS.map(c => <td key={c.id} className="mid"><Mark ok={!!r.rec[c.id]} /></td>)}<td className="note">{r.rec.notes}</td><td className="initials">{r.rec.initials}</td></>
                : <td colSpan={7} />}
            </tr>
          ))}</tbody>
        </table>
      </div>

      {form && (
        <Modal title={`${dayName(form.date)}, ${form.date}`} onClose={() => setForm(null)} width={560}>
          <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
            <Choice on={form.status === 'checked'} color="#2D7A5F" onClick={() => setForm(f => ({ ...f, status: 'checked', notes: f.status === 'closed' ? '' : f.notes }))}>Inspected</Choice>
            <Choice on={form.status === 'closed'} color="#587466" onClick={() => setForm(f => ({ ...f, status: 'closed', notes: f.status === 'checked' ? closedReason(f.date) || 'Closed' : f.notes }))}>Closed</Choice>
          </div>
          {form.status === 'checked' && (
            <>
              <div style={{ marginBottom: 12 }}><Btn onClick={allClear} variant="ghost" full>Everything is OK</Btn></div>
              {CHECKS.map(c => (
                <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                  <span style={{ flex: 1, fontWeight: 700, color: 'var(--text)' }}>{c.label}</span>
                  <Choice on={form[c.id] === 1} color="#2D7A5F" label={`${c.label}: OK`} onClick={() => setCheck(c.id, 1)}>✓ OK</Choice>
                  <Choice on={form[c.id] === 0} color="#C84C3C" label={`${c.label}: problem`} onClick={() => setCheck(c.id, 0)}>✗ Problem</Choice>
                </div>
              ))}
              <div style={{ height: 14 }} />
            </>
          )}
          <Field label={form.status === 'closed' ? 'Why you were closed' : 'Notes / Status'}><textarea rows={2} value={form.notes} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, notes: v })); }} /></Field>
          {form.status === 'checked' && <Field label="Initials" required><input value={form.initials} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, initials: v })); }} /></Field>}
          {formError && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 14, marginBottom: 10 }}>{formError}</div>}
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <Btn onClick={() => setForm(null)} variant="ghost" full>Cancel</Btn>
            <Btn onClick={save} variant="primary" full disabled={saving}>{saving ? 'Saving...' : 'Save'}</Btn>
          </div>
          {form.saved && <button onClick={clearDay} style={{ ...link, color: 'var(--danger)' }}>Clear this day</button>}
        </Modal>
      )}

      {bulk && (
        <Modal title={`Fill in ${monthTitle(month)}`} onClose={() => setBulk(null)} width={600}>
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <Choice on={bulk.kind === 'checked'} color="#2D7A5F" onClick={() => setBulk(b => ({ ...b, kind: 'checked', dates: [] }))}>Inspected, no problem</Choice>
            <Choice on={bulk.kind === 'closed'} color="#587466" onClick={() => setBulk(b => ({ ...b, kind: 'closed', dates: [] }))}>Closed</Choice>
          </div>
          <p style={{ color: 'var(--text)', fontWeight: 700, marginBottom: 10 }}>{bulk.kind === 'checked' ? 'Tap only the days you really did the inspection' : 'Tap the days you were closed'}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8, marginBottom: 6 }}>
            {choices.map(d => (
              <Choice key={d} label={longDate(d)} color={bulk.kind === 'checked' ? '#2D7A5F' : '#587466'} on={bulk.dates.includes(d)}
                onClick={() => setBulk(b => ({ ...b, dates: b.dates.includes(d) ? b.dates.filter(x => x !== d) : [...b.dates, d] }))}>{dayName(d).slice(0, 3)} {Number(d.slice(8))}</Choice>
            ))}
          </div>
          {!choices.length && <p style={{ color: 'var(--text-muted)', fontWeight: 500 }}>There are no empty days to fill in this month.</p>}
          {choices.length > 1 && <button onClick={() => setBulk(b => ({ ...b, dates: b.dates.length === choices.length ? [] : choices }))} style={link}>{bulk.dates.length === choices.length ? 'Clear all' : 'Choose all'}</button>}
          <div style={{ height: 10 }} />
          {bulk.kind === 'closed'
            ? <Field label="Why you were closed" required><input value={bulk.reason} onChange={e => { const v = e.target.value; setBulk(b => ({ ...b, reason: v })); }} /></Field>
            : <Field label="Initials" required><input value={bulk.initials} onChange={e => { const v = e.target.value; setBulk(b => ({ ...b, initials: v })); }} /></Field>}
          {formError && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 14, marginBottom: 10 }}>{formError}</div>}
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <Btn onClick={() => setBulk(null)} variant="ghost" full>Cancel</Btn>
            <Btn onClick={saveBulk} variant="primary" full disabled={saving}>{saving ? 'Saving...' : `Save ${bulk.dates.length || ''} ${bulk.dates.length === 1 ? 'day' : 'days'}`}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
