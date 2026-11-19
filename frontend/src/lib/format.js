const nf = (d) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const cache = {};
const get = (d) => (cache[d] ??= nf(d));

export const fmt = (n, digits = 0) => (Number.isFinite(n) ? get(digits).format(n) : '—');
export const fmtUsd = (n, digits = 0) => (Number.isFinite(n) ? `$${get(digits).format(n)}` : '—');
export const fmtSigned = (n, digits = 0) => (Number.isFinite(n) ? `${n >= 0 ? '+' : '−'}${get(digits).format(Math.abs(n))}` : '—');
export const kmhToKn = (kmh) => kmh / 1.852;

export function fmtLat(lat) {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`;
}
export function fmtLon(lon) {
  return `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
}

/** Wind severity from km/h. The backend applies no penalty up to 20 km/h and caps the loss at 70 km/h. */
export function windSeverity(kmh) {
  if (kmh <= 20) return { key: 'calm', label: 'Calm', color: '#34d399' };
  if (kmh <= 40) return { key: 'moderate', label: 'Moderate', color: '#fbbf24' };
  return { key: 'strong', label: 'Strong', color: '#fb7185' };
}

/** Hours -> "2d 5h" / "7.5 h". */
export function fmtDuration(hours) {
  if (!Number.isFinite(hours)) return '—';
  if (hours < 24) return `${get(1).format(hours)} h`;
  const d = Math.floor(hours / 24);
  return `${d}d ${Math.round(hours - d * 24)}h`;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** Degrees -> "087° E". */
export function fmtHeading(deg) {
  if (!Number.isFinite(deg)) return '—';
  const d = ((Math.round(deg) % 360) + 360) % 360;
  return `${String(d).padStart(3, '0')}° ${COMPASS[Math.round(d / 22.5) % 16]}`;
}