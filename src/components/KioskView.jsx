import React, { useState, useEffect, useCallback } from 'react';
import { Avatar, PinPad, Toast } from './UI';
import { Logo } from './Logo';
import Garden, { Sprout } from './Garden';
import { childColor } from '../utils/colors';
import * as api from '../utils/api';
import { launchConfetti } from '../utils/confetti';
import { playCheckIn, playCheckOut, playError } from '../utils/sounds';
import { formatAge } from '../utils/age';

function fmt(ts) {
  if (!ts) return '—';
  const ms = Number(ts);
  if (isNaN(ms) || ms <= 0) return '—';
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function timeGreeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning';
  if (h < 17) return 'Good Afternoon';
  return 'Good Evening';
}

// The friendly line shown after signing in or out
function farewell(done) {
  const first = done.name.trim().split(/\s+/)[0];
  if (done.type === 'in') return done.birthday ? `Happy birthday, ${first}!` : `Have a great day, ${first}!`;
  const day = new Date().getDay();
  return day === 5 || day === 6 ? `Have a lovely weekend, ${first}!` : `See you tomorrow, ${first}!`;
}

export default function KioskView({ onAdminAccess }) {
  const [children, setChildren] = useState([]);
  const [todayRecs, setTodayRecs] = useState([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [step, setStep] = useState('list');
  const [who, setWho] = useState('');
  const [pinMode, setPinMode] = useState(null);
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(false);
  const [signature, setSignature] = useState('');
  const [signedOutAt, setSignedOutAt] = useState(null);
  const [done, setDone] = useState(null); // what was just signed, for the goodbye screen

  const closeDone = useCallback(() => { setDone(null); setStep('list'); setSearch(''); }, []);
  useEffect(() => {
    if (step !== 'done') return undefined;
    const id = setTimeout(closeDone, 6000);
    return () => clearTimeout(id);
  }, [step, closeDone]);

  const load = useCallback(async () => {
    try {
      const [kids, recs] = await Promise.all([api.getChildrenKiosk(), api.getToday()]);
      setChildren(kids);
      setTodayRecs(recs);
    } catch (e) { console.error(e); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const isIn = (child) => {
    const recs = todayRecs.filter(r => r.child_id === child.id);
    if (!recs.length) return false;
    const last = [...recs].sort((a, b) => (b.check_in || 0) - (a.check_in || 0))[0];
    return last.check_in && !last.check_out;
  };

  const showToast = (msg, color, duration = 3000) => {
    setToast({ msg, color });
    setTimeout(() => setToast(null), duration);
  };

  const handleSelect = (child) => {
    setSelected(child); setWho(''); setSignature(''); setStep('action');
  };

  // Picking up a child who is not signed in: explain, and save nothing
  const handlePickupNotSignedIn = async () => {
    setLoading(true);
    try {
      const recs = await api.getToday();
      setTodayRecs(recs);
      const mine = recs.filter(r => r.child_id === selected.id && r.check_in)
        .sort((a, b) => Number(b.check_in) - Number(a.check_in));
      if (mine[0] && !mine[0].check_out) return; // signed in on another device: normal Check Out now shows
      playError();
      setSignedOutAt(mine[0] ? mine[0].check_out : null);
      setStep('notsignedin');
    } catch (e) {
      playError();
      showToast('Could not check the sign-in. Please try again.', 'coral');
    } finally { setLoading(false); }
  };

  const handleCheckIn = () => {
    if (!who.trim()) { handleAction('in'); return; }
    // A sign-in after noon is often a parent who is really picking up
    if (new Date().getHours() >= 12) { setStep('confirmin'); return; }
    handleAction('in');
  };

  const backToList = () => { setStep('list'); setSelected(null); setWho(''); };

  const handleAction = (type) => {
    if (!who.trim()) { showToast('Please enter who is dropping off / picking up', 'coral'); return; }
    if (selected.pin) { setPinMode(type); setStep('pin'); }
    else { setPinMode(type); setStep('signature'); }
  };

  const finalize = async (type, pin) => {
    if (selected.pin && pin !== undefined) {
      try {
        const { valid } = await api.verifyPin(selected.id, pin);
        if (!valid) {
          playError();
          showToast('Wrong PIN — try again', 'coral');
          setStep('action'); setPinMode(null); return;
        }
      } catch {
        playError();
        showToast('Error verifying PIN', 'coral'); return;
      }
    }

    setLoading(true);
    let finished = null;
    try {
      if (type === 'in') {
        await api.checkIn(selected.id, who);
        playCheckIn();
        launchConfetti();
      } else {
        await api.checkOut(selected.id, who);
        playCheckOut();
      }
      finished = { type, name: selected.name, who, at: Date.now(), birthday: selected.birthday_today };
      await load();
    } catch (e) {
      playError();
      showToast(e.message, 'coral');
    } finally {
      setLoading(false); setDone(finished); setStep(finished ? 'done' : 'list'); setSelected(null);
      setWho(''); setSignature(''); setPinMode(null);
    }
  };

  const handleSignature = () => {
    if (!signature.trim()) { showToast('Please type your full name as signature', 'coral'); return; }
    finalize(pinMode, null);
  };

  const filtered = children.filter(c => c.name.toLowerCase().includes(search.toLowerCase()));
  const presentCount = children.filter(c => isIn(c)).length;

  return (
    <div className="kiosk-bg" style={{ padding: '24px 24px 0', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ width: '100%', maxWidth: 720 }}>

        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <Logo width={340} />
          <h1 style={{ fontSize: 'clamp(34px, 7vw, 48px)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.15, marginTop: 10 }}>{timeGreeting()}</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 16, marginTop: 6, fontWeight: 500 }}>
            {new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </p>
        </div>

        {toast && <Toast msg={toast.msg} color={toast.color} />}

        {/* Child List */}
       {step === 'list' && (
  <>
    <div style={{ marginBottom: 20 }}>
      <input
        placeholder="Enter your child's name..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        style={{
          fontSize: 16, padding: '18px 24px', borderRadius: 'var(--radius)',
          border: '1.5px solid var(--border)', width: '100%', background: 'var(--bg-elevated)',
          boxShadow: 'var(--shadow-sm)',
        }}
        autoFocus
      />
    </div>

    {search.length < 2 ? (
      <div style={{ textAlign: 'center', padding: '20px 20px 28px' }}>
        <p style={{ fontFamily: 'var(--font-head)', fontSize: 24, fontWeight: 500, color: 'var(--text)' }}>
          Type your child's name to sign in or out
        </p>
        {presentCount > 0 && (
          <p style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-secondary)', marginTop: 6 }}>
            {presentCount === 1 ? '1 child is' : `${presentCount} children are`} here today. Each one has a sprout in the garden.
          </p>
        )}
      </div>
    ) : filtered.length === 0 ? (
      <div style={{
        textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)',
        fontSize: 15, fontWeight: 500,
      }}>
        No child found matching "{search}"
      </div>
    ) : (
      <div className="kid-grid">
        {filtered.map(child => {
          const checked = isIn(child);
          const rec = todayRecs.filter(r => r.child_id === child.id).sort((a,b)=>(b.check_in||0)-(a.check_in||0))[0];
          return (
            <button key={child.id} onClick={() => handleSelect(child)} className="kid-card" style={{ '--kid': childColor(child) }}>
              <Avatar child={child} size={76} />
              <div style={{ minWidth: 0 }}>
                <div className="kid-name">{child.name}</div>
                <div style={{ fontSize: 15, color: 'var(--text-secondary)', fontWeight: 500, margin: '2px 0 6px' }}>
                  {formatAge(child.age_months, child.age)}
                </div>
                {child.birthday_today && (
                  <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--warn-text)' }}>Birthday today!</div>
                )}
                <div style={{ fontWeight: 700, fontSize: 15, color: checked ? 'var(--primary)' : 'var(--text-muted)' }}>
                  {checked ? `Here since ${fmt(rec?.check_in)}` : 'Not signed in'}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    )}
  </>
)}
        {/* Goodbye screen after signing in or out */}
        {step === 'done' && done && (
          <div className="slide-up" role="status" style={{
            background: 'var(--bg-elevated)', borderRadius: 32, padding: '36px 28px', boxShadow: 'var(--shadow-lg)',
            maxWidth: 540, margin: '0 auto', textAlign: 'center',
          }}>
            <svg viewBox="-50 -84 100 90" width="150" height="135" aria-hidden="true"><Sprout grow /></svg>
            <h2 style={{ fontSize: 'clamp(32px, 7vw, 46px)', fontWeight: 600, lineHeight: 1.15, margin: '8px 0 12px', overflowWrap: 'anywhere' }}>{farewell(done)}</h2>
            <p style={{ fontSize: 18, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 26 }}>
              {done.name} was signed {done.type === 'in' ? 'in' : 'out'} by {done.who} at {fmt(done.at)}.
            </p>
            <button onClick={closeDone} className="checkin-btn">Done</button>
          </div>
        )}

        {/* Action Screen */}
        {step === 'action' && selected && (
          <div className="slide-up glass" style={{
            borderRadius: 'var(--radius)', padding: 40,
            maxWidth: 440, margin: '0 auto', textAlign: 'center',
          }}>
            <div style={{ position: 'relative', display: 'inline-block' }}>
              <Avatar child={selected} size={80} />
              {selected.birthday_today && <div className="birthday-glow" style={{
                position: 'absolute', inset: -4, borderRadius: '50%',
                border: '2px solid var(--accent)',
              }} />}
            </div>
            <h2 style={{ marginTop: 16, fontSize: 26, fontWeight: 900 }}>{selected.name}</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: 4, fontWeight: 500 }}>
              {formatAge(selected.age_months, selected.age)}
            </p>
            {selected.birthday_today && (
              <div className="badge" style={{ background: 'var(--accent-glow)', color: '#8F5E12', margin: '8px 0' }}>
                Happy Birthday
              </div>
            )}
            {selected.notes && (
              <div style={{
                background: 'rgba(232,168,56,0.08)', border: '1px solid var(--accent-glow)',
                borderRadius: 'var(--radius-sm)', padding: '12px 16px', margin: '14px 0',
                fontSize: 14, color: '#8F5E12', textAlign: 'left', lineHeight: 1.5, fontWeight: 500,
              }}>
                {selected.notes}
              </div>
            )}
            <div style={{ margin: '20px 0' }}>
              <label style={{ display: 'block', fontWeight: 700, fontSize: 13, color: 'var(--text-secondary)', marginBottom: 8, textAlign: 'left' }}>
                Dropped off / picked up by <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <input
                placeholder="Full name required"
                value={who}
                onChange={e => setWho(e.target.value)}
                style={{ textAlign: 'center', fontSize: 16, borderRadius: 'var(--radius-sm)', width: '100%', padding: '14px 16px' }}
              />
            </div>

            {!isIn(selected) ? (
              <>
                <button onClick={handleCheckIn} disabled={loading} className="checkin-btn ripple-btn">
                  {loading ? 'Processing...' : 'Check In (dropping off)'}
                </button>
                <button onClick={handlePickupNotSignedIn} disabled={loading} className="checkout-btn ripple-btn" style={{ marginTop: 12 }}>
                  {loading ? 'Processing...' : 'Check Out (picking up)'}
                </button>
              </>
            ) : (
              <button onClick={() => handleAction('out')} disabled={loading} className="checkout-btn ripple-btn">
                {loading ? 'Processing...' : 'Check Out'}
              </button>
            )}

            <button onClick={() => { setStep('list'); setSelected(null); }}
              style={{
                marginTop: 14, background: 'transparent', border: '1.5px solid var(--border)',
                borderRadius: 'var(--radius-sm)', padding: '12px 24px',
                fontFamily: 'var(--font)', fontWeight: 700, fontSize: 14,
                cursor: 'pointer', color: 'var(--text-secondary)',
                transition: 'all 0.2s',
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--border-strong)'; e.currentTarget.style.color = 'var(--text)'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
            >
              Back to List
            </button>
          </div>
        )}

        {/* Afternoon sign-in: dropping off or picking up? */}
        {step === 'confirmin' && selected && (
          <div className="slide-up glass" style={{
            borderRadius: 'var(--radius)', padding: 40,
            maxWidth: 440, margin: '0 auto', textAlign: 'center',
          }}>
            <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 8 }}>Dropping off or picking up?</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 16, marginBottom: 24, fontWeight: 500 }}>
              {selected.name} is not signed in right now.
            </p>
            <button onClick={() => handleAction('in')} disabled={loading} className="checkin-btn ripple-btn">
              I am dropping off
            </button>
            <button onClick={handlePickupNotSignedIn} disabled={loading} className="checkout-btn ripple-btn" style={{ marginTop: 12 }}>
              I am picking up
            </button>
          </div>
        )}

        {/* Pick-up without a sign-in */}
        {step === 'notsignedin' && selected && (
          <div className="slide-up glass" role="alert" style={{
            borderRadius: 'var(--radius)', padding: 40, border: '2px solid var(--danger)',
            maxWidth: 480, margin: '0 auto', textAlign: 'center',
          }}>
            <h2 style={{ fontSize: 26, fontWeight: 900, marginBottom: 12, color: 'var(--danger)' }}>
              {signedOutAt ? 'Already signed out' : 'You did not sign in today'}
            </h2>
            <p style={{ color: 'var(--text)', fontSize: 17, lineHeight: 1.5, marginBottom: 12, fontWeight: 600 }}>
              {signedOutAt
                ? `${selected.name} was already signed out at ${fmt(signedOutAt)}.`
                : `${selected.name} was not signed in this morning, so we cannot sign out.`}
            </p>
            <p style={{ color: 'var(--text-secondary)', fontSize: 16, lineHeight: 1.5, marginBottom: 24, fontWeight: 500 }}>
              {signedOutAt
                ? 'If this time is wrong, please tell your caregiver before you leave.'
                : 'Please tell your caregiver your drop-off and pick-up times before you leave. You have to sign in every day when you drop off.'}
            </p>
            <button onClick={backToList} className="checkin-btn ripple-btn">OK, I understand</button>
          </div>
        )}

        {/* Signature Screen */}
        {step === 'signature' && selected && (
          <div className="slide-up glass" style={{
            borderRadius: 'var(--radius)', padding: 40,
            maxWidth: 440, margin: '0 auto', textAlign: 'center',
          }}>
            <h2 style={{ fontSize: 22, fontWeight: 900, marginBottom: 8 }}>Signature Required</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 24, fontWeight: 500 }}>
              Type your full name to confirm {pinMode === 'in' ? 'drop-off' : 'pick-up'} of <strong>{selected.name}</strong>
            </p>
            <input
              placeholder="Type your full name..."
              value={signature}
              onChange={e => setSignature(e.target.value)}
              style={{
                width: '100%', fontSize: 18, padding: '16px 20px',
                borderRadius: 'var(--radius-sm)', border: '1.5px solid var(--border)',
                fontFamily: 'cursive', textAlign: 'center', marginBottom: 20,
              }}
              autoFocus
            />
            <div style={{ background: 'var(--bg)', borderRadius: 'var(--radius-sm)', padding: '14px 18px', marginBottom: 24, textAlign: 'left' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Confirming</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{who} is {pinMode === 'in' ? 'dropping off' : 'picking up'} {selected.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 500 }}>{new Date().toLocaleString()}</div>
            </div>
            <button onClick={handleSignature} disabled={loading || !signature.trim()} className="checkin-btn ripple-btn"
              style={{
                background: !signature.trim() || loading ? 'var(--border)' : pinMode === 'in' ? 'linear-gradient(135deg, #2D7A5F, #2D7A5F)' : 'linear-gradient(135deg, #C84C3C, #E87868)',
                marginBottom: 12,
              }}
            >
              Confirm & {pinMode === 'in' ? 'Check In' : 'Check Out'}
            </button>
            <button onClick={() => { setStep('action'); setPinMode(null); }}
              style={{
                background: 'transparent', border: '1.5px solid var(--border)',
                borderRadius: 'var(--radius-sm)', padding: '12px 24px',
                fontFamily: 'var(--font)', fontWeight: 700, fontSize: 14,
                cursor: 'pointer', color: 'var(--text-secondary)',
              }}
            >
              Back
            </button>
          </div>
        )}

        {/* PIN Entry */}
        {step === 'pin' && selected && (
          <div className="slide-up glass" style={{
            borderRadius: 'var(--radius)', padding: 40,
            maxWidth: 380, margin: '0 auto',
          }}>
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <Avatar child={selected} size={60} />
              <h2 style={{ marginTop: 12, fontSize: 20, fontWeight: 900 }}>{selected.name}</h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4, fontWeight: 500 }}>
                {who} is {pinMode === 'in' ? 'dropping off' : 'picking up'}
              </p>
            </div>
            <PinPad
              label={`Enter PIN to check ${pinMode}`}
              onSubmit={(pin) => finalize(pinMode, pin)}
              onCancel={() => { setStep('action'); setPinMode(null); }}
            />
          </div>
        )}

        {/* Footer */}
        {step === 'list' && (
          <div style={{ textAlign: 'center' }}>
            <button onClick={onAdminAccess}
              style={{
                background: 'none', border: 'none', color: 'var(--primary)',
                fontFamily: 'var(--font)', fontWeight: 700, cursor: 'pointer', fontSize: 14, padding: 10,
              }}
            >
              Admin Panel
            </button>
          </div>
        )}
      </div>
      <Garden count={presentCount} />
    </div>
  );
}
