/* eslint-disable react/prop-types */
import React, { useState, useEffect, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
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

// [lon, lat] — GeoJSON order for searoute
const PORTS = {
  'Piraeus': [23.64, 37.94],
  'Rotterdam': [4.48, 51.95],
  'Jebel Ali (Dubai)': [55.03, 25.01],
  'Fujairah': [56.36, 25.12],
  'Singapore': [103.82, 1.26],
  'Mumbai': [72.84, 18.95],
};

const EU_PORTS = new Set(['Piraeus', 'Rotterdam']);

const DEFAULT_CHOKEPOINTS = ['hormuz', 'suez'];
const chokepointLabel = (c) => c.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

const OPTION_STYLE = {
  'STANDARD': { label: '⚓ Standard', color: '#60a5fa', bg: '#1e3a8a', border: '#2563eb', etsKey: 'fast' },
  'ECO-FRIENDLY': { label: '🌱 Eco-Friendly', color: '#34d399', bg: '#064e3b', border: '#059669', etsKey: 'eco' },
  'BUDGET-OPTIMIZED': { label: '💰 Budget', color: '#fbbf24', bg: '#78350f', border: '#d97706', etsKey: 'budget' },
};

const fmtDuration = (h) => `${Math.floor(h / 24)}d ${Math.round(h % 24)}h`;
const fmtUsd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

function FitRoute({ positions }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length > 1) map.fitBounds(positions, { padding: [30, 30] });
  }, [positions, map]);
  return null;
}

const selectStyle = {
  background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155',
  borderRadius: '6px', padding: '5px 8px', fontSize: '11px',
};

