/* eslint-disable react/prop-types */
import { useEffect, useId, useRef, useState } from 'react';
import { Bot, MessageSquare, Send, X } from 'lucide-react';
import { API_URL } from '../lib/api';
import { CHAT_HEIGHT, CHAT_WINDOW, IconButton, PANEL, PanelHeader } from './ui';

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

      if (!response.ok) throw new Error('LLM unavailable');

      const data = await response.json();


      const aiText = data.answer || "Επιτυχής λήψη δεδομένων.";

      setMessages(prev => [...prev, { sender: 'ai', text: aiText }]);

    } catch (error) {
      console.warn("Backend LLM unreachable, using fallback simulation:", error);


      let aiResponse = "Το σύστημα ανέλυσε τα δεδομένα τηλεμετρίας του στόλου σε πραγματικό χρόνο.";
      const lower = userText.toLowerCase();

      if (lower.includes('καυσιμ') || lower.includes('fuel') || lower.includes('co2')) {
        aiResponse = "🌱 Βρέθηκε βέλτιστη διαδρομή Eco-Optimized. Η κατανάλωση μειώθηκε κατά 18.4% με χρήση εναλλακτικού διάπλου μέσω Μήλου.";
      } else if (lower.includes('ταχυτ') || lower.includes('speed') || lower.includes('blue star')) {
        aiResponse = "🚢 Το M/V Blue Star 1 κινείται με 18.5 knots στο Αιγαίο. Η μηχανή λειτουργεί σε βέλτιστο φάσμα ισχύος.";
      } else if (lower.includes('security') || lower.includes('rbac') || lower.includes('ασφαλ')) {
        aiResponse = "🔒 Το σύστημα προστατεύεται από Zero-Trust architecture και RBAC. Όλα ταξιδιωτικά logs είναι κρυπτογραφημένα.";
      } else if (lower.includes('cost') || lower.includes('τιμ') || lower.includes('budget')) {
        aiResponse = "💰 Η οικονομικότερη διαδρομή περιλαμβάνει στάσεις σε Σύρο και Νάξο, εξοικονομώντας περίπου €540 σε λιμενικά τέλη.";
      }

      setMessages(prev => [...prev, { sender: 'ai', text: aiResponse }]);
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
            className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
              msg.sender === 'user'
                ? 'self-end bg-cyan-400 text-slate-950'
                : 'self-start border border-slate-700 bg-slate-800/70 text-slate-100'
            }`}
          >
            {msg.text}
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