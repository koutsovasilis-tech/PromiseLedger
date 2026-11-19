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

/* ---------- Live telemetry (backend/app/routers/monitoring.py -> /monitoring/telemetry/...) ---------- */

/** Like planTrip's fetch, but for any path; errors carry `.status` (0 = backend unreachable) so callers can react to 404. */
async function request(path, { method = 'GET', body, signal, keepalive } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      keepalive,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw Object.assign(new Error(`Cannot reach the API at ${API_URL}. Is the backend running?`), { status: 0 });
  }
  if (response.status === 204) return null;
  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw Object.assign(new Error(describeError(errBody, response.status)), { status: response.status });
  }
  return response.json();
}

/**
 * POST /monitoring/telemetry/sessions: start a live session on a planned route.
 * payload: { route_coordinates [[lon, lat]...], speed_knots, max_speed_knots, fuel_efficiency_rating,
 *            fuel_price_usd_per_ton, time_cost_usd_per_hour, vessel_name, weather_samples, time_scale }
 * -> snapshot: { session_id, seq, source, status, position [lon, lat], heading_deg, sog_knots, fuel_burn_tons_per_day,
 *                progress_pct, eta_hours_remaining, eta_at, delay_hours, wind_kmh, storm_active, ... }
 */
export const createTelemetrySession = (payload, { signal } = {}) =>
  request('/monitoring/telemetry/sessions', { method: 'POST', body: payload, signal });

/** GET: advances the simulation (or asks the real feed) and returns the new snapshot. */
export const getTelemetry = (sessionId, { signal } = {}) =>
  request(`/monitoring/telemetry/sessions/${encodeURIComponent(sessionId)}`, { signal });

/** POST .../control: { time_scale?, speed_knots?, storm?, restart? }. An empty body only re-bases the clock (used on resume). */
export const controlTelemetry = (sessionId, body = {}, { signal } = {}) =>
  request(`/monitoring/telemetry/sessions/${encodeURIComponent(sessionId)}/control`, { method: 'POST', body, signal });

/** Best-effort cleanup; the backend also expires idle sessions on its own. */
export const deleteTelemetrySession = (sessionId) =>
  request(`/monitoring/telemetry/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
/* ---------- Email extraction + AI copilot (additive; paths are overridable per environment) ---------- */

// Defaults follow the requested contract. To reuse the endpoints that already exist in backend/app/routers,
// set VITE_EXTRACT_EMAIL_PATH=/promises/extract and VITE_CHAT_PATH=/chat (both bodies are accepted, see below).
export const EXTRACT_EMAIL_PATH = import.meta.env.VITE_EXTRACT_EMAIL_PATH ?? '/api/extract-email';
export const CHAT_PATH = import.meta.env.VITE_CHAT_PATH ?? '/api/chat';

/**
 * POST /api/extract-email
 * payload: { email_text, sent_at }  (`email_text` matches ExtractRequest in schemas.py)
 * -> { counterparty_name, counterparty_type, port, promise_type, promised_time, confidence,
 *      needs_review, review_reasons[] }   (same shape as PromiseOut)
 * Errors carry `.status` (0 = backend unreachable, 404/405 = endpoint not implemented yet).
 */
export const extractEmail = (payload, { signal } = {}) =>
  request(EXTRACT_EMAIL_PATH, { method: 'POST', body: payload, signal });

/**
 * POST /api/chat
 * payload: { question, history: [{ role, content }], context }  (`question` matches ChatRequest in schemas.py;
 *            `context` is the active route snapshot from lib/copilot.js)
 * -> { answer }   (`reply` / `message` are accepted too)
 */
export const sendChat = (payload, { signal } = {}) =>
  request(CHAT_PATH, { method: 'POST', body: payload, signal });