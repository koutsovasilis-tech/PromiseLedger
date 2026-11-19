/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { API_URL } from '../lib/api';

async function call(path, method = 'GET') {
  try {
    const res = await fetch(`${API_URL}${path}`, { method });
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
  if (r.status === 0) return `Cannot reach the API at ${API_URL}. Is the backend running?`;
  const detail = r.data && r.data.detail;
  return typeof detail === 'string' ? detail : `Request failed (${r.status}).`;
}

const when = (iso) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC';

export default function InboxPanel() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && !status) {
      call('/inbox/status').then((r) => {
        if (r.ok) setStatus(r.data);
        else setError(errorText(r));
      });
    }
  }, [open, status]);

  async function sync() {
    setBusy(true);
    setError('');
    const r = await call('/inbox/sync', 'POST');
    setBusy(false);
    if (r.ok) setResult(r.data);
    else setError(errorText(r));
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
      >
        <Mail className="size-4" aria-hidden="true" />
        Inbox
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-3 max-h-[70vh] w-[26rem] overflow-y-auto rounded-xl border border-slate-800 bg-slate-900 p-4 text-left text-xs text-slate-200 shadow-2xl shadow-black/60">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-50">Gmail inbox</h2>
              <p className="text-slate-400">
                {status && status.configured
                  ? `Connected as ${status.address} · folder ${status.folder} · last ${status.lookback_days} days`
                  : 'Not connected'}
              </p>
            </div>
            <button
              type="button"
              onClick={sync}
              disabled={busy || (status && !status.configured)}
              className="flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-3 font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
              {busy ? 'Reading…' : 'Sync'}
            </button>
          </div>

          {status && !status.configured && (
            <p className="rounded-lg border border-amber-700/60 bg-amber-900/20 p-3 text-amber-200">
              Set GMAIL_ADDRESS and GMAIL_APP_PASSWORD in the .env file (an app password, not your normal password), then
              restart the backend.
            </p>
          )}

          {error && (
            <p className="mt-2 rounded-lg border border-red-800 bg-red-900/20 p-3 text-red-200">{error}</p>
          )}

          {result && (
            <div className="mt-3 space-y-2">
              <p className="text-slate-400">
                {result.fetched} emails checked · {result.imported.length} new · {result.duplicates} already imported
                {result.failed.length > 0 ? ` · ${result.failed.length} failed` : ''}
              </p>
              {result.imported.map((p) => (
                <div key={p.promise_id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <p className="truncate font-semibold text-slate-50">{p.subject}</p>
                  <p className="text-slate-400">from {p.sender}</p>
                  <p className="mt-1">
                    <span className="text-cyan-300">{p.counterparty_name}</span> ({p.counterparty_type}) · {p.port} ·{' '}
                    {p.promise_type}
                  </p>
                  <p>
                    Promised: <b>{when(p.promised_time)}</b> · confidence {Math.round(p.confidence * 100)}%
                  </p>
                  {p.needs_review && (
                    <ul className="mt-1 list-disc pl-4 text-amber-300">
                      {p.review_reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {result.failed.map((f) => (
                <p key={f.subject} className="text-red-300">
                  {f.subject}: {f.error}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
