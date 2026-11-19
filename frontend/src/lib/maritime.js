// Static domain data + input parsing for the command center.
import { Gauge, Leaf, Wallet } from 'lucide-react';

/** Quick-select ports. lat/lon in degrees. */
export const PORTS = [
  { name: 'Piraeus', lat: 37.94, lon: 23.64 },
  { name: 'Singapore', lat: 1.26, lon: 103.82 },
  { name: 'Rotterdam', lat: 51.95, lon: 4.48 },
  { name: 'Jebel Ali', lat: 25.01, lon: 55.03 },
  { name: 'Fujairah', lat: 25.12, lon: 56.36 },
  { name: 'Mumbai', lat: 18.95, lon: 72.84 },
];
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
 * Accepts a preset name ("Piraeus") or "lat, lon" in decimal degrees ("37.94, 23.64").
 * Returns { lat, lon, label } or { error }.
 */
export function resolveLocation(text) {
  const t = (text ?? '').trim();
  if (!t) return { error: 'Enter a port name or "lat, lon".' };

  const preset = PORTS.find((p) => p.name.toLowerCase() === t.toLowerCase());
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
