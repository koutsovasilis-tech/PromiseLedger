// Thin client for the FastAPI backend (backend/app/routers/trips.py).
// Coordinates on the wire are always [lon, lat] (GeoJSON / searoute order).

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

/** FastAPI returns `detail` as a string (HTTPException) or a list of validation errors (422). */
function describeError(body, status) {
  const detail = body?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail
      .map((d) => `${(d.loc ?? []).filter((p) => p !== 'body').join('.')}: ${d.msg}`)
      .join('; ');
  }
  return `Request failed (HTTP ${status})`;
}

/**
 * POST /trips/plan
 * payload: { origin, destination, active_blockages, max_speed_knots,
 *            fuel_efficiency_rating, fuel_price_usd_per_ton, time_cost_usd_per_hour }
 * -> { distance_nm, detour_active, baseline_distance_nm, extra_distance_nm, blocked_chokepoints,
 *      route_coordinates, weather: { available, wind_speed_kmh, max_wind_speed_kmh, speed_factor,
 *      speed_penalty_pct, samples[] }, options[] }
 */
export async function planTrip(payload, { signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}/trips/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(`Cannot reach the routing API at ${API_URL}. Is the backend running?`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(describeError(body, response.status));
  }
  return response.json();
}
