// Static domain data + input parsing for the command center.
import { Gauge, Leaf, Wallet, Zap } from 'lucide-react';

/**
 * Quick-select ports, grouped by region. lat/lon in degrees.
 * Each point is a sea-side approach / roads node (just off the breakwater, pilot station or fairway), NOT the quay,
 * so the backend's sea-lane graph (searoute) snaps to open water and weather sampling never lands on a coast.
 * `locode` is the UN/LOCODE; `aliases` are extra names the text field accepts. The first six original presets are unchanged.
 */
export const PORT_GROUPS = [
  {
    region: 'Mediterranean',
    ports: [
      { name: 'Piraeus', locode: 'GRPIR', country: 'Greece', lat: 37.94, lon: 23.64 },
      { name: 'Thessaloniki', locode: 'GRSKG', country: 'Greece', lat: 40.52, lon: 22.88 },
      { name: 'Valencia', locode: 'ESVLC', country: 'Spain', lat: 39.43, lon: -0.25 },
      { name: 'Barcelona', locode: 'ESBCN', country: 'Spain', lat: 41.3, lon: 2.22 },
      { name: 'Algeciras', locode: 'ESALG', country: 'Spain', lat: 36.07, lon: -5.4 },
      { name: 'Marseille', locode: 'FRMRS', country: 'France', lat: 43.25, lon: 5.25, aliases: ['Marseille-Fos'] },
      { name: 'Genoa', locode: 'ITGOA', country: 'Italy', lat: 44.35, lon: 8.93, aliases: ['Genova'] },
      { name: 'Gioia Tauro', locode: 'ITGIT', country: 'Italy', lat: 38.43, lon: 15.78 },
      { name: 'Marsaxlokk', locode: 'MTMAR', country: 'Malta', lat: 35.8, lon: 14.58, aliases: ['Malta'] },
      { name: 'Istanbul (Ambarli)', locode: 'TRIST', country: 'Türkiye', lat: 40.9, lon: 28.7, aliases: ['Istanbul', 'Ambarli'] },
      { name: 'Alexandria', locode: 'EGALY', country: 'Egypt', lat: 31.25, lon: 29.85 },
    ],
  },
  {
    region: 'North Europe',
    ports: [
      { name: 'Rotterdam', locode: 'NLRTM', country: 'Netherlands', lat: 51.95, lon: 4.48 },
      { name: 'Antwerp', locode: 'BEANR', country: 'Belgium', lat: 51.4, lon: 3.3 },
      { name: 'Hamburg', locode: 'DEHAM', country: 'Germany', lat: 54.0, lon: 8.1 },
    ],
  },
  {
    region: 'Suez & Middle East',
    ports: [
      { name: 'Port Said', locode: 'EGPSD', country: 'Egypt', lat: 31.35, lon: 32.32 },
      { name: 'Suez', locode: 'EGSUZ', country: 'Egypt', lat: 29.9, lon: 32.54 },
      { name: 'Jebel Ali', locode: 'AEJEA', country: 'UAE', lat: 25.01, lon: 55.03 },
      { name: 'Fujairah', locode: 'AEFJR', country: 'UAE', lat: 25.12, lon: 56.36 },
      { name: 'Mumbai', locode: 'INBOM', country: 'India', lat: 18.95, lon: 72.84 },
      { name: 'Colombo', locode: 'LKCMB', country: 'Sri Lanka', lat: 6.95, lon: 79.78 },
    ],
  },
  {
    region: 'Asia-Pacific',
    ports: [
      { name: 'Singapore', locode: 'SGSIN', country: 'Singapore', lat: 1.26, lon: 103.82 },
      { name: 'Shanghai', locode: 'CNSHA', country: 'China', lat: 30.58, lon: 122.2, aliases: ['Yangshan'] },
      { name: 'Ningbo', locode: 'CNNGB', country: 'China', lat: 29.95, lon: 122.6, aliases: ['Ningbo-Zhoushan'] },
      { name: 'Busan', locode: 'KRPUS', country: 'South Korea', lat: 35.0, lon: 129.12 },
      { name: 'Tokyo / Yokohama', locode: 'JPYOK', country: 'Japan', lat: 35.35, lon: 139.78, aliases: ['Tokyo', 'Yokohama'] },
    ],
  },
  {
    region: 'Americas',
    ports: [
      { name: 'Houston', locode: 'USHOU', country: 'USA', lat: 29.28, lon: -94.62, aliases: ['Galveston'] },
      { name: 'Savannah', locode: 'USSAV', country: 'USA', lat: 31.95, lon: -80.7 },
      { name: 'New York', locode: 'USNYC', country: 'USA', lat: 40.5, lon: -73.95, aliases: ['New York / New Jersey'] },
      { name: 'Los Angeles', locode: 'USLAX', country: 'USA', lat: 33.68, lon: -118.25, aliases: ['Long Beach'] },
      { name: 'Santos', locode: 'BRSSZ', country: 'Brazil', lat: -24.06, lon: -46.28 },
    ],
  },
];
export const PORTS = PORT_GROUPS.flatMap((g) => g.ports.map((p) => ({ ...p, region: g.region })));
export const PRESET_CHIPS = ['Piraeus', 'Singapore', 'Rotterdam'];

