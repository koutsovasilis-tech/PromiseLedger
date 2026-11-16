import React from 'react';

export default function LoginView({ 
  email, setEmail, 
  password, setPassword, 
  companyName, setCompanyName, 
  isRegistering, setIsRegistering, 
  onLogin, dummyLogins 
}) {
  return (
    <div style={{ 
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', 
      background: '#090d16', minHeight: '100vh', width: '100vw',
      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f8fafc', margin: 0, boxSizing: 'border-box'
    }}>
      <div style={{ background: '#111827', padding: '40px', borderRadius: '16px', boxShadow: '0 20px 40px rgba(0,0,0,0.6)', width: '100%', maxWidth: '420px', border: '1px solid #1f2937' }}>
        <div style={{ textAlign: 'center', marginBottom: '25px' }}>
          <span style={{ fontSize: '40px' }}>🚢</span>
          <h2 style={{ margin: '10px 0 5px 0', color: '#fff', fontSize: '20px' }}>Smart Maritime Portal</h2>
          <p style={{ color: '#9ca3af', fontSize: '13px' }}>Netcompany Hackathon - Challenge 2</p>
        </div>

        <form onSubmit={onLogin} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
          {isRegistering && (
            <div>
              <label style={{ fontSize: '12px', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>Company Name</label>
              <input 
                type="text" 
                placeholder="e.g. Aegean Shipping S.A." 
                value={companyName} 
                onChange={(e) => setCompanyName(e.target.value)} 
                style={{ width: '100%', padding: '12px', background: '#1e293b', border: '1px solid #334155', borderRadius: '8px', color: '#fff', outline: 'none', boxSizing: 'border-box' }} 
              />
            </div>
          )}
          <div>
            <label style={{ fontSize: '12px', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>Email Address</label>
            <input 
              type="email" 
              required 
              placeholder="name@company.com" 
              value={email} 
              onChange={(e) => setEmail(e.target.value)} 
              style={{ width: '100%', padding: '12px', background: '#1e293b', border: '1px solid #334155', borderRadius: '8px', color: '#fff', outline: 'none', boxSizing: 'border-box' }} 
            />
          </div>
          <div>
            <label style={{ fontSize: '12px', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>Password</label>
            <input 
              type="password" 
              required 
              placeholder="••••••••" 
              value={password} 
              onChange={(e) => setPassword(e.target.value)} 
              style={{ width: '100%', padding: '12px', background: '#1e293b', border: '1px solid #334155', borderRadius: '8px', color: '#fff', outline: 'none', boxSizing: 'border-box' }} 
            />
          </div>
          <button type="submit" style={{ background: '#2563eb', color: '#fff', padding: '12px', borderRadius: '8px', border: 'none', fontWeight: 'bold', cursor: 'pointer', marginTop: '10px' }}>
            {isRegistering ? 'Create Free Account' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: '25px', borderTop: '1px solid #1f2937', paddingTop: '15px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '8px', textAlign: 'center' }}>⚡ Quick Demo Logins for Judges:</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {dummyLogins.map((d, i) => (
              <button key={i} type="button" onClick={() => { setEmail(d.email); setPassword(d.pass); }} style={{ background: '#1e293b', border: '1px solid #334155', color: '#38bdf8', padding: '6px 10px', borderRadius: '6px', fontSize: '11px', cursor: 'pointer', textAlign: 'left' }}>
                🏢 {d.company} ({d.email})
              </button>
            ))}
          </div>
        </div>
        <div style={{ textAlign: 'center', marginTop: '20px', fontSize: '13px', color: '#94a3b8' }}>
          {isRegistering ? 'Already have an account? ' : "Don't have an account? "}
          <span onClick={() => setIsRegistering(!isRegistering)} style={{ color: '#38bdf8', cursor: 'pointer', fontWeight: 'bold' }}>
            {isRegistering ? 'Sign In' : 'Register (Free Plan)'}
          </span>
        </div>
      </div>
    </div>
  );
}