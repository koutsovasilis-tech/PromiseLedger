import React, { useState } from 'react';

export default function SupplierCatalog() {
  const [suppliers] = useState([
    { id: 1, name: 'Aegean Bunkers Ltd', product: 'VLSFO Fuel (per ton)', price: '€580.50', email: 'sales@aegeanbunkers.gr', phone: '+30 210 5550192' },
    { id: 2, name: 'Piraeus Marine Lubricants', product: 'Engine Oil SAE 40', price: '€1,250.00', email: 'orders@piraeuslubs.com', phone: '+30 210 4298100' },
    { id: 3, name: 'Hellas Maritime Spares', product: 'Navigation Radar Module', price: '€4,300.00', email: 'support@hellasspares.gr', '+30 210 3467890': '+30 210 3467890' }
  ]);

  return (
    <div style={{ 
      background: '#0f172a', 
      borderRadius: '16px', 
      padding: '20px', 
      boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
      border: '1px solid #1e293b',
      color: '#fff',
      marginTop: '25px'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>📦</span> Verified Maritime Suppliers Catalog & Pricing
        </h3>
        <span style={{ fontSize: '12px', background: '#064e3b', color: '#34d399', padding: '4px 10px', borderRadius: '6px' }}>
          Live Market Rates
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '15px' }}>
        {suppliers.map(sup => (
          <div key={sup.id} style={{ 
            background: '#111827', 
            padding: '15px', 
            borderRadius: '12px', 
            border: '1px solid #334155',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#38bdf8' }}>{sup.name}</div>
              <div style={{ fontSize: '13px', color: '#cbd5e1', margin: '6px 0' }}>{sup.product}</div>
              <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#10b981' }}>{sup.price}</div>
            </div>
            
            <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #1f2937', fontSize: '11px', color: '#94a3b8' }}>
              <div>📧 Email: <span style={{ color: '#e2e8f0' }}>{sup.email}</span></div>
              <div>📞 Phone: <span style={{ color: '#e2e8f0' }}>{sup.phone}</span></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}