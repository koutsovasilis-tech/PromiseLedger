/* eslint-disable react/prop-types */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Minus, Send, Sparkles } from 'lucide-react';
import { PANEL } from './ui';
import { useCopilotChat } from '../hooks/useCopilotChat';
import { QUICK_PROMPTS, buildRouteContext } from '../lib/copilot';

function Bubble({ message }) {
  const user = message.role === 'user';
  const tone = user
    ? 'self-end rounded-br-sm bg-cyan-400 text-slate-950'
    : message.error
      ? 'self-start rounded-bl-sm border border-rose-400/50 bg-slate-800/80 text-rose-200'
      : 'self-start rounded-bl-sm border border-slate-700 bg-slate-800/80 text-slate-100';
  return (
    <div className={`flex max-w-[85%] flex-col gap-1 ${user ? 'self-end' : 'self-start'}`}>
      <div className={`whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm leading-relaxed ${tone}`}>
        {message.content}
      </div>
      {message.source === 'local' && (
        <span className="px-1 text-xs text-slate-400">Demo reply · /api/chat not reachable</span>
      )}
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="self-start rounded-xl rounded-bl-sm border border-slate-700 bg-slate-800/80 px-3 py-3">
      <span className="sr-only">Copilot is typing</span>
      <span className="flex gap-1" aria-hidden="true">
        {[0, 150, 300].map((d) => (
          <span
            key={d}
            className="size-1.5 rounded-full bg-cyan-300 motion-safe:animate-bounce"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </span>
    </div>
  );
}

/**
 * Floating AI Voyage Copilot, bottom-right. Reads the active route from `planner` on every send.
 * Conversation survives minimising because this component (and its hook) stays mounted.
 */
export default function CopilotChat({ planner }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const panelId = useId();
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const logRef = useRef(null);
  const wasOpen = useRef(false);

  const plannerRef = useRef(planner);
  plannerRef.current = planner;
  const getContext = useCallback(() => buildRouteContext(plannerRef.current), []);
  const { messages, typing, online, sendMessage } = useCopilotChat(getContext);

  const contextLabel = useMemo(() => {
    const ctx = buildRouteContext(planner);
    return ctx.hasRoute ? `${ctx.origin} → ${ctx.destination} · ${ctx.profile}` : 'No route planned yet';
  }, [planner]);

  // Focus management: into the input on open, back to the launcher on minimise.
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (wasOpen.current) launcherRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing, open]);

  const submit = (e) => {
    e.preventDefault();
    if (!draft.trim() || typing) return;
    sendMessage(draft);
    setDraft('');
  };

  if (!open) {
    return (
      <button
        ref={launcherRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open AI Voyage Copilot"
        aria-expanded="false"
        aria-controls={panelId}
        className="absolute bottom-4 right-4 z-20 grid size-14 place-items-center rounded-2xl border border-cyan-400/40 bg-slate-900/90 text-cyan-300 shadow-2xl shadow-black/50 backdrop-blur-md transition-colors hover:border-cyan-300 hover:bg-slate-800"
      >
        <Sparkles className="size-6" aria-hidden="true" />
        <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-slate-900 bg-emerald-400" aria-hidden="true" />
      </button>
    );
  }

  return (
    <section
      id={panelId}
      role="dialog"
      aria-label="AI Voyage Copilot"
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      className={`${PANEL} absolute bottom-4 right-4 z-20 flex h-[min(34rem,calc(100dvh-2rem))] w-[calc(100vw-2rem)] flex-col overflow-hidden sm:w-[400px]`}
    >
      <header className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cyan-400/10 text-cyan-300">
          <Sparkles className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold tracking-wide text-slate-50">AI Voyage Copilot</h2>
          <p className="flex items-center gap-1.5 text-xs text-slate-400">
            <span className={`size-2 rounded-full ${online ? 'bg-emerald-400' : 'bg-amber-400'}`} aria-hidden="true" />
            {online ? 'Online' : 'Demo mode'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Minimize copilot"
          title="Minimize copilot"
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-700 text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
        >
          <Minus className="size-5" aria-hidden="true" />
        </button>
      </header>

      <p className="truncate border-b border-slate-800 bg-slate-950/40 px-4 py-1.5 font-mono text-xs text-slate-400">
        Context: <span className="text-slate-200">{contextLabel}</span>
      </p>

      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Conversation"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-3"
      >
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
        {typing && <TypingIndicator />}
      </div>

      <div className="flex flex-wrap gap-2 px-4 pb-2 pt-1">
        {QUICK_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={typing}
            onClick={() => sendMessage(p)}
            className="h-10 rounded-lg border border-slate-700 bg-slate-950/70 px-3 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {p}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="flex gap-2 border-t border-slate-800 p-3">
        <label htmlFor={`${panelId}-input`} className="sr-only">
          Message the copilot
        </label>
        <input
          ref={inputRef}
          id={`${panelId}-input`}
          type="text"
          name="message"
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask about this route…"
          className="h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 text-sm text-slate-100 placeholder:text-slate-400 transition-colors hover:border-slate-500"
        />
        <button
          type="submit"
          disabled={!draft.trim() || typing}
          aria-label="Send message"
          className="grid size-11 shrink-0 place-items-center rounded-lg bg-cyan-400 text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="size-5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
