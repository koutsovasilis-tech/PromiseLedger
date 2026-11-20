/* eslint-disable react/prop-types */
import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Mail, ScanText, X } from 'lucide-react';
import { PANEL } from './ui';
import { extractEmail } from '../lib/api';
import { localExtract } from '../lib/copilot';

const MIN_CHARS = 10; // mirrors ExtractRequest.email_text min_length on the backend

const FIELD_ROWS = [
  ['counterparty_name', 'Counterparty'],
  ['counterparty_type', 'Type'],
  ['port', 'Port'],
  ['promise_type', 'Promise'],
  ['promised_time', 'Promised time'],
];

function formatValue(key, value) {
  if (value == null || value === '') return null;
  if (key === 'promised_time') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(String(value))) {
      return d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    }
  }
  return String(value).replace(/_/g, ' ');
}

function ResultCard({ result, source, onDismiss }) {
  const review = result.needs_review || result.review_reasons?.length > 0;
  const confidence = Number.isFinite(result.confidence) ? Math.round(result.confidence * 100) : null;
  const tone = review ? 'border-amber-400/60 text-amber-200' : 'border-emerald-400/60 text-emerald-200';
  const Icon = review ? AlertTriangle : CheckCircle2;

  return (
    <div className={`${PANEL} mt-2 p-3`} role="status">
      <div className="flex items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-semibold ${tone}`}>
          <Icon className="size-3.5" aria-hidden="true" />
          {review ? 'Needs review' : 'Extracted'}
        </span>
        {confidence != null && (
          <span className="font-mono text-xs tabular-nums text-slate-400">{confidence}% confidence</span>
        )}
        {source === 'demo' && (
          <span className="rounded border border-slate-600 px-1.5 py-0.5 text-xs text-slate-300">Demo parse</span>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss extraction result"
          className="ml-auto grid size-8 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {FIELD_ROWS.map(([key, label]) => {
          const value = formatValue(key, result[key]);
          return (
            <div key={key} className="contents">
              <dt className="text-slate-400">{label}</dt>
              <dd className={`min-w-0 truncate font-mono tabular-nums ${value ? 'text-slate-50' : 'text-slate-500'}`}>
                {value ?? '—'}
              </dd>
            </div>
          );
        })}
      </dl>

      {result.review_reasons?.length > 0 && (
        <ul className="mt-2 space-y-0.5 border-t border-slate-800 pt-2 text-xs text-amber-200">
          {result.review_reasons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Email intake: paste an address or raw email text and press Extract.
 * POSTs to EXTRACT_EMAIL_PATH (lib/api.js). If the endpoint isn't deployed yet (unreachable / 404 / 405)
 * it falls back to a clearly labelled local parse so the flow can be demoed end to end.
 * `onExtracted(result)` lets a parent react to a finished extraction.
 */
export default function EmailExtractBar({ onExtracted, className = '' }) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | loading | done | error
  const [result, setResult] = useState(null);
  const [source, setSource] = useState('api');
  const [error, setError] = useState(null);
  const abortRef = useRef(null);
  const fieldId = useId();
  const errorId = useId();

  useEffect(() => () => abortRef.current?.abort(), []);

  const loading = status === 'loading';
  const expanded = focused || text.includes('\n') || text.length > 60;

  const submit = async (e) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if (loading) return;
    if (trimmed.length < MIN_CHARS) {
      setStatus('error');
      setError(`Enter at least ${MIN_CHARS} characters (an email address or the email text).`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('loading');
    setError(null);
    setResult(null);

    try {
      let data;
      let src = 'api';
      try {
        data = await extractEmail({ email_text: trimmed, sent_at: new Date().toISOString() }, { signal: controller.signal });
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        if (![0, 404, 405].includes(err.status)) throw err;
        data = localExtract(trimmed); // placeholder until the endpoint exists
        src = 'demo';
      }
      setResult(data);
      setSource(src);
      setStatus('done');
      onExtracted?.(data);
    } catch (err) {
      if (err.name === 'AbortError') return;
      setStatus('error');
      setError(err.message || 'Extraction failed.');
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) submit(e);
    if (e.key === 'Escape') e.currentTarget.blur();
  };

  const clear = () => {
    abortRef.current?.abort();
    setText('');
    setResult(null);
    setError(null);
    setStatus('idle');
  };

  return (
    <section aria-label="Email extraction" className={className}>
      <form
        onSubmit={submit}
        className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-1.5 pl-3 shadow-2xl shadow-black/50 backdrop-blur-md"
      >
        <Mail className="mt-3.5 size-4 shrink-0 text-emerald-300" aria-hidden="true" />
        <label htmlFor={fieldId} className="sr-only">
          Email address or email text to extract
        </label>
        <textarea
          id={fieldId}
          name="email_text"
          rows={expanded ? 4 : 1}
          value={text}
          disabled={loading}
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste an email address or email text…"
          aria-invalid={status === 'error'}
          aria-describedby={status === 'error' ? errorId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (status === 'error') setStatus('idle');
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 resize-none bg-transparent py-3 text-sm leading-5 text-slate-100 outline-none placeholder:text-slate-400 disabled:opacity-70"
        />
        {text && !loading && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear email input"
            className="mt-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          className="flex h-11 shrink-0 items-center gap-2 rounded-lg bg-emerald-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-300 disabled:cursor-wait disabled:bg-emerald-400/70"
        >
          {loading ? (
            <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          ) : (
            <ScanText className="size-4" aria-hidden="true" />
          )}
          {loading ? 'Extracting…' : 'Extract'}
        </button>
      </form>

      {status === 'error' && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-lg border border-rose-400/50 bg-slate-900/90 px-3 py-2 text-xs text-rose-200 backdrop-blur-md"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {status === 'done' && result && <ResultCard result={result} source={source} onDismiss={clear} />}
    </section>
  );
}