/** Keys must match backend CHOKEPOINT_PASSAGES (trip_service.py). lat/lon only used to pin a closed chokepoint on the map. */
export const CHOKEPOINTS = [
  { key: 'suez', label: 'Suez', lat: 30.45, lon: 32.35 },
  { key: 'panama', label: 'Panama', lat: 9.08, lon: -79.68 },
  { key: 'bab_el_mandeb', label: 'Bab El Mandeb', lat: 12.58, lon: 43.33 },
  { key: 'hormuz', label: 'Hormuz', lat: 26.57, lon: 56.25 },
  { key: 'bosporus', label: 'Bosporus', lat: 41.12, lon: 29.07 },
  { key: 'gibraltar', label: 'Gibraltar', lat: 35.97, lon: -5.6 },
];

/** Keys must match `options[].name` returned by the backend. */
export const PROFILES = [
  { key: 'STANDARD', label: 'Standard', short: 'Standard', icon: Gauge },
  { key: 'FASTEST', label: 'Fastest', short: 'Fastest', icon: Zap },
  { key: 'ECO-FRIENDLY', label: 'Eco-Friendly', short: 'Eco', icon: Leaf },
  { key: 'BUDGET-OPTIMIZED', label: 'Budget-Optimized', short: 'Budget', icon: Wallet },
];

export const DEFAULT_PARAMS = {
  maxSpeed: '20', // max_speed_knots (backend default)
  fuelPrice: '675', // fuel_price_usd_per_ton (settings.fuel_price_usd_per_ton)
  timeCost: '900', // time_cost_usd_per_hour (settings.wait_cost_usd_per_hour)
  rating: '50', // fuel_efficiency_rating 0..100 (backend default when null)
};

/** Demo telemetry for the dock. Replace with live AIS data when a position feed exists. */
export const DEMO_VESSEL = {
  name: 'M/V Blue Star 1',
  status: 'On Course',
  lat: 37.943,
  lon: 23.6464,
  speedKnots: 18.5,
  burnTonsPerDay: 12.4,
};

/**
 * Turn what the user typed into a point.
 * Accepts a preset name, alias or UN/LOCODE ("Piraeus", "GRPIR") or "lat, lon" in decimal degrees ("37.94, 23.64").
 * Returns { lat, lon, label } or { error }.
 */
export function resolveLocation(text) {
  const t = (text ?? '').trim();
  if (!t) return { error: 'Enter a port name or "lat, lon".' };

  const key = t.toLowerCase();
  const preset = PORTS.find(
    (p) => p.name.toLowerCase() === key || p.locode.toLowerCase() === key || p.aliases?.some((a) => a.toLowerCase() === key),
  );
  if (preset) return { lat: preset.lat, lon: preset.lon, label: preset.name };

  const parts = t.replace(/[°,;]/g, ' ').trim().split(/\s+/);
  if (parts.length !== 2 || parts.some((p) => p === '' || !Number.isFinite(Number(p)))) {
    return { error: 'Use a known port or "lat, lon", e.g. 37.94, 23.64.' };
  }
  const [lat, lon] = parts.map(Number);
  if (lat < -90 || lat > 90) return { error: 'Latitude must be between −90 and 90.' };
  if (lon < -180 || lon > 180) return { error: 'Longitude must be between −180 and 180.' };
  return { lat, lon, label: `${lat.toFixed(2)}, ${lon.toFixed(2)}` };
}

/** Parse the advanced-parameter strings. Returns { values, errors }. */
export function parseParams(p) {
  const errors = {};
  const num = (s) => (s.trim() === '' ? NaN : Number(s));

  const maxSpeed = num(p.maxSpeed);
  if (!(maxSpeed > 0)) errors.maxSpeed = 'Must be greater than 0.';
  const fuelPrice = num(p.fuelPrice);
  if (!(fuelPrice > 0)) errors.fuelPrice = 'Must be greater than 0.';
  const timeCost = num(p.timeCost);
  if (!(timeCost >= 0)) errors.timeCost = 'Must be 0 or more.';
  const rating = num(p.rating);
  if (!(Number.isInteger(rating) && rating >= 0 && rating <= 100)) errors.rating = 'Whole number, 0–100.';

  return { values: { maxSpeed, fuelPrice, timeCost, rating }, errors };
}