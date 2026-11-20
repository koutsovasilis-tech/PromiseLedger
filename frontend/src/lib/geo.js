// Client-side geometry. Backend coordinates are [lon, lat]; Leaflet wants [lat, lon].

const NM_PER_DEG = 60;

const wrapLon = (d) => ((d + 540) % 360) - 180;

/** Flat-earth distance in NM between two [lon, lat] points (fine at corridor scale). */
function approxNm(a, b, cosLat) {
  const dx = wrapLon(a[0] - b[0]) * NM_PER_DEG * cosLat;
  const dy = (a[1] - b[1]) * NM_PER_DEG;
  return Math.hypot(dx, dy);
}

/** Distance in NM from `p` to the segment a-b, in a local flat frame around p. */
function pointToSegmentNm(p, a, b, cosLat) {
  const ax = wrapLon(a[0] - p[0]) * NM_PER_DEG * cosLat;
  const ay = (a[1] - p[1]) * NM_PER_DEG;
  const bx = wrapLon(b[0] - p[0]) * NM_PER_DEG * cosLat;
  const by = (b[1] - p[1]) * NM_PER_DEG;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

function isNearPolyline(p, line, thresholdNm) {
  const cosLat = Math.cos((p[1] * Math.PI) / 180);
  // Cheap pass: any baseline vertex within the threshold means the point is on the baseline.
  for (let i = 0; i < line.length; i++) {
    if (approxNm(p, line[i], cosLat) <= thresholdNm) return true;
  }
  // Exact pass for sparse baselines: the point may sit mid-segment between two far-apart vertices.
  for (let i = 0; i < line.length - 1; i++) {
    if (pointToSegmentNm(p, line[i], line[i + 1], cosLat) <= thresholdNm) return true;
  }
  return false;
}

/**
 * Split a route into runs that follow the unrestricted baseline ("normal") and runs that diverge from it ("detour").
 * The API returns one polyline plus the unrestricted route, so divergence is the only way to tell them apart.
 *
 * @param {number[][]} coords   route as [lon, lat]
 * @param {number[][]|null} baseline  unrestricted route as [lon, lat]; null => the whole route is treated as detour
 * @returns {{ detour: boolean, coords: number[][] }[]}  coords in Leaflet [lat, lon] order
 */
export function splitRouteByDivergence(coords, baseline, thresholdNm = 20) {
  if (!coords?.length) return [];
  const flags = coords.map((p) => (baseline?.length ? !isNearPolyline(p, baseline, thresholdNm) : true));

  const segments = [];
  let current = { detour: flags[0], coords: [[coords[0][1], coords[0][0]]] };
  for (let i = 1; i < coords.length; i++) {
    const point = [coords[i][1], coords[i][0]];
    if (flags[i] === current.detour) {
      current.coords.push(point);
    } else {
      current.coords.push(point); // share the boundary vertex so the line has no gap
      segments.push(current);
      current = { detour: flags[i], coords: [point] };
    }
  }
  segments.push(current);
  return segments.filter((s) => s.coords.length > 1);
}

export const toLatLng = (coords) => coords.map(([lon, lat]) => [lat, lon]);

/* ---------- Position along a route (same maths as backend app/services/geo.py) ---------- */
const EARTH_RADIUS_NM = 3440.065;

/** Great-circle distance in NM between two [lon, lat] points. */
export function haversineNm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance from the start of the route to every vertex (route as [lon, lat]). */
export function routeCumulativeNm(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversineNm(coords[i - 1], coords[i]));
  return cum;
}

/**
 * Point `d` NM along the route.
 * @returns {{ point: number[], before: number }} point as [lon, lat]; `before` = how many leading vertices lie
 *          strictly before the point, i.e. coords.slice(0, before) + point is the travelled path.
 */
export function pointAlongRoute(coords, cum, d) {
  const last = coords.length - 1;
  if (!(d > 0)) return { point: coords[0], before: 0 };
  if (d >= cum[last]) return { point: coords[last], before: last };
  let lo = 1;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] >= d) hi = mid;
    else lo = mid + 1;
  }
  const seg = cum[lo] - cum[lo - 1];
  const t = seg === 0 ? 0 : (d - cum[lo - 1]) / seg;
  const a = coords[lo - 1];
  const b = coords[lo];
  const dLon = wrapLon(b[0] - a[0]);
  return { point: [wrapLon(a[0] + t * dLon), a[1] + t * (b[1] - a[1])], before: lo };
}

/** Shortest-way interpolation of a longitude (handles the antimeridian). */
export const lerpLon = (from, to, t) => wrapLon(from + wrapLon(to - from) * t);