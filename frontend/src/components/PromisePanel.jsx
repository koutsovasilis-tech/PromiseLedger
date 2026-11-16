import React, { useEffect, useState } from 'react';

const API_URL = 'http://localhost:8000';
const OPERATOR = 'operator';

const card = {
  background: '#0f172a', borderRadius: '16px', padding: '20px', border: '1px solid #1e293b',
  color: '#fff', boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)', boxSizing: 'border-box'
};
const box = {
  background: '#111827', border: '1px solid #1e293b', borderRadius: '12px',
  padding: '14px', fontSize: '12px', lineHeight: '1.7', marginTop: '12px'
};
const inputStyle = {
  background: '#111827', border: '1px solid #334155', borderRadius: '8px', padding: '8px 10px',
  color: '#fff', fontSize: '12px', outline: 'none', boxSizing: 'border-box'
};
const warnStyle = {
  background: 'rgba(251, 191, 36, 0.12)', border: '1px solid #92400e', color: '#fbbf24',
  padding: '8px 10px', borderRadius: '8px', fontSize: '12px', marginTop: '10px'
};
const errStyle = {
  background: 'rgba(248, 113, 113, 0.12)', border: '1px solid #991b1b', color: '#fca5a5',
  padding: '8px 10px', borderRadius: '8px', fontSize: '12px', marginTop: '10px'
};
const btn = (bg, disabled) => ({
  background: bg, color: '#fff', border: 'none', padding: '8px 14px', borderRadius: '8px',
  fontSize: '12px', fontWeight: 'bold', cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.6 : 1
});

const num = (v, d = 1) => Number(v).toLocaleString('el-GR', { maximumFractionDigits: d });
const fmt = (iso) =>
  new Date(iso).toLocaleString('el-GR', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'short' }) + ' UTC';

function sampleEmail() {
  const d = new Date(Date.now() + 10 * 24 * 3600 * 1000);
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    'Subject: Berth availability - Rotterdam\n\nDear Captain,\n\n' +
    'We confirm that the berth at Rotterdam will be free on ' + date + ' at 06:00. ' +
    'The pilot will board 30 minutes earlier.\n\nBest regards,\nRotterdam Maritime Agency'
  );
}

async function api(path, body, getToken) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (getToken) {
    const token = await getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
  }
  const options = body === undefined
    ? { headers }
    : { method: 'POST', headers, body: JSON.stringify(body) };
  try {
    const res = await fetch(API_URL + path, options);
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

function errorText(r) {
  if (r.status === 0) return 'Δεν μπορώ να φτάσω στο API (' + API_URL + '). Τρέχει;';
  if (r.status === 401) return 'Η συνεδρία έληξε. Συνδεθείτε ξανά.';
  if (r.status === 503) return 'Το μοντέλο δεν είναι ακόμα έτοιμο. Δοκίμασε ξανά σε λίγο.';
  const d = r.data && r.data.detail;
  const detail = d ? (typeof d === 'string' ? d : JSON.stringify(d)) : '';
  return 'Σφάλμα ' + r.status + (detail ? ': ' + detail : '');
}

function Kpi({ label, value, color }) {
  return (
    <div style={{ background: '#111827', border: '1px solid #1e293b', borderRadius: '12px', padding: '10px 12px' }}>
      <div style={{ fontSize: '10px', color: '#94a3b8' }}>{label}</div>
      <div style={{ fontSize: '18px', fontWeight: 'bold', color: color || '#fff' }}>{value}</div>
    </div>
  );
}

function Bar({ label, value, max, color, unit }) {
  const width = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#94a3b8' }}>
        <span>{label}</span>
        <span>{num(value, 2)} {unit}</span>
      </div>
      <div style={{ background: '#1e293b', borderRadius: '4px', height: '8px' }}>
        <div style={{ width: width + '%', background: color, height: '8px', borderRadius: '4px' }} />
      </div>
    </div>
  );
}

