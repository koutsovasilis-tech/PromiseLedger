import React, { useState, useEffect } from 'react';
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

const API_URL = 'http://localhost:8000';

const ROUTE = {
  label: 'Piraeus ➔ Santorini',
  distance_nm: 127,
  coords: [
    [37.9430, 23.6464], // Πειραιάς
    [37.6000, 24.3000], // Θαλάσσιο πέρασμα Κέας
    [37.4415, 24.9458], // Σύρος
    [37.1000, 25.3833], // Νάξος
    [36.3932, 25.4615]  // Σαντορίνη
  ]
};

const OPTION_META = {
  eco: { key: 'eco', color: '#34d399' },
  fast: { key: 'fast', color: '#60a5fa' },
  cost: { key: 'budget', color: '#fbbf24' }
};

function fmtDuration(hours) {
  let h = Math.floor(hours);
  let m = Math.round((hours - h) * 60);
  if (m === 60) {
    h += 1;
    m = 0;
  }
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export default function MapComponent() {
  const [activeFilter, setActiveFilter] = useState('eco'); // 'eco' | 'fast' | 'cost'

  const [vessels, setVessels] = useState([]);
  const [vesselId, setVesselId] = useState('');
  const [options, setOptions] = useState(null);
  const [assumptions, setAssumptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');

  useEffect(() => {
    fetch(`${API_URL}/vessels`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.data.length > 0) {
          setVessels(d.data);
          setVesselId(String(d.data[0].vessel_id));
        } else {
          setOptionsError('Δεν υπάρχουν πλοία στη βάση. Φορτώστε πρώτα τα δεδομένα (seed).');
        }
      })
      .catch(() => setOptionsError(`Δεν μπορώ να φτάσω στο API (${API_URL}). Τρέχει;`));
  }, []);

  useEffect(() => {
    if (!vesselId) return;
    setOptions(null);
    setOptionsError('');
    fetch(`${API_URL}/route-options`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vessel_id: Number(vesselId), distance_nm: ROUTE.distance_nm })
    })
      .then((r) => {
        if (!r.ok) throw new Error('bad status');
        return r.json();
      })
      .then((d) => {
        setOptions(Object.fromEntries(d.options.map((o) => [o.key, o])));
        setAssumptions(d.assumptions);
      })
      .catch(() => setOptionsError('Δεν ήταν δυνατός ο υπολογισμός των επιλογών διαδρομής.'));
  }, [vesselId]);

  const ships = [
    { id: 1, name: 'M/V Blue Star 1', lat: 37.9430, lon: 23.6464, speed: '18.5 knots', status: 'On Course', fuel: '12.4 t/day' },
    { id: 2, name: 'LNG Athena', lat: 36.4401, lon: 28.2225, speed: '14.2 knots', status: 'Optimizing', fuel: '18.1 t/day' },
    { id: 3, name: 'Bulk Carrier Zeus', lat: 37.4415, lon: 24.9458, speed: '11.0 knots', status: 'Approaching', fuel: '14.0 t/day' },
  ];

  const [selectedShip, setSelectedShip] = useState(ships[0]);
  const meta = OPTION_META[activeFilter];
  const opt = options ? options[meta.key] : null;
  const currentRoute = {
    route: opt ? `${ROUTE.label} · ${opt.speed_knots.toFixed(1)} κόμβοι` : ROUTE.label,
    time: opt ? fmtDuration(opt.hours) : '…',
    fuel: opt ? `${opt.co2_tons.toFixed(1)} t CO2 (${opt.fuel_tons.toFixed(2)} t καύσιμο)` : '…',
    cost: opt ? `$${Math.round(opt.total_cost_usd).toLocaleString('en-US')}` : '…',
    coords: ROUTE.coords,
    color: meta.color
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
          {vessels.length > 0 && (
            <select
              value={vesselId}
              onChange={(e) => setVesselId(e.target.value)}
              style={{ marginLeft: 'auto', background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: '6px', fontSize: '11px', padding: '4px 8px' }}
            >
              {vessels.map((v) => (
                <option key={v.vessel_id} value={v.vessel_id}>{v.vessel_name}</option>
              ))}
            </select>
          )}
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
        {optionsError && <div style={{ color: '#fca5a5', fontSize: '11px' }}>{optionsError}</div>}
        {assumptions && opt && (
          <div style={{ color: '#64748b', fontSize: '10px' }}>
            Υπολογισμός από το μοντέλο καυσίμου · καύσιμο ${assumptions.fuel_price_usd_per_ton}/t · λειτουργικό κόστος ${assumptions.operating_cost_usd_per_hour}/ώρα
          </div>
        )}
        {assumptions && opt && (
          <div style={{ color: '#64748b', fontSize: '10px' }}>
            Περιλαμβάνει κόστος EU ETS ${Math.round(opt.carbon_cost_usd)} ({Math.round(assumptions.ets_scope_factor * 100)}% των εκπομπών, ${assumptions.eua_price_per_ton}/t CO2)
          </div>
        )}
        {opt && opt.same_speed_as && (
          <div style={{ color: '#fbbf24', fontSize: '10px' }}>Με αυτές τις παραδοχές η ταχύτητα ταυτίζεται με την επιλογή Budget.</div>
        )}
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
