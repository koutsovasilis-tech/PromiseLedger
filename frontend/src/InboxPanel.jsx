/* eslint-disable react/prop-types */
import { useEffect, useId, useState } from 'react';
import { ChevronDown, Mail, RefreshCw } from 'lucide-react';
import { API_URL } from './lib/api';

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

/**
 * Gmail email extractor, docked as a collapsible section inside the left control panel (it never floats over the map).
 * State and results live here, so they survive collapsing the section or the whole panel.
 */
export default function InboxPanel() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const bodyId = useId();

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
    <section aria-label="Email extractor" className="rounded-lg border border-slate-700 bg-slate-800/30">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full items-center gap-3 rounded-lg px-4 text-left text-sm font-medium text-slate-200 hover:bg-slate-800/60"
      >
        <Mail className="size-4 text-slate-400" aria-hidden="true" />
        <span className="flex-1">Email extractor</span>
        <ChevronDown
          className={`size-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <div id={bodyId} hidden={!open} className="space-y-4 border-t border-slate-700 p-4 text-xs text-slate-200">
        <div className="flex items-center justify-between gap-4">
          <p className="min-w-0 text-slate-400">
            {status && status.configured
              ? `Connected as ${status.address} · folder ${status.folder} · last ${status.lookback_days} days`
              : status
                ? 'Not connected'
                : 'Read supplier emails and extract their delivery promises.'}
          </p>
          <button
            type="button"
            onClick={sync}
            disabled={busy || (status && !status.configured)}
            className="flex h-11 shrink-0 items-center gap-2 rounded-lg bg-cyan-400 px-4 font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${busy ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
            {busy ? 'Reading…' : 'Sync'}
          </button>
        </div>

        {status && !status.configured && (
          <p className="rounded-lg border border-amber-400/60 bg-amber-400/10 p-4 leading-relaxed text-amber-100">
            Set GMAIL_ADDRESS and GMAIL_APP_PASSWORD in the .env file (an app password, not your normal password), then
            restart the backend.
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-rose-400/60 bg-rose-950/60 p-4 leading-relaxed text-rose-200">
            {error}
          </p>
        )}

        {result && (
          <div className="space-y-4">
            <p className="text-slate-400">
              {result.fetched} emails checked · {result.imported.length} new · {result.duplicates} already imported
              {result.failed.length > 0 ? ` · ${result.failed.length} failed` : ''}
            </p>
            {result.imported.map((p) => (
              <div key={p.promise_id} className="space-y-1.5 rounded-lg border border-slate-700 bg-slate-950/60 p-4">
                <p className="truncate font-semibold text-slate-50">{p.subject}</p>
                <p className="text-slate-400">from {p.sender}</p>
                <p>
                  <span className="text-cyan-300">{p.counterparty_name}</span> ({p.counterparty_type}) · {p.port} ·{' '}
                  {p.promise_type}
                </p>
                <p>
                  Promised: <b>{when(p.promised_time)}</b> · confidence {Math.round(p.confidence * 100)}%
                </p>
                {p.needs_review && (
                  <ul className="list-disc space-y-1 pl-4 pt-1 text-amber-300">
                    {p.review_reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {result.failed.map((f) => (
              <p key={f.subject} className="text-rose-300">
                {f.subject}: {f.error}
              </p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}