export default function PromisePanel({ getToken }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [promise, setPromise] = useState(null);
  const [prediction, setPrediction] = useState(null);
  const [rec, setRec] = useState(null);
  const [decision, setDecision] = useState('');
  const [actualTime, setActualTime] = useState('');
  const [outcomeMsg, setOutcomeMsg] = useState('');
  const [vessels, setVessels] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [vesselId, setVesselId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [speed, setSpeed] = useState('18');
  const [distance, setDistance] = useState('');
  const [score, setScore] = useState(null);

  const call = (path, body) => api(path, body, getToken);

  async function loadScore() {
    const r = await call('/promises/scoreboard');
    setScore(r.ok ? r.data : null);
  }

  useEffect(() => {
    call('/vessels').then((r) => {
      if (r.ok && r.data && r.data.success) setVessels(r.data.data);
    });
    call('/routes').then((r) => {
      if (r.ok && r.data && r.data.success) setRoutes(r.data.data);
    });
    loadScore();
  }, []);

  function pickRoute(id) {
    setRouteId(id);
    const route = routes.find((r) => String(r.route_id) === id);
    setDistance(route ? String(route.distance_nm) : '');
  }

  async function extractPromise() {
    if (!email.trim()) return;
    setBusy('extract');
    setError('');
    setPrediction(null);
    setRec(null);
    setDecision('');
    setOutcomeMsg('');
    const r = await call('/promises/extract', { email_text: email });
    setBusy('');
    if (r.ok) setPromise(r.data);
    else {
      setPromise(null);
      setError(errorText(r));
    }
  }

  async function predict() {
    setBusy('predict');
    setError('');
    const r = await call('/promises/' + promise.promise_id + '/predict', {});
    setBusy('');
    if (r.ok) setPrediction(r.data);
    else setError(errorText(r));
  }

  async function optimize() {
    if (!vesselId || !routeId || !speed) return;
    setBusy('optimize');
    setError('');
    setDecision('');
    const body = {
      vessel_id: Number(vesselId),
      route_id: Number(routeId),
      current_speed_knots: Number(speed)
    };
    if (distance) body.distance_remaining_nm = Number(distance);
    const r = await call('/promises/' + promise.promise_id + '/optimize', body);
    setBusy('');
    if (r.ok) setRec(r.data);
    else setError(errorText(r));
  }

  async function decide(action) {
    setBusy('decide');
    setError('');
    const r = await call('/recommendations/' + rec.recommendation_id + '/' + action, { decided_by: OPERATOR });
    setBusy('');
    if (r.ok) setDecision(r.data.status);
    else setError(errorText(r));
  }

  async function saveOutcome() {
    if (!actualTime) return;
    setBusy('outcome');
    setError('');
    const r = await call('/promises/' + promise.promise_id + '/outcome', { actual_time: actualTime + ':00Z' });
    setBusy('');
    if (r.ok) {
      setOutcomeMsg('Καταγράφηκε. Το ιστορικό ενημερώθηκε και θα χρησιμοποιηθεί στις επόμενες προβλέψεις.');
      loadScore();
    } else setError(errorText(r));
  }

  const fuelMax = rec ? Math.max(rec.baseline_fuel_tons, rec.recommended_fuel_tons) : 0;

  return (
    <div style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '15px', borderBottom: '1px solid #1e293b', paddingBottom: '10px' }}>
        <span style={{ fontSize: '18px' }}>📨</span>
        <div>
          <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 'bold', color: '#38bdf8' }}>Promise Ledger</h3>
          <span style={{ fontSize: '10px', color: '#94a3b8' }}>Έλεγχος υποσχέσεων από email, πρόβλεψη και σύσταση ταχύτητας</span>
        </div>
      </div>

      {score && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginBottom: '16px' }}>
          <Kpi label="Ολοκληρωμένες υποσχέσεις" value={score.total_completed_trips} />
          <Kpi label="Εντός 1 ώρας" value={score.on_time_count + ' (' + num(score.accuracy_percentage, 0) + '%)'} color="#34d399" />
          <Kpi label="Καθυστερημένες" value={score.delayed_count} color="#f87171" />
          <Kpi label="Μέση καθυστέρηση" value={num(score.avg_delay_hours, 1) + ' ώρες'} color="#fbbf24" />
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
        <div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '6px' }}>1. Κάνε paste ένα email από agent ή supplier</div>
          <textarea
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            rows={8}
            placeholder="Subject: ... Dear Captain, ..."
            style={{ ...inputStyle, width: '100%', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <button onClick={() => setEmail(sampleEmail())} style={btn('#1e293b', false)}>Δείγμα email</button>
            <button onClick={extractPromise} disabled={busy !== '' || !email.trim()} style={btn('#2563eb', busy !== '' || !email.trim())}>
              {busy === 'extract' ? 'Εξαγωγή…' : 'Εξαγωγή υπόσχεσης'}
            </button>
          </div>

          {promise && (
            <div style={box}>
              <div style={{ color: '#38bdf8', fontWeight: 'bold' }}>Υπόσχεση #{promise.promise_id}</div>
              <div>Αντισυμβαλλόμενος: <b>{promise.counterparty_name}</b> ({promise.counterparty_type})</div>
              <div>Λιμάνι: <b>{promise.port}</b> · Τύπος: <b>{promise.promise_type}</b></div>
              <div>Υποσχεθείσα ώρα: <b>{fmt(promise.promised_time)}</b></div>
              <div>Βεβαιότητα μοντέλου: {num(promise.confidence * 100, 0)}%</div>
              {promise.needs_review && (
                <div style={warnStyle}>
                  Χρειάζεται έλεγχος:
                  <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                    {promise.review_reasons.map((reason, i) => (
                      <li key={i}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div style={{ marginTop: '10px' }}>
                <button onClick={predict} disabled={busy !== ''} style={btn('#2563eb', busy !== '')}>
                  {busy === 'predict' ? 'Υπολογισμός…' : '2. Πρόβλεψη πραγματικής ώρας'}
                </button>
              </div>
            </div>
          )}

          {prediction && (
            <div style={box}>
              <div style={{ color: '#38bdf8', fontWeight: 'bold' }}>Πρόβλεψη</div>
              <div>Υποσχεθείσα: {fmt(prediction.promised_time)}</div>
              <div>Προβλεπόμενη: <b style={{ color: '#fbbf24' }}>{fmt(prediction.predicted_time)}</b> (διάμεσος καθυστέρηση {num(prediction.median_delay_hours, 2)} ώρες)</div>
              <div>Με πιθανότητα 80% το πολύ: {fmt(prediction.p80_time)} ({num(prediction.p80_delay_hours, 2)} ώρες)</div>
              <div style={{ color: '#94a3b8', fontSize: '11px', marginTop: '4px' }}>
                Στηρίζεται σε {prediction.n_own_samples} δικά του δείγματα και {prediction.n_prior_samples} δείγματα αναφοράς. Πηγή: {prediction.basis}
              </div>
            </div>
          )}

          {promise && (
            <div style={box}>
              <div style={{ color: '#38bdf8', fontWeight: 'bold' }}>Όταν γίνει το γεγονός: καταχώρηση πραγματικής ώρας (UTC)</div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <input type="datetime-local" value={actualTime} onChange={(e) => setActualTime(e.target.value)} style={inputStyle} />
                <button onClick={saveOutcome} disabled={busy !== '' || !actualTime} style={btn('#1e293b', busy !== '' || !actualTime)}>Καταχώρηση</button>
              </div>
              {outcomeMsg && <div style={{ color: '#34d399', marginTop: '6px' }}>{outcomeMsg}</div>}
            </div>
          )}
        </div>

        <div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '6px' }}>3. Σύσταση ταχύτητας</div>
          {!promise ? (
            <div style={{ ...box, marginTop: 0, color: '#94a3b8' }}>Εξάγαγε πρώτα μια υπόσχεση από email.</div>
          ) : (
            <div style={{ ...box, marginTop: 0 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <select value={vesselId} onChange={(e) => setVesselId(e.target.value)} style={inputStyle}>
                  <option value="">Πλοίο…</option>
                  {vessels.map((v) => (
                    <option key={v.vessel_id} value={v.vessel_id}>
                      {v.vessel_name} (έως {v.max_speed_knots} κόμβοι)
                    </option>
                  ))}
                </select>
                <select value={routeId} onChange={(e) => pickRoute(e.target.value)} style={inputStyle}>
                  <option value="">Διαδρομή…</option>
                  {routes.map((r) => (
                    <option key={r.route_id} value={r.route_id}>
                      {r.origin_port} → {r.destination_port} ({r.distance_nm} nm)
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <label style={{ flex: 1 }}>
                    Τρέχουσα ταχύτητα (κόμβοι)
                    <input type="number" value={speed} onChange={(e) => setSpeed(e.target.value)} style={{ ...inputStyle, width: '100%' }} />
                  </label>
                  <label style={{ flex: 1 }}>
                    Απόσταση που απομένει (nm)
                    <input type="number" value={distance} onChange={(e) => setDistance(e.target.value)} style={{ ...inputStyle, width: '100%' }} />
                  </label>
                </div>
                <button onClick={optimize} disabled={busy !== '' || !vesselId || !routeId || !speed} style={btn('#2563eb', busy !== '' || !vesselId || !routeId || !speed)}>
                  {busy === 'optimize' ? 'Υπολογισμός…' : 'Υπολογισμός σύστασης'}
                </button>
              </div>
            </div>
          )}

          {rec && (
            <div style={box}>
              <div style={{ color: '#38bdf8', fontWeight: 'bold' }}>Σύσταση #{rec.recommendation_id}</div>
              <div style={{ fontSize: '20px', fontWeight: 'bold', margin: '4px 0' }}>
                {num(rec.baseline_speed_knots)} → <span style={{ color: '#34d399' }}>{num(rec.recommended_speed_knots)} κόμβοι</span>
              </div>
              <div>Προβλεπόμενη ώρα berth: {fmt(rec.predicted_berth_time)}</div>
              <div>Άφιξη με την προτεινόμενη ταχύτητα: {fmt(rec.eta_at_recommended)}</div>
              <div style={{ marginTop: '8px' }}>
                <Bar label="Καύσιμο, τρέχουσα ταχύτητα" value={rec.baseline_fuel_tons} max={fuelMax} color="#64748b" unit="t" />
                <Bar label="Καύσιμο, προτεινόμενη ταχύτητα" value={rec.recommended_fuel_tons} max={fuelMax} color="#34d399" unit="t" />
              </div>
              {rec.fuel_saved_tons >= 0 ? (
                <div>Εξοικονόμηση καυσίμου: <b>{num(rec.fuel_saved_tons, 2)} t</b></div>
              ) : (
                <div>Επιπλέον κατανάλωση: <b>{num(-rec.fuel_saved_tons, 2)} t</b> (αποφεύγεται όμως η καθυστέρηση)</div>
              )}
              <div>Εξοικονόμηση κόστους: <b>{num(rec.cost_saved_usd, 0)} $</b></div>
              {!rec.feasible && (
                <div style={warnStyle}>Ούτε στη μέγιστη ταχύτητα προλαβαίνει το berth. Η σύσταση είναι η μέγιστη ταχύτητα.</div>
              )}
              <details style={{ fontSize: '11px', color: '#94a3b8', marginTop: '8px' }}>
                <summary style={{ cursor: 'pointer' }}>Παραδοχές υπολογισμού</summary>
                <pre style={{ overflowX: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(rec.assumptions, null, 2)}</pre>
              </details>
              {decision ? (
                <div style={{ marginTop: '10px', fontWeight: 'bold', color: decision === 'approved' ? '#34d399' : '#f87171' }}>
                  Κατάσταση: {decision === 'approved' ? 'Εγκρίθηκε' : 'Απορρίφθηκε'}
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                  <button onClick={() => decide('approve')} disabled={busy !== ''} style={btn('#059669', busy !== '')}>Έγκριση</button>
                  <button onClick={() => decide('reject')} disabled={busy !== ''} style={btn('#991b1b', busy !== '')}>Απόρριψη</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {error && <div style={errStyle}>{error}</div>}
    </div>
  );
}
