import React from 'react';
import MapComponent from './components/MapComponent';
import ChatComponent from './components/ChatComponent';

export default function App() {
  return (
    <div style={{ 
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', 
      background: '#090d16', 
      minHeight: '100vh', 
      padding: '30px 20px',
      color: '#f8fafc'
    }}>
      <div style={{ maxWidth: '1300px', margin: '0 auto' }}>
        
        {/* Header Section */}
        <header style={{ 
          marginBottom: '25px', 
          background: '#111827', 
          padding: '20px 30px', 
          borderRadius: '16px', 
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          border: '1px solid #1f2937' 
        }}>
          <div>
            <h1 style={{ color: '#ffffff', margin: 0, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span>🚢</span> Smart Maritime Operations Assistant
            </h1>
          </div>
          <div style={{ background: '#064e3b', color: '#34d399', padding: '6px 14px', borderRadius: '20px', fontSize: '12px', fontWeight: 'bold', border: '1px solid #059669' }}>
            ● System Online
          </div>
        </header>

        {}
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: '25px' }}>
          <div>
            <h2 style={{ fontSize: '16px', color: '#94a3b8', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>🗺️</span> Live Maritime Radar
            </h2>
            <MapComponent />
          </div>
          <div>
            <h2 style={{ fontSize: '16px', color: '#94a3b8', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>💬</span> AI Assistant Hub
            </h2>
            <ChatComponent />
          </div>
        </div>

      </div>
    </div>
  );
}