import React, { useState, useEffect } from 'react';
import MapComponent from './components/MapComponent';
import ChatComponent from './components/ChatComponent';
import SupplierCatalog from './components/SupplierCatalog';
import UpgradeModal from './components/UpgradeModal';
import LoginModal from './components/LoginModal';
import PromisePanel from './components/PromisePanel';

export default function App() {
  const [user, setUser] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  useEffect(() => {
    const savedUser = localStorage.getItem('maritime_user');
    if (savedUser) {
      setUser(JSON.parse(savedUser));
    }
  }, []);

  const dummyLogins = [
    { email: 'bluestar@maritime.gr', pass: '1234', company: 'Blue Star Ferries', plan: 'Free Plan' },
    { email: 'lng.athena@energy.com', pass: '1234', company: 'LNG Athena Corp', plan: 'Enterprise Premium ($499/mo)' },
    { email: 'zeus.bulk@shipping.gr', pass: '1234', company: 'Zeus Bulk Carriers', plan: 'Free Plan' }
  ];

  const handleLogin = (e) => {
    e.preventDefault();
    const foundDummy = dummyLogins.find(d => d.email === email);
    const loggedUserData = {
      email: email,
      company: foundDummy ? foundDummy.company : (companyName || 'Independent Fleet'),
      plan: foundDummy ? foundDummy.plan : 'Free Plan'
    };
    setUser(loggedUserData);
    localStorage.setItem('maritime_user', JSON.stringify(loggedUserData));
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('maritime_user');
  };

  const confirmUpgrade = () => {
    const updatedUser = { ...user, plan: 'Enterprise Premium ($499/mo)' };
    setUser(updatedUser);
    localStorage.setItem('maritime_user', JSON.stringify(updatedUser));
    setShowUpgradeModal(false);
    alert('Συγχαρητήρια! Ο λογαριασμός σας αναβαθμίστηκε επιτυχώς σε Enterprise Premium.');
  };

  // Αν δεν έχει κάνει login, δείχνει το component LoginModal
  if (!user) {
    return (
      <LoginModal 
        email={email} setEmail={setEmail}
        password={password} setPassword={setPassword}
        companyName={companyName} setCompanyName={setCompanyName}
        isRegistering={isRegistering} setIsRegistering={setIsRegistering}
        onLogin={handleLogin} dummyLogins={dummyLogins}
      />
    );
  }

  // Κεντρικό Dashboard
  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', background: '#090d16', minHeight: '100vh', width: '100vw', padding: '25px 30px', color: '#f8fafc', position: 'relative', boxSizing: 'border-box' }}>
      
      {/* Modal Αναβάθμισης Premium */}
      <UpgradeModal 
        isOpen={showUpgradeModal} 
        onClose={() => setShowUpgradeModal(false)} 
        companyName={user.company} 
        onConfirm={confirmUpgrade} 
      />

      <div style={{ width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
        
        {/* Header */}
        <header style={{ marginBottom: '25px', background: '#111827', padding: '20px 30px', borderRadius: '16px', boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: '1px solid #1f2937', flexWrap: 'wrap', gap: '15px', boxSizing: 'border-box' }}>
          <div>
            <h1 style={{ color: '#ffffff', margin: 0, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span>🚢</span> Smart Maritime Operations Assistant
            </h1>
            <p style={{ color: '#9ca3af', margin: '6px 0 0 0', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span>Logged in as: <b style={{ color: '#38bdf8' }}>{user.company}</b> ({user.email})</span>
              <span style={{ background: user.plan.includes('Premium') ? 'rgba(59, 130, 246, 0.2)' : 'rgba(30, 41, 59, 0.5)', color: user.plan.includes('Premium') ? '#60a5fa' : '#94a3b8', padding: '2px 8px', borderRadius: '6px', fontSize: '11px', border: user.plan.includes('Premium') ? '1px solid #3b82f6' : '1px solid #334155', fontWeight: 'bold' }}>
                {user.plan.includes('Premium') ? '✨ Enterprise Premium Plan Active' : '📦 Free Tier Active'}
              </span>
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ background: user.plan.includes('Premium') ? 'linear-gradient(135deg, #1e3a8a, #3b82f6)' : '#1e293b', color: '#fff', padding: '8px 16px', borderRadius: '12px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '10px', border: '1px solid #334155' }}>
              <span>👑 Tier: <b>{user.plan}</b></span>
              {!user.plan.includes('Premium') && (
                <button onClick={() => setShowUpgradeModal(true)} style={{ background: '#10b981', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold' }}>
                  Upgrade
                </button>
              )}
            </div>

            <div style={{ background: '#111827', border: '1px solid #059669', color: '#34d399', padding: '8px 12px', borderRadius: '12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>🔒</span> <span>Zero-Trust & RBAC</span>
            </div>

            <button onClick={handleLogout} style={{ background: '#7f1d1d', color: '#fca5a5', border: '1px solid #991b1b', padding: '8px 14px', borderRadius: '10px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>
              Log Out
            </button>
          </div>
        </header>

        {/* Main Grid:*/}
        <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 0.7fr', gap: '25px', boxSizing: 'border-box' }}>
          <div>
            <MapComponent />
          </div>
          <div>
            <h2 style={{ fontSize: '16px', color: '#94a3b8', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>💬</span> AI Assistant Hub
            </h2>
            <ChatComponent />
          </div>
        </div>

        <div style={{ marginTop: '25px' }}>
          <PromisePanel />
        </div>

        <SupplierCatalog />

      </div>
    </div>
  );
}
