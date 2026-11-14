import React, { useState } from 'react';

export default function ChatComponent() {
  const [messages, setMessages] = useState([
    { sender: 'ai', text: 'Γεια σας! Είμαι ο Smart Maritime Operations Assistant. Πώς μπορώ να βοηθήσω με τα πλοία σήμερα;' }
  ]);
  const [input, setInput] = useState('');

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage = input;
    setMessages(prev => [...prev, { sender: 'user', text: userMessage }]);
    setInput('');

    try {
      const response = await fetch('http://localhost:8000/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMessage })
      });
      
      const data = await response.json();
      setMessages(prev => [...prev, { sender: 'ai', text: data.reply || 'Λήφθηκε απάντηση από το σύστημα.' }]);
    } catch (error) {
      setMessages(prev => [...prev, { sender: 'ai', text: 'Σφάλμα σύνδεσης με το backend (τοπική δοκιμή).' }]);
    }
  };

  return (
    <div style={{ 
      background: '#0f172a', 
      borderRadius: '16px', 
      padding: '20px', 
      height: '450px', 
      display: 'flex', 
      flexDirection: 'column',
      justifyContent: 'space-between',
      boxShadow: '0 10px 25px rgba(0, 0, 0, 0.2)',
      border: '1px solid #1e293b',
      color: '#fff'
    }}>
      {/* Περιοχήηνυμάτων με κύλιση */}
      <div style={{ flex: 1, overflowY: 'auto', marginBottom: '15px', paddingRight: '5px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {messages.map((msg, index) => (
          <div key={index} style={{ textAlign: msg.sender === 'user' ? 'right' : 'left' }}>
            <div style={{ 
              display: 'inline-block', 
              padding: '12px 16px', 
              borderRadius: '12px', 
              background: msg.sender === 'user' ? '#2563eb' : '#1e293b', 
              color: '#ffffff',
              maxWidth: '85%',
              fontSize: '14px',
              boxShadow: '0 2px 5px rgba(0,0,0,0.2)',
              textAlign: 'left',
              border: msg.sender === 'ai' ? '1px solid rgba(255,255,255,0.05)' : 'none'
            }}>
              {msg.text}
            </div>
          </div>
        ))}
      </div>

        {}
      <form onSubmit={sendMessage} style={{ display: 'flex', gap: '10px' }}>
        <input 
          type="text" 
          value={input} 
          onChange={(e) => setInput(e.target.value)} 
          placeholder="Ρωτήστε για διαδρομές, ταχύτητες, καύσιμα..." 
          style={{ 
            flex: 1, 
            padding: '12px 16px', 
            borderRadius: '10px', 
            background: '#111827',
            border: '1px solid #334155',
            color: '#ffffff',
            outline: 'none',
            fontSize: '14px'
          }}
        />
        <button type="submit" style={{ 
          padding: '12px 24px', 
          background: '#2563eb', 
          color: '#fff', 
          border: 'none', 
          borderRadius: '10px', 
          cursor: 'pointer',
          fontWeight: '600',
          fontSize: '14px'
        }}>
          Αποστολή
        </button>
      </form>
    </div>
  );
}