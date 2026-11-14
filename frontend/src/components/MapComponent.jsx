import React, { useState } from 'react';

export default function MapComponent() {
  const [ships, setShips] = useState([
    { id: 1, name: 'M/V Blue Star 1', lat: '37.98° N', lon: '23.72° E', speed: '18.5 knots', status: 'On Course', top: '40%', left: '45%' },
    { id: 2, name: 'LNG Athena', lat: '36.45° N', lon: '25.46° E', speed: '14.2 knots', status: 'Optimizing Speed', top: '65%', left: '70%' },
    { id: 3, name: 'Bulk Carrier Zeus', lat: '38.25° N', lon: '21.73° E', speed: '11.0 knots', status: 'Port Approach', top: '30%', left: '25%' },
  ]);

  const [selectedShip, setSelectedShip] = useState(ships[0]);
  const [zoomLevel, setZoomLevel] = useState(1);

  const handleZoomIn = () => {
    setZoomLevel(prev => Math.min(prev + 0.2, 1.8));
  };

  const handleZoomOut = () => {
    setZoomLevel(prev => Math.max(prev - 0.2, 0.8));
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
      boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
      border: '1px solid #1e293b',
      color: '#fff',
      position: 'relative',
      overflow: 'hidden',
      perspective: '1000px'
    }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 5 }}>
        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '8px', height: '8px', background: '#10b981', borderRadius: '50%', display: 'inline-block', boxShadow: '0 0 8px #10b981' }}></span>
          3D Live Fleet Radar
        </h3>
        <span style={{ fontSize: '12px', background: 'rgba(255,255,255,0.1)', padding: '4px 10px', borderRadius: '6px', color: '#94a3b8' }}>
          Aegean Sea Sector
        </span>
      </div>

      {}
      <div style={{
        position: 'absolute',
        top: '70px',
        right: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        zIndex: 10
      }}>
        <button onClick={handleZoomIn} style={{
          width: '32px', height: '32px', background: '#1e293b', color: '#fff',
          border: '1px solid #334155', borderRadius: '8px', cursor: 'pointer',
          fontWeight: 'bold', fontSize: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 10px rgba(0,0,0,0.3)', transition: 'background 0.2s'
        }}>+</button>
        <button onClick={handleZoomOut} style={{
          width: '32px', height: '32px', background: '#1e293b', color: '#fff',
          border: '1px solid #334155', borderRadius: '8px', cursor: 'pointer',
          fontWeight: 'bold', fontSize: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 10px rgba(0,0,0,0.3)', transition: 'background 0.2s'
        }}>-</button>
      </div>

      {}
      <div style={{ 
        position: 'relative', 
        flex: 1, 
        margin: '15px 0',
        transformStyle: 'preserve-3d',
        transform: 'rotateX(15deg)',
        transition: 'transform 0.3s ease'
      }}>
        <div style={{
          position: 'absolute',
          top: '50%', left: '50%',
          transform: `translate(-50%, -50%) scale(${zoomLevel})`,
          width: '280px', height: '280px',
          border: '1px dashed rgba(56, 189, 248, 0.3)',
          borderRadius: '50%',
          pointerEvents: 'none',
          boxShadow: 'inset 0 0 20px rgba(56, 189, 248, 0.1)',
          transition: 'transform 0.3s ease'
        }} />
        <div style={{
          position: 'absolute',
          top: '50%', left: '50%',
          transform: `translate(-50%, -50%) scale(${zoomLevel})`,
          width: '150px', height: '150px',
          border: '1px dashed rgba(56, 189, 248, 0.2)',
          borderRadius: '50%',
          pointerEvents: 'none',
          transition: 'transform 0.3s ease'
        }} />

        {ships.map((ship) => (
          <div 
            key={ship.id}
            onClick={() => setSelectedShip(ship)}
            style={{
              position: 'absolute',
              top: ship.top,
              left: ship.left,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: selectedShip.id === ship.id ? 'rgba(37, 99, 235, 0.9)' : 'rgba(15, 23, 42, 0.9)',
              border: `1px solid ${selectedShip.id === ship.id ? '#60a5fa' : 'rgba(255,255,255,0.2)'}`,
              padding: '6px 12px',
              borderRadius: '20px',
              transform: `scale(${zoomLevel}) translateZ(20px)`,
              transition: 'all 0.2s ease',
              boxShadow: '0 8px 20px rgba(0,0,0,0.5)',
              zIndex: 4
            }}
          >
            <span style={{ fontSize: '14px' }}>🚢</span>
            <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#fff' }}>{ship.name}</span>
          </div>
        ))}
      </div>

      {/* Κάτω Κάρτα Πληροφοριών */}
      <div style={{ 
        background: 'rgba(30, 41, 59, 0.85)', 
        padding: '12px 16px', 
        borderRadius: '10px', 
        display: 'flex', 
        justifyContent: 'space-between',
        alignItems: 'center',
        border: '1px solid rgba(255,255,255,0.08)',
        zIndex: 5,
        backdropFilter: 'blur(5px)'
      }}>
        <div>
          <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#38bdf8' }}>{selectedShip.name}</div>
          <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>Pos: {selectedShip.lat}, {selectedShip.lon}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '12px', fontWeight: '600', color: '#10b981' }}>{selectedShip.speed}</div>
          <div style={{ fontSize: '11px', color: '#f59e0b' }}>{selectedShip.status}</div>
        </div>
      </div>
    </div>
  );
}