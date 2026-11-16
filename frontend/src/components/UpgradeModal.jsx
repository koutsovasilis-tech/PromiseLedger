import React from 'react';

export default function UpgradeModal({ isOpen, onClose, companyName, onConfirm }) {
  if (!isOpen) return null;

  return (
    <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, backdropFilter: 'blur(8px)', padding: '20px', boxSizing: 'border-box' }}>
      <div style={{ background: '#111827', padding: '40px', borderRadius: '20px', width: '100%', maxWidth: '650px', border: '1px solid #3b82f6', boxShadow: '0 25px 60px rgba(0,0,0,0.9)', boxSizing: 'border-box' }}>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h2 style={{ margin: 0, color: '#38bdf8', fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span>👑</span> Enterprise Premium Plan Upgrade
          </h2>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '22px', cursor: 'pointer' }}>✕</button>
        </div>
        
        <p style={{ color: '#9ca3af', fontSize: '14px', marginBottom: '25px', lineHeight: '1.5' }}>
          Unlock the ultimate maritime intelligence suite and enterprise-grade features for <b style={{ color: '#fff' }}>{companyName}</b>.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '25px' }}>
          <div style={{ background: '#1e293b', padding: '15px', borderRadius: '12px', border: '1px solid #334155' }}>
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#38bdf8', marginBottom: '4px' }}>✨ AI Route Optimization</div>
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>Powered by Qwen2.5 Engine for lightning-fast voyage planning.</div>
          </div>
          <div style={{ background: '#1e293b', padding: '15px', borderRadius: '12px', border: '1px solid #334155' }}>
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#34d399', marginBottom: '4px' }}>🌍 Satellite AIS & Weather</div>
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>Real-time vessel tracking and live meteorological feeds.</div>
          </div>
          <div style={{ background: '#1e293b', padding: '15px', borderRadius: '12px', border: '1px solid #334155' }}>
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#fbbf24', marginBottom: '4px' }}>🌱 Carbon Analytics</div>
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>Advanced emission reports and compliance forecasting.</div>
          </div>
          <div style={{ background: '#1e293b', padding: '15px', borderRadius: '12px', border: '1px solid #334155' }}>
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#a78bfa', marginBottom: '4px' }}>🔒 Zero-Trust Security</div>
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>RBAC enforcement and dedicated 24/7 priority support.</div>
          </div>
        </div>

        <div style={{ background: '#0f172a', padding: '15px', borderRadius: '12px', marginBottom: '25px', border: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '12px', color: '#94a3b8' }}>Secure Hackathon Checkout</div>
            <div style={{ fontSize: '14px', color: '#34d399', fontWeight: 'bold', marginTop: '2px' }}>•••• •••• •••• 4242 (Demo Card)</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#38bdf8' }}>$499 <span style={{ fontSize: '12px', color: '#94a3b8' }}>/ month</span></div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
          <button onClick={onClose} style={{ background: '#1f2937', color: '#94a3b8', border: 'none', padding: '12px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' }}>Cancel</button>
          <button onClick={onConfirm} style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '12px 24px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', fontSize: '14px', boxShadow: '0 4px 12px rgba(37,99,235,0.4)' }}>Confirm Subscription ($499/mo)</button>
        </div>
      </div>
    </div>
  );
}