import React, { useState, useEffect, useCallback } from 'react';
import { Avatar, Btn, SectionTitle, EmptyState, Modal, Field } from './UI';
import * as api from '../utils/api';
import Icon from './Icon';
import { savePdf } from '../utils/pdf';
import { APP_NAME } from '../config';

function fmt(ts) {
  if (!ts) return '—';
  const ms = Number(ts);
  if (isNaN(ms) || ms <= 0) return '—';
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
}

function toInputTime(ts) {
  if (!ts) return '';
  const ms = Number(ts);
  if (isNaN(ms) || ms <= 0) return '';
  const d = new Date(ms);
  return d.toTimeString().slice(0, 5);
}

function fromInputTime(timeStr, baseDate) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  const d = new Date(baseDate + 'T00:00:00');
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

function duration(checkIn, checkOut) {
  if (!checkIn || !checkOut) return null;
  const ms1 = Number(checkIn);
  const ms2 = Number(checkOut);
  if (isNaN(ms1) || isNaN(ms2) || ms2 <= ms1) return null;
  const mins = Math.round((ms2 - ms1) / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function getYesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function getDaysAgoStr(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

/* ───────────────────────────────────────────────
   Shared DailyAlert — used by Dashboard + History
   ─────────────────────────────────────────────── */
export function DailyAlert({ allKids, todayRecords, onRefresh }) {
  const hour = new Date().getHours();
  const minute = new Date().getMinutes();
  const isLate = (hour > 9) || (hour === 9 && minute >= 30);

  const absentToday = todayRecords.filter(r => r.absent === 1 || r.absent === true);
  const hasRecord = new Set(todayRecords.map(r => r.child_id));
  const unmarked = allKids.filter(c => !hasRecord.has(c.id) && !absentToday.some(a => a.child_id === c.id));

  if (!isLate || unmarked.length === 0) return null;

  const markAllAbsent = async () => {
    if (!window.confirm(`Mark ${unmarked.length} child${unmarked.length > 1 ? 'ren' : ''} as absent?`)) return;
    try {
      await Promise.all(unmarked.map(c => api.markAbsent(c.id)));
      onRefresh();
    } catch (e) { alert(e.message); }
  };

  return (
    <div style={{
      background: 'rgba(200,76,60,0.08)', border: '1.5px solid var(--danger)',
      borderRadius: 'var(--radius-sm)', padding: '16px 20px', marginBottom: 24,
      display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap'
    }}>
      <span style={{ color: 'var(--danger)' }}><Icon name="alert" size={24} /></span>
      <div style={{ flex: 1, minWidth: 200 }}>
        <strong style={{ color: 'var(--danger)', fontSize: 15 }}>
          {unmarked.length} child{unmarked.length > 1 ? 'ren' : ''} not accounted for today
        </strong>
        <div style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4, fontWeight: 500 }}>
          {unmarked.map(c => c.name).join(', ')}
        </div>
      </div>
      <button onClick={markAllAbsent}
        style={{
          padding: '8px 16px', borderRadius: 'var(--radius-sm)', border: '1.5px solid var(--danger)',
          background: 'transparent', color: 'var(--danger)', fontWeight: 800, fontSize: 13,
          cursor: 'pointer', whiteSpace: 'nowrap'
        }}>
        Mark All Absent
      </button>
    </div>
  );
}

/* ───────────────────────────────────────────────
   AttendanceHistory
   ─────────────────────────────────────────────── */
export default function AttendanceHistory() {
  const [children, setChildren] = useState([]);
  const [records, setRecords]   = useState([]);
  const [loading, setLoading]   = useState(true);
  const [filterChild, setFilterChild] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo]     = useState('');

  const [editRecord, setEditRecord] = useState(null);
  const [editIn, setEditIn] = useState('');
  const [editOut, setEditOut] = useState('');
  const [editWho, setEditWho] = useState('');

  const [adding, setAdding] = useState(null); // form values while adding a missed day
  const [addError, setAddError] = useState('');
  const [addSaving, setAddSaving] = useState(false);

  const todayStr = getTodayStr();
  const isTodayView = (!dateFrom && !dateTo) || (dateFrom === todayStr && dateTo === todayStr);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 500 };
      if (filterChild) params.child_id = filterChild;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      const [kids, recs] = await Promise.all([api.getChildrenFull(), api.getHistory(params)]);
      setChildren(kids);
      setRecords(recs);
      api.autoSignOut().then(r => { if (r && r.signed_out > 0) load(); }).catch(() => {});
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [filterChild, dateFrom, dateTo]);

  useEffect(() => { load(); }, [load]);

  const setRange = (type) => {
    const today = getTodayStr();
    switch (type) {
      case 'today':
        setDateFrom(today); setDateTo(today); break;
      case 'yesterday':
        const y = getYesterdayStr();
        setDateFrom(y); setDateTo(y); break;
      case 'week':
        setDateFrom(getDaysAgoStr(6)); setDateTo(today); break;
      case 'month':
        setDateFrom(getDaysAgoStr(29)); setDateTo(today); break;
      case 'all':
        setDateFrom(''); setDateTo(''); break;
    }
  };

  const doExport = () => {
    const params = {};
    if (filterChild) params.child_id = filterChild;
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    api.exportCSV(params);
  };

  const exportPdf = () => {
    const dates = !dateFrom && !dateTo ? 'All dates' : dateFrom === dateTo ? dateFrom : `${dateFrom || 'Start'} to ${dateTo || todayStr}`;
    const child = children.find(c => String(c.id) === String(filterChild))?.name;
    savePdf(`Attendance ${child ? `${child} ` : ''}${dates}`, {
      title: `${APP_NAME} - Attendance`, subtitle: `${dates}${child ? `, ${child}` : ''}`,
      columns: [{ label: 'Date', width: 10 }, { label: 'Child', width: 20 }, { label: 'Check In', width: 9 }, { label: 'Check Out', width: 9 }, { label: 'Duration', width: 9 }, { label: 'Signed By', width: 24 }],
      rows: records.map(r => (r.check_in
        ? [r.date, r.name, fmt(r.check_in), r.check_out ? fmt(r.check_out) : 'Not signed out', r.check_out ? duration(r.check_in, r.check_out) : '', r.who]
        : [r.date, r.name, { text: 'Absent', span: 4 }])),
    });
  };

  const openEdit = (r) => {
    setEditRecord(r);
    setEditIn(toInputTime(r.check_in));
    setEditOut(toInputTime(r.check_out));
    setEditWho(r.who || '');
  };

  const saveEdit = async () => {
    if (!editRecord) return;
    const baseDate = editRecord.date;
    const checkIn = editIn ? fromInputTime(editIn, baseDate) : null;
    const checkOut = editOut ? fromInputTime(editOut, baseDate) : null;
    try {
      await api.updateAttendance(editRecord.id, { check_in: checkIn, check_out: checkOut, who: editWho });
      setEditRecord(null);
      await load();
    } catch (e) { alert('Error saving: ' + e.message); }
  };

  const openAdd = () => {
    const oneDay = dateFrom && dateFrom === dateTo && dateFrom < getTodayStr();
    setAddError('');
    setAdding({ childId: filterChild, date: oneDay ? dateFrom : getYesterdayStr(), in: '', out: '', who: '' });
  };
  const setAdd = (key) => (e) => { const v = e.target.value; setAdding(a => ({ ...a, [key]: v })); };

  const saveAdd = async () => {
    if (!adding.childId || !adding.date || !adding.in) {
      setAddError('Please choose the child, the date and the check-in time.'); return;
    }
    setAddSaving(true); setAddError('');
    try {
      await api.addPastAttendance({
        childId: Number(adding.childId), date: adding.date, who: adding.who,
        check_in: fromInputTime(adding.in, adding.date),
        check_out: adding.out ? fromInputTime(adding.out, adding.date) : null,
      });
      const day = adding.date;
      setAdding(null);
      if (dateFrom === day && dateTo === day) await load();
      else { setDateFrom(day); setDateTo(day); }
    } catch (e) { setAddError(e.message); }
    finally { setAddSaving(false); }
  };

  const deleteRecord = async (id) => {
    if (!window.confirm('Delete this record?')) return;
    try { await api.deleteAttendance(id); await load(); }
    catch (e) { alert('Could not delete: ' + e.message); }
  };

  const markAbsent = async (childId) => {
    if (!window.confirm('Mark this child as absent for today?')) return;
    try { await api.markAbsent(childId); await load(); }
    catch (e) { alert(e.message); }
  };

  const checkinRecs = records.filter(r => r.check_in || r.absent);

  /* ── Unmarked / Absent logic for Today view ── */
  const absentRecords = isTodayView ? records.filter(r => r.absent === 1 || r.absent === true) : [];
  const hasRecordIds = new Set(records.map(r => r.child_id));
  const unmarkedKids = isTodayView
    ? children.filter(c => !hasRecordIds.has(c.id) && !absentRecords.some(a => a.child_id === c.id))
    : [];

  return (
    <div>
      {/* Daily Alert */}
      {isTodayView && (
        <DailyAlert allKids={children} todayRecords={records} onRefresh={load} />
      )}

      <SectionTitle action={
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <Btn onClick={openAdd} variant="primary">+ Add missed day</Btn>
          <Btn onClick={exportPdf} variant="success" disabled={!records.length}>Export PDF</Btn>
          <Btn onClick={doExport} variant="success">Export CSV</Btn>
        </div>
      }>
        Attendance History
      </SectionTitle>

      {/* Quick filters + manual filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {[
          { k: 'today', l: 'Today' },
          { k: 'yesterday', l: 'Yesterday' },
          { k: 'week', l: 'Last 7 Days' },
          { k: 'month', l: 'Last 30 Days' },
          { k: 'all', l: 'All Time' },
        ].map(r => (
          <button key={r.k} onClick={() => setRange(r.k)}
            style={{
              padding: '7px 14px', borderRadius: 'var(--radius-sm)', border: '1.5px solid var(--border)',
              background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
              fontWeight: 700, fontSize: 12, cursor: 'pointer',
            }}>
            {r.l}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: 2, minWidth: 180 }}>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)', marginBottom: 6 }}>Child</label>
          <select value={filterChild} onKeyDown={e=>e.stopPropagation()} onChange={e => setFilterChild(e.target.value)}>
            <option value="">All Children</option>
            {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 150 }}>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)', marginBottom: 6 }}>From Date</label>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
        </div>
        <div style={{ flex: 1, minWidth: 150 }}>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)', marginBottom: 6 }}>To Date</label>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
        </div>
        {(filterChild || dateFrom || dateTo) && (
          <Btn onClick={() => { setFilterChild(''); setDateFrom(''); setDateTo(''); }} variant="ghost" size="sm">Clear</Btn>
        )}
      </div>

      {loading && <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)', fontWeight: 600 }}>Loading</div>}

      {!loading && checkinRecs.length === 0 && (
        <EmptyState icon="-" message="No attendance records found for these filters." />
      )}

      {!loading && checkinRecs.length > 0 && (
        <>
          <div className="glass" style={{ borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--border)', boxShadow: 'var(--shadow-md)' }}>
            <div style={{
              display: 'grid',
              gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr 1.3fr 130px',
              padding: '14px 20px',
              fontSize: 11, fontWeight: 800, color: 'var(--text-muted)',
              borderBottom: '1px solid var(--border)',
              background: 'rgba(0,0,0,0.02)',
            }}>
              <span>Child</span>
              <span>Date</span>
              <span>Check In</span>
              <span>Check Out</span>
              <span>Duration</span>
              <span>By</span>
              <span></span>
            </div>

            {checkinRecs.map((r, i) => {
              const c = children.find(ch => ch.id === r.child_id);
              const isAbsent = r.absent === 1;
              const dur = duration(r.check_in, r.check_out);
              return (
                <div key={i} style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr 1.3fr 130px',
                  padding: '12px 20px',
                  alignItems: 'center',
                  borderBottom: '1px solid var(--border)',
                  background: i % 2 === 0 ? 'transparent' : 'rgba(0,0,0,0.015)',
                  fontSize: 14, transition: 'background 0.15s',
                  opacity: isAbsent ? 0.7 : 1,
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(58,140,110,0.04)'}
                onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'transparent' : 'rgba(0,0,0,0.015)'}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {c ? <Avatar child={c} size={32} /> : <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#eee' }} />}
                    <span style={{ fontWeight: 800 }}>{r.name || '?'}</span>
                    {isAbsent && <span className="badge" style={{ background: 'rgba(200,76,60,0.1)', color: 'var(--danger)', fontSize: 10 }}>Absent</span>}
                  </div>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{r.date}</span>
                  <span style={{ color: isAbsent ? 'var(--danger)' : '#2D7A5F', fontWeight: 800, fontFamily: 'monospace', fontSize: 13 }}>
                    {isAbsent ? '—' : fmt(r.check_in)}
                  </span>
                  <span style={{ color: r.check_out ? '#C84C3C' : 'var(--text-muted)', fontWeight: r.check_out ? 800 : 500, fontFamily: 'monospace', fontSize: 13 }}>
                    {isAbsent ? '—' : r.check_out ? fmt(r.check_out) : <span style={{ animation: 'pulse 2s infinite' }}>Still in</span>}
                  </span>
                  <span>
                    {isAbsent ? (
                      <span style={{ color: 'var(--danger)', fontWeight: 800, fontSize: 12 }}>Absent</span>
                    ) : dur ? (
                      <span style={{ background: 'rgba(232,168,56,0.1)', color: '#8F5E12', padding: '3px 12px', borderRadius: 100, fontWeight: 800, fontSize: 12 }}>{dur}</span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </span>
                  <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
                    {r.who || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {!isAbsent && (
                      <button onClick={() => openEdit(r)} title="Edit"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, padding: 4, borderRadius: 6, fontWeight: 800 }}
                        onMouseEnter={e => e.currentTarget.style.color = 'var(--primary)'}
                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                      >Edit</button>
                    )}
                    <button onClick={() => deleteRecord(r.id)} title="Delete"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, padding: 4, borderRadius: 6, fontWeight: 800 }}
                      onMouseEnter={e => e.currentTarget.style.color = 'var(--danger)'}
                      onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                    >Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 14, textAlign: 'right', fontWeight: 600 }}>
            Showing {checkinRecs.length} records
          </p>
        </>
      )}

      {/* ── Not Accounted For (Today only) ── */}
      {isTodayView && unmarkedKids.length > 0 && (
        <div className="card-premium" style={{ marginTop: 24, borderTop: '3px solid var(--warning)', padding: 24 }}>
          <h3 style={{ fontSize: 14, fontWeight: 900, color: 'var(--warning)', marginBottom: 14 }}>
            Not Accounted For ({unmarkedKids.length})
          </h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 14, fontWeight: 500 }}>
            These children have no check-in, check-out, or absent record for today.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {unmarkedKids.map(c => (
              <div key={c.id} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px',
                background: 'var(--bg)', borderRadius: 'var(--radius-sm)', border: '1.5px solid var(--border)'
              }}>
                <Avatar child={c} size={34} />
                <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--text)' }}>{c.name}</span>
                <button onClick={() => markAbsent(c.id)}
                  style={{
                    marginLeft: 4, padding: '5px 12px', borderRadius: 'var(--radius-sm)',
                    border: '1.5px solid var(--danger)', background: 'transparent',
                    color: 'var(--danger)', fontWeight: 800, fontSize: 12, cursor: 'pointer'
                  }}>
                  Mark Absent
                </button>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 14 }}>
            <button onClick={async () => {
              if (!window.confirm(`Mark all ${unmarkedKids.length} as absent?`)) return;
              try { await Promise.all(unmarkedKids.map(c => api.markAbsent(c.id))); await load(); }
              catch (e) { alert(e.message); }
            }} className="ripple-btn" style={{
              padding: '10px 20px', borderRadius: 'var(--radius-sm)', border: 'none',
              background: 'var(--danger)', color: '#fff', fontWeight: 800, fontSize: 13, cursor: 'pointer'
            }}>
              Mark All {unmarkedKids.length} Absent
            </button>
          </div>
        </div>
      )}

      {/* ── Marked Absent Today ── */}
      {isTodayView && absentRecords.length > 0 && (
        <div className="card-premium" style={{ marginTop: 20, borderTop: '3px solid var(--text-muted)', padding: 24, opacity: 0.9 }}>
          <h3 style={{ fontSize: 14, fontWeight: 900, color: 'var(--text-muted)', marginBottom: 14 }}>
            Marked Absent Today ({absentRecords.length})
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {absentRecords.map(r => {
              const c = children.find(ch => ch.id === r.child_id);
              return (
                <div key={r.id} style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px',
                  background: 'var(--bg)', borderRadius: 'var(--radius-sm)', border: '1.5px dashed var(--border)'
                }}>
                  {c && <Avatar child={c} size={30} />}
                  <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-muted)' }}>{c?.name || r.name || 'Unknown'}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add Missed Day Modal */}
      {adding && (
        <Modal title="Add Missed Day" onClose={() => setAdding(null)} width={420}>
          <Field label="Child" required>
            <select value={adding.childId} onKeyDown={e => e.stopPropagation()} onChange={setAdd('childId')}>
              <option value="">Choose a child</option>
              {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Date" required>
            <input type="date" value={adding.date} max={todayStr} onChange={setAdd('date')} />
          </Field>
          <Field label="Check-In Time" required>
            <input type="time" value={adding.in} onChange={setAdd('in')} />
          </Field>
          <Field label="Check-Out Time (blank = 5:00 PM)">
            <input type="time" value={adding.out} onChange={setAdd('out')} />
          </Field>
          <Field label="Dropped off / Picked up by">
            <input value={adding.who} onChange={setAdd('who')} placeholder="Name" />
          </Field>
          {addError && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 13, marginBottom: 10 }}>{addError}</div>}
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <Btn onClick={() => setAdding(null)} variant="ghost" full>Cancel</Btn>
            <Btn onClick={saveAdd} variant="primary" full disabled={addSaving}>{addSaving ? 'Saving...' : 'Save'}</Btn>
          </div>
        </Modal>
      )}

      {/* Edit Modal */}
      {editRecord && (
        <Modal title="Edit Attendance Record" onClose={() => setEditRecord(null)} width={420}>
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 4 }}>{editRecord.name}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: 13, fontWeight: 500 }}>{editRecord.date}</div>
          </div>
          <Field label="Check-In Time">
            <input type="time" value={editIn} onChange={e => setEditIn(e.target.value)} />
          </Field>
          <Field label="Check-Out Time">
            <input type="time" value={editOut} onChange={e => setEditOut(e.target.value)} />
          </Field>
          <Field label="Dropped off / Picked up by">
            <input value={editWho} onChange={e => setEditWho(e.target.value)} placeholder="Name" />
          </Field>
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <Btn onClick={() => setEditRecord(null)} variant="ghost" full>Cancel</Btn>
            <Btn onClick={saveEdit} variant="primary" full>Save Changes</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