export default function MapComponent() {
  const [origin, setOrigin] = useState('Piraeus');
  const [destination, setDestination] = useState('Rotterdam');
  const [blockages, setBlockages] = useState([]);
  const [chokepoints, setChokepoints] = useState(DEFAULT_CHOKEPOINTS);
  const [vessels, setVessels] = useState([]);
  const [vesselId, setVesselId] = useState('');
  const [plan, setPlan] = useState(null);
  const [etsData, setEtsData] = useState(null);
  const [activeOption, setActiveOption] = useState('ECO-FRIENDLY');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch(`${API_URL}/vessels`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.data.length > 0) {
          setVessels(d.data);
          setVesselId(String(d.data[0].vessel_id));
        }
      })
      .catch(() => {});

    fetch(`${API_URL}/trips/chokepoints`)
      .then((r) => r.json())
      .then((j) => Array.isArray(j.data) && j.data.length && setChokepoints(j.data))
      .catch(() => {});
  }, []);

  const selectedVessel = vessels.find((v) => String(v.vessel_id) === String(vesselId));

  const planTrip = useCallback(async () => {
    if (origin === destination) {
      setError('Origin and destination must be different.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const maxSpeed = selectedVessel ? Number(selectedVessel.max_speed_knots) : 20;
      const rating = selectedVessel ? selectedVessel.fuel_efficiency_rating : null;

      const response = await fetch(`${API_URL}/trips/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: PORTS[origin],
          destination: PORTS[destination],
          active_blockages: blockages,
          max_speed_knots: maxSpeed,
          fuel_efficiency_rating: rating,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || `HTTP ${response.status}`);
      }
      const tripData = await response.json();
      setPlan(tripData);

      // Υπολογισμός EU ETS από το /route-options του Γιώργου
      if (vesselId && tripData.distance_nm) {
        const etsRes = await fetch(`${API_URL}/route-options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            vessel_id: Number(vesselId),
            distance_nm: tripData.distance_nm,
            origin_in_eu: EU_PORTS.has(origin),
            destination_in_eu: EU_PORTS.has(destination),
          }),
        });
        if (etsRes.ok) {
          setEtsData(await etsRes.json());
        }
      }
    } catch (e) {
      setPlan(null);
      setEtsData(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [origin, destination, blockages, selectedVessel, vesselId]);

  useEffect(() => {
    planTrip();
  }, [planTrip]);

  const toggleBlockage = (name) =>
    setBlockages((prev) => (prev.includes(name) ? prev.filter((b) => b !== name) : [...prev, name]));

  const positions = plan ? plan.route_coordinates.map(([lon, lat]) => [lat, lon]) : [];
  const option = plan ? plan.options.find((o) => o.name === activeOption) : null;
  const style = OPTION_STYLE[activeOption];

  // EU ETS υπολογισμός (100% ΕΕ-ΕΕ, 50% ΕΕ-Εκτός, 0% Εκτός-Εκτός)
  const originInEu = EU_PORTS.has(origin);
  const destInEu = EU_PORTS.has(destination);
  const scopeFactor = originInEu && destInEu ? 1.0 : (originInEu || destInEu ? 0.5 : 0.0);
  const euaPrice = etsData?.assumptions?.eua_price_per_ton ?? 75;
  const carbonCostUsd = option ? option.co2_emissions_tons * scopeFactor * euaPrice : 0;
  const totalWithEtsUsd = option ? option.total_cost_usd + carbonCostUsd : 0;

  const ships = [
    { id: 1, name: 'M/V Blue Star 1', lat: 37.9430, lon: 23.6464, speed: '18.5 knots', status: 'On Course', fuel: '12.4 t/day' },
    { id: 2, name: 'LNG Athena', lat: 36.4401, lon: 28.2225, speed: '14.2 knots', status: 'Optimizing', fuel: '18.1 t/day' },
    { id: 3, name: 'Bulk Carrier Zeus', lat: 37.4415, lon: 24.9458, speed: '11.0 knots', status: 'Approaching', fuel: '14.0 t/day' },
  ];

  const [selectedShip, setSelectedShip] = useState(ships[0]);

  return (
    <div style={{
      background: '#0f172a',
      borderRadius: '16px',
      padding: '20px',
      height: '720px',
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
            Global Sea Routing (searoute + Open-Meteo + EU ETS)
          </span>
        </div>

        {/* Route planner */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '8px', zIndex: 10, position: 'relative' }}>
          <select value={origin} onChange={(e) => setOrigin(e.target.value)} style={selectStyle}>
            {Object.keys(PORTS).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span style={{ color: '#64748b' }}>➔</span>
          <select value={destination} onChange={(e) => setDestination(e.target.value)} style={selectStyle}>
            {Object.keys(PORTS).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          {chokepoints.map((c) => (
            <label key={c} style={{ fontSize: '11px', color: blockages.includes(c) ? '#f87171' : '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
              <input type="checkbox" checked={blockages.includes(c)} onChange={() => toggleBlockage(c)} />
              🚫 {chokepointLabel(c)} blocked
            </label>
          ))}
          <button onClick={planTrip} disabled={loading}
            style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: loading ? 'wait' : 'pointer', fontSize: '11px', fontWeight: 'bold' }}>
            {loading ? 'Planning…' : 'Plan route'}
          </button>

          {vessels.length > 0 && (
            <select
              value={vesselId}
              onChange={(e) => setVesselId(e.target.value)}
              style={{ ...selectStyle, marginLeft: 'auto' }}
            >
              {vessels.map((v) => (
                <option key={v.vessel_id} value={v.vessel_id}>
                  🚢 {v.vessel_name} ({v.max_speed_knots} kn)
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Option buttons */}
        <div style={{ display: 'flex', gap: '8px', zIndex: 10, position: 'relative', marginBottom: '10px' }}>
          {Object.entries(OPTION_STYLE).map(([name, st]) => (
            <button key={name} onClick={() => setActiveOption(name)}
              style={{
                background: activeOption === name ? st.bg : '#1e293b',
                color: activeOption === name ? st.color : '#94a3b8',
                border: `1px solid ${activeOption === name ? st.border : '#334155'}`,
                padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold',
              }}>
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* Route summary banner */}
      <div style={{ background: '#111827', padding: '10px 14px', borderRadius: '8px', border: '1px solid #334155', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', zIndex: 10 }}>
        {error && <div style={{ color: '#f87171', fontWeight: 'bold' }}>⚠️ {error}</div>}
        {!error && !option && <div style={{ color: '#94a3b8' }}>Calculating route…</div>}
        {option && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#38bdf8', fontWeight: 'bold' }}>
              <span>📍 {origin} ➔ {destination} · {plan.distance_nm.toLocaleString('en-US')} NM
                {plan.detour_active && <span style={{ color: '#f87171' }}> · ⚠️ detour +{plan.extra_distance_nm.toLocaleString('en-US')} NM</span>}
              </span>
              <span>⏱️ {fmtDuration(option.eta_hours)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8', fontSize: '11px' }}>
              <span>Speed: <b style={{ color: style.color }}>{option.speed_knots} kn</b> (effective {option.effective_speed_knots} kn) · Fuel: <b>{option.fuel_tons} t</b></span>
              <span>CO₂: <b style={{ color: '#34d399' }}>{option.co2_emissions_tons} t</b> · Fuel cost: <b style={{ color: '#fbbf24' }}>{fmtUsd(option.fuel_cost_usd)}</b> · Total (με EU ETS): <b style={{ color: '#fbbf24' }}>{fmtUsd(totalWithEtsUsd)}</b></span>
            </div>
            <div style={{ color: '#64748b', fontSize: '10px' }}>
              {plan.weather.available
                ? `🌬️ Wind avg ${plan.weather.wind_speed_kmh} km/h (max ${plan.weather.max_wind_speed_kmh}) along route · speed made good −${plan.weather.speed_penalty_pct}%`
                : '🌬️ Weather unavailable — no weather penalty applied'}
            </div>
            <div style={{ color: '#64748b', fontSize: '10px' }}>
              🇪🇺 Περιλαμβάνει κόστος EU ETS <b style={{ color: '#cbd5e1' }}>{fmtUsd(carbonCostUsd)}</b> ({Math.round(scopeFactor * 100)}% κάλυψη εκπομπών ΕΕ, ${euaPrice}/t CO₂)
            </div>
          </>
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
          zoom={4}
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

          {positions.length > 1 && (
            <>
              <FitRoute positions={positions} />
              <Polyline positions={positions} color={style.color} weight={4} opacity={0.85} dashArray="6, 6" />
              <Marker position={positions[0]}><Popup><b>{origin}</b> (origin)</Popup></Marker>
              <Marker position={positions[positions.length - 1]}><Popup><b>{destination}</b> (destination)</Popup></Marker>
            </>
          )}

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