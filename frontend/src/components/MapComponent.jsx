import React, { useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});
L.Marker.prototype.options.icon = DefaultIcon;

export default function MapComponent() {
  const [activeFilter, setActiveFilter] = useState('eco'); // 'eco' | 'fast' | 'cost'

  const routeData = {
    eco: { 
      title: '🌱 Eco-Optimized Route (Min Fuel)', 
      route: 'Piraeus ➔ Milos Sea Lane ➔ Heraklion', 
      time: '14h 30m', 
      fuel: '11.2 Tons CO2', 
      cost: '€4,200',
      coords: [
        [37.9430, 23.6464], // Πειραιάς
        [37.5500, 23.8500], // Ανατολικά από Αίγινα / Σούνιο 
        [36.7240, 24.4442], // Μήλος
        [36.0000, 24.8000], // Ανοιχτό Κρητικό Πέλαγος
        [35.3387, 25.1442]  // Ηράκλειο
      ],
      color: '#34d399' 
    },
    fast: { 
      title: '⚡ Fastest Express Route', 
      route: 'Piraeus ➔ Central Aegean Channel ➔ Rhodes', 
      time: '9h 15m', 
      fuel: '24.8 Tons CO2', 
      cost: '€8,900',
      coords: [
        [37.9430, 23.6464], // Πειραιάς
        [37.6000, 24.5000], // Σαρωνικός / ανοιχτά
        [37.1000, 25.8000], // Κεντρικό Αιγαίο
        [36.4401, 28.2225]  // Ρόδος
      ],
      color: '#60a5fa' 
    },
    cost: { 
      title: '💰 Lowest Financial Cost Route', 
      route: 'Piraeus ➔ Syros ➔ Naxos ➔ Santorini', 
      time: '16h 00m', 
      fuel: '13.5 Tons CO2', 
      cost: '€3,650',
      coords: [
        [37.9430, 23.6464], // Πειραιάς
        [37.6000, 24.3000], // Θαλάσσιο πέρασμα Κέας
        [37.4415, 24.9458], // Σύρος
        [37.1000, 25.3833], // Νάξος
        [36.3932, 25.4615]  // Σαντορίνη
      ],
      color: '#fbbf24' 
    }
  };

  const ships = [
    { id: 1, name: 'M/V Blue Star 1', lat: 37.9430, lon: 23.6464, speed: '18.5 knots', status: 'On Course', fuel: '12.4 t/day' },
    { id: 2, name: 'LNG Athena', lat: 36.4401, lon: 28.2225, speed: '14.2 knots', status: 'Optimizing', fuel: '18.1 t/day' },
    { id: 3, name: 'Bulk Carrier Zeus', lat: 37.4415, lon: 24.9458, speed: '11.0 knots', status: 'Approaching', fuel: '14.0 t/day' },
  ];

  const [selectedShip, setSelectedShip] = useState(ships[0]);
  const currentRoute = routeData[activeFilter];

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
      position: 'relative',
      overflow: 'hidden'
    }}>
      {/* Header & Routing Filters */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', zIndex: 5 }}>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ width: '8px', height: '8px', background: '#10b981', borderRadius: '50%', display: 'inline-block', boxShadow: '0 0 8px #10b981' }}></span>
            Live Geographic Sea Radar & Routing
          </h3>
          <span style={{ fontSize: '12px', background: 'rgba(255,255,255,0.1)', padding: '4px 10px', borderRadius: '6px', color: '#94a3b8' }}>
            Aegean Sea Sector
          </span>
        </div>

        {/* Filter Buttons */}
        <div style={{ display: 'flex', gap: '8px', zIndex: 10, position: 'relative', marginBottom: '10px' }}>
          <button 
            onClick={() => setActiveFilter('eco')}
            style={{ 
              background: activeFilter === 'eco' ? '#064e3b' : '#1e293b', 
              color: activeFilter === 'eco' ? '#34d399' : '#94a3b8', 
              border: `1px solid ${activeFilter === 'eco' ? '#059669' : '#334155'}`, 
              padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold' 
            }}>
            🌱 Eco-Friendly
          </button>
          <button 
            onClick={() => setActiveFilter('fast')}
            style={{ 
              background: activeFilter === 'fast' ? '#1e3a8a' : '#1e293b', 
              color: activeFilter === 'fast' ? '#60a5fa' : '#94a3b8', 
              border: `1px solid ${activeFilter === 'fast' ? '#2563eb' : '#334155'}`, 
              padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold' 
            }}>
            ⚡ Fastest Route
          </button>
          <button 
            onClick={() => setActiveFilter('cost')}
            style={{ 
              background: activeFilter === 'cost' ? '#78350f' : '#1e293b', 
              color: activeFilter === 'cost' ? '#fbbf24' : '#94a3b8', 
              border: `1px solid ${activeFilter === 'cost' ? '#d97706' : '#334155'}`, 
              padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold' 
            }}>
            💰 Lowest Cost
          </button>
        </div>
      </div>

      {/* Live Route Navigation Banner */}
      <div style={{ background: '#111827', padding: '10px 14px', borderRadius: '8px', border: '1px solid #334155', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', zIndex: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#38bdf8', fontWeight: 'bold' }}>
          <span>📍 {currentRoute.route}</span>
          <span>⏱️ {currentRoute.time}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8', fontSize: '11px' }}>
          <span>Fuel/CO2: <b style={{ color: '#34d399' }}>{currentRoute.fuel}</b></span>
          <span>Est. Cost: <b style={{ color: '#fbbf24' }}>{currentRoute.cost}</b></span>
        </div>
      </div>

      {/* Real Map Container */}
      <div style={{ 
        position: 'relative', 
        flex: 1, 
        margin: '10px 0',
        borderRadius: '12px',
        overflow: 'hidden',
        border: '1px solid #334155',
        zIndex: 1
      }}>
        <MapContainer 
          center={[37.5, 24.5]} 
          zoom={7} 
          style={{ 
            width: '100%', 
            height: '100%', 
            background: '#0b0f19',
            filter: 'invert(100%) hue-rotate(180deg) brightness(90%) contrast(90%)' 
          }}
          scrollWheelZoom={true}
        >
          <TileLayer
            attribution='&copy; OpenStreetMap contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <Polyline 
            positions={currentRoute.coords} 
            color={currentRoute.color} 
            weight={4} 
            opacity={0.85} 
            dashArray="6, 6" 
          />

          {ships.map((ship) => (
            <Marker 
              key={ship.id} 
              position={[ship.lat, ship.lon]}
              eventHandlers={{
                click: () => setSelectedShip(ship),
              }}
            >
              <Popup>
                <div style={{ color: '#0f172a', fontWeight: 'bold' }}>
                  🚢 {ship.name} <br/>
                  <span style={{ fontWeight: 'normal', fontSize: '12px' }}>
                    Speed: {ship.speed} <br/>
                    Status: {ship.status}
                  </span>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {/* Bottom Info Card */}
      <div style={{ 
        background: 'rgba(30, 41, 59, 0.85)', 
        padding: '10px 14px', 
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
          <div style={{ fontSize: '11px', color: '#34d399' }}>Fuel: {selectedShip.fuel} | Pos: {selectedShip.lat}° N, {selectedShip.lon}° E</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '12px', fontWeight: '600', color: '#10b981' }}>{selectedShip.speed}</div>
          <div style={{ fontSize: '11px', color: '#f59e0b' }}>{selectedShip.status}</div>
        </div>
      </div>
    </div>
  );
}