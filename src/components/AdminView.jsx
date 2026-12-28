import React, { useState, useEffect } from 'react';
import * as api from '../utils/api';
import { APP_SHORT } from '../config';
import { LogoMark } from './Logo';
import Dashboard from './Dashboard';
import ChildrenManager from './ChildrenManager';
import StaffManager from './StaffManager';
import AttendanceHistory from './AttendanceHistory';
import DailyLogs from './DailyLogs';
import Transitions from './Transitions';
import Diapers from './Diapers';
import FireDrills from './FireDrills';
import OutdoorInspection from './OutdoorInspection';

const TABS = [
  { id: 'dashboard',   label: 'Dashboard' },
  { id: 'children',    label: 'Children' },
  { id: 'staff',       label: 'Staff' },
  { id: 'history',     label: 'History' },
  { id: 'logs',        label: 'Daily Logs' },
  { id: 'diapers', label: 'Diapers' },
  { id: 'drills', label: 'Fire Drills' },
  { id: 'outdoor', label: 'Outdoor Inspection' },
  { id: 'transitions', label: 'Transitions' },
];

export default function AdminView({ onBack }) {
  const [tab, setTab] = useState('dashboard');
  const user = api.getCurrentUser();

  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  const handleLogout = () => { api.logout(); window.location.reload(); };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', transition: 'background 0.4s ease' }}>
      {/* Top bar */}
      <div style={{
        background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)',
        padding: '0 28px', display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', minHeight: 64, flexWrap: 'wrap', gap: '4px 12px', paddingTop: 6, paddingBottom: 6, position: 'sticky', top: 0, zIndex: 100,
        backdropFilter: 'blur(20px)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <LogoMark />
          <span style={{ fontFamily: 'var(--font-head)', fontWeight: 600, fontSize: 21, color: 'var(--text)' }}>
            {APP_SHORT}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
              {dark ? 'Dark' : 'Light'}
            </span>
            <div className="theme-toggle" onClick={() => setDark(d => !d)} />
          </div>
          {user && <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>{user.name || user.username}</span>}
          <button onClick={onBack} style={{
            padding: '8px 16px', borderRadius: 'var(--radius-sm)',
            border: '1.5px solid var(--border)', background: 'transparent',
            fontWeight: 700, fontSize: 13, cursor: 'pointer', color: 'var(--text-secondary)',
            transition: 'all 0.2s', fontFamily: 'var(--font)',
          }}>
            Kiosk View
          </button>
          <button onClick={handleLogout} className="ripple-btn" style={{
            padding: '8px 18px', borderRadius: 'var(--radius-sm)', border: 'none',
            background: 'var(--danger)', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer',
            fontFamily: 'var(--font)',
          }}>
            Sign Out
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div style={{
        background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)',
        padding: '0 28px', display: 'flex', gap: 4, overflowX: 'auto',
      }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={tab === t.id ? 'admin-tab active' : 'admin-tab'}
          >{t.label}</button>
        ))}
      </div>

      {/* Content */}
      <div style={{ padding: 28, maxWidth: 1100, margin: '0 auto' }}>
        {tab === 'dashboard'   && <Dashboard onOpen={setTab} />}
        {tab === 'children'    && <ChildrenManager />}
        {tab === 'staff'       && <StaffManager />}
        {tab === 'history'     && <AttendanceHistory />}
        {tab === 'logs'        && <DailyLogs />}
        {tab === 'diapers'     && <Diapers />}
        {tab === 'drills'      && <FireDrills />}
        {tab === 'outdoor'     && <OutdoorInspection />}
        {tab === 'transitions' && <Transitions />}
      </div>
    </div>
  );
}
