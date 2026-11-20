/* eslint-disable react/prop-types */
import { useEffect, useId, useRef, useState } from 'react';
import { Bot, ChevronRight, MessageSquare, Send, X } from 'lucide-react';
import { API_URL } from '../lib/api';
import { CHAT_HEIGHT, CHAT_WINDOW, IconButton, PANEL, PanelHeader } from './ui';

const LLM_UNAVAILABLE = 'LLM service unavailable or timed out. Please check Ollama status and retry.';

const formatCell = (v) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Collapsible grounding drawer: the exact SQL that was executed and the rows it returned. */
function SqlDrawer({ sql, rows, rowCount }) {
  const columns = rows.length ? Object.keys(rows[0]) : [];
  return (
    <details className="group mt-3 rounded-lg border border-slate-700 bg-slate-950/60 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 font-semibold text-cyan-300 hover:text-cyan-200 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
        View SQL &amp; Rows ({rowCount})
      </summary>
      <div className="space-y-3 border-t border-slate-800 p-3">
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-900 p-2 font-mono text-[11px] leading-relaxed text-slate-200">
          {sql}
        </pre>
        {rows.length > 0 ? (
          <div className="max-h-48 overflow-auto rounded-md border border-slate-800">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="sticky top-0 bg-slate-900 text-slate-300">
                <tr>
                  {columns.map((c) => (
                    <th key={c} scope="col" className="whitespace-nowrap px-2 py-1 font-semibold">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {rows.map((row, i) => (
                  <tr key={i} className="border-t border-slate-800">
                    {columns.map((c) => (
                      <td key={c} className="whitespace-nowrap px-2 py-1">{formatCell(row[c])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-slate-400">The query returned no rows.</p>
        )}
      </div>
    </details>
  );
}

/**
 * AI Operations Hub. A launcher in the bottom-right corner opens a window that grows upward from that corner, so it never
 * reaches the middle of the map. `open` / `onOpen` / `onClose` come from App; the conversation lives here and survives
 * closing and re-opening the window (it is hidden, not unmounted).
 */
export default function ChatComponent({ open, onOpen, onClose, id }) {
  const [messages, setMessages] = useState([
    { sender: 'ai', text: 'Γεια σας! Είμαι ο Smart Maritime Operations Assistant (Qwen2.5 Engine). Πώς μπορώ να βοηθήσω με τα πλοία, τα καύσιμα ή τις οικολογικές διαδρομές σήμερα;' }
  ]);
  const [input, setInput] = useState('');
  const inputId = useId();
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const wasOpen = useRef(false);

  // Keep the newest message in view, and put the cursor in the box whenever the window opens.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, open]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (wasOpen.current) launcherRef.current?.focus(); // hand focus back to the launcher on close
    wasOpen.current = open;
  }, [open]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userText = input;
    setMessages(prev => [...prev, { sender: 'user', text: userText }]);
    setInput('');

    try {
      const response = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: userText })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();

      setMessages(prev => [...prev, {
        sender: 'ai',
        text: data.answer || 'The assistant returned an empty response.',
        sql: data.sql || null,
        rows: Array.isArray(data.rows) ? data.rows : [],
        rowCount: data.row_count ?? (Array.isArray(data.rows) ? data.rows.length : 0),
      }]);
    } catch (error) {
      console.warn('Chat request failed:', error);
      setMessages(prev => [...prev, { sender: 'ai', text: LLM_UNAVAILABLE, error: true }]);
    }
  };

  return (
    <>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          aria-label="Open AI chat"
          title="AI chat"
          aria-expanded={false}
          aria-controls={id}
          onClick={onOpen}
          className={`${PANEL} absolute bottom-6 right-6 z-20 grid size-12 place-items-center text-cyan-300 transition-colors hover:border-slate-500 hover:bg-slate-800`}
        >
          <MessageSquare className="size-5" aria-hidden="true" />
        </button>
      )}

    <section
      id={id}
      aria-label="AI Operations Hub"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className={`${PANEL} ${CHAT_WINDOW} ${CHAT_HEIGHT} ${open ? 'flex' : 'hidden'}`}
    >
      <PanelHeader icon={Bot} title="AI Operations Hub" subtitle="Routes · fuel · speed · cost">
        <IconButton label="Close AI chat" onClick={onClose}>
          <X className="size-5" aria-hidden="true" />
        </IconButton>
      </PanelHeader>

      {/* Messages */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Conversation"
        className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-5"
      >
        {messages.map((msg, index) => (
          <div
            key={index}
            className={`max-w-[92%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
              msg.sender === 'user'
                ? 'self-end bg-cyan-400 text-slate-950'
                : msg.error
                  ? 'self-start border border-red-400/50 bg-red-950/40 text-red-100'
                  : 'self-start border border-slate-700 bg-slate-800/70 text-slate-100'
            }`}
          >
            {msg.text}
            {msg.sender === 'ai' && !msg.error && msg.sql && (
              <SqlDrawer sql={msg.sql} rows={msg.rows ?? []} rowCount={msg.rowCount ?? 0} />
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <form onSubmit={handleSend} className="flex gap-3 border-t border-slate-800 p-5">
        <label htmlFor={inputId} className="sr-only">Ask the assistant</label>
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          autoComplete="off"
          placeholder="Ρωτήστε για διαδρομές, καύσιμα, ταχύτητες…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-950/80 px-3 text-sm text-slate-100 transition-colors placeholder:text-slate-400 hover:border-slate-500"
        />
        <button
          type="submit"
          className="flex h-11 shrink-0 items-center gap-2 rounded-lg bg-cyan-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300"
        >
          <Send className="size-4" aria-hidden="true" />
          Αποστολή
        </button>
      </form>
    </section>
    </>
  );
}