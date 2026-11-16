import React, { useState } from 'react';

const API_URL = 'http://localhost:8000';
const DEMO_FALLBACK = false;

function simulate(userText) {
  let aiResponse = "Το σύστημα ανέλυσε τα δεδομένα τηλεμετρίας του στόλου σε πραγματικό χρόνο.";
  const lower = userText.toLowerCase();
  if (lower.includes('καυσιμ') || lower.includes('fuel') || lower.includes('co2')) {
    aiResponse = "Βρέθηκε βέλτιστη διαδρομή Eco-Optimized. Η κατανάλωση μειώθηκε κατά 18.4% με χρήση εναλλακτικού διάπλου μέσω Μήλου.";
  } else if (lower.includes('ταχυτ') || lower.includes('speed') || lower.includes('blue star')) {
    aiResponse = "Το M/V Blue Star 1 κινείται με 18.5 knots στο Αιγαίο. Η μηχανή λειτουργεί σε βέλτιστο φάσμα ισχύος.";
  } else if (lower.includes('cost') || lower.includes('τιμ') || lower.includes('budget')) {
    aiResponse = "Η οικονομικότερη διαδρομή περιλαμβάνει στάσεις σε Σύρο και Νάξο, εξοικονομώντας περίπου €540 σε λιμενικά τέλη.";
  }
  return aiResponse;
}

const cellStyle = { border: '1px solid #334155', padding: '2px 6px' };

function Evidence({ sql, rows }) {
  return (
    <details style={{ marginTop: '8px', fontSize: '11px', color: '#94a3b8' }}>
      <summary style={{ cursor: 'pointer' }}>Δεδομένα που στηρίζουν την απάντηση ({rows ? rows.length : 0} γραμμές)</summary>
      <pre style={{ overflowX: 'auto', whiteSpace: 'pre-wrap' }}>{sql}</pre>
      {rows && rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {Object.keys(rows[0]).map((k) => (
                  <th key={k} style={cellStyle}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 10).map((row, ri) => (
                <tr key={ri}>
                  {Object.values(row).map((v, vi) => (
                    <td key={vi} style={cellStyle}>{String(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

export default function ChatComponent() {
  const [messages, setMessages] = useState([
    { sender: 'ai', text: 'Γεια σας! Είμαι ο Smart Maritime Operations Assistant (Qwen2.5 Engine). Πώς μπορώ να βοηθήσω με τα πλοία, τα καύσιμα ή τις οικολογικές διαδρομές σήμερα;' }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSend = async (e) => {
    e.preventDefault();
    const userText = input.trim();
    if (!userText || loading) return;

    setMessages(prev => [...prev, { sender: 'user', text: userText }]);
    setInput('');
    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: userText })
      });

      if (!response.ok) {
        throw new Error(
          response.status === 503
            ? 'Το μοντέλο δεν είναι ακόμα έτοιμο. Δοκίμασε ξανά σε λίγο.'
            : `Σφάλμα από το API (${response.status}).`
        );
      }

      const data = await response.json();
      setMessages(prev => [...prev, {
        sender: 'ai',
        text: data.answer || 'Το μοντέλο δεν επέστρεψε απάντηση.',
        sql: data.sql,
        rows: data.rows
      }]);
    } catch (error) {
      const text = error instanceof TypeError
        ? `Δεν μπορώ να φτάσω στο API (${API_URL}). Τρέχει;`
        : error.message;
      const next = [{ sender: 'ai', text, error: true }];
      if (DEMO_FALLBACK) next.push({ sender: 'ai', text: simulate(userText), simulated: true });
      setMessages(prev => [...prev, ...next]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      background: '#0f172a',
      borderRadius: '16px',
      padding: '20px',
      height: '520px',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5)',
      border: '1px solid #1e293b',
      color: '#fff',
      boxSizing: 'border-box'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '15px', borderBottom: '1px solid #1e293b', paddingBottom: '10px' }}>
        <span style={{ fontSize: '18px' }}>🤖</span>
        <div>
          <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 'bold', color: '#38bdf8' }}>AI Operations Hub</h3>
          <span style={{ fontSize: '10px', color: '#34d399' }}>● Online & Ready</span>
        </div>
      </div>

      <div style={{
        flex: 1,
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        paddingRight: '5px',
        marginBottom: '15px'
      }}>
        {messages.map((msg, index) => (
          <div key={index} style={{
            alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
            background: msg.sender === 'user' ? '#2563eb' : '#1e293b',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: '12px',
            maxWidth: '85%',
            fontSize: '12px',
            lineHeight: '1.4',
            border: msg.error ? '1px solid #dc2626' : (msg.sender === 'ai' ? '1px solid #334155' : 'none')
          }}>
            {msg.simulated && (
              <div style={{ fontSize: '10px', color: '#fbbf24', marginBottom: '4px' }}>
                ΠΡΟΣΟΜΟΙΩΣΗ: όχι πραγματικά δεδομένα
              </div>
            )}
            <div style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</div>
            {msg.sql && <Evidence sql={msg.sql} rows={msg.rows} />}
          </div>
        ))}
        {loading && <div style={{ fontSize: '11px', color: '#94a3b8' }}>Σκέφτομαι… (η πρώτη απάντηση μπορεί να αργήσει)</div>}
      </div>

      <form onSubmit={handleSend} style={{ display: 'flex', gap: '8px' }}>
        <input
          type="text"
          placeholder="Ρωτήστε για διαδρομές, καύσιμα, ταχύτητες..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          style={{
            flex: 1,
            background: '#111827',
            border: '1px solid #334155',
            borderRadius: '8px',
            padding: '10px 12px',
            color: '#fff',
            fontSize: '12px',
            outline: 'none'
          }}
        />
        <button type="submit" disabled={loading} style={{
          background: '#2563eb',
          color: '#fff',
          border: 'none',
          padding: '10px 16px',
          borderRadius: '8px',
          fontSize: '12px',
          fontWeight: 'bold',
          cursor: 'pointer'
        }}>
          Αποστολή
        </button>
      </form>
    </div>
  );
}
