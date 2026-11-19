/* eslint-disable react/prop-types */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AttributionControl, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Maximize, Minus, Plus } from 'lucide-react';
import { CHOKEPOINTS } from '../lib/maritime';
import { fmt, fmtLat, fmtLon, kmhToKn, windSeverity } from '../lib/format';
import { splitRouteByDivergence, toLatLng } from '../lib/geo';
import { IconButton } from './ui';

const ROUTE_COLOR = '#22d3ee'; // cyan-400
const DETOUR_COLOR = '#fbbf24'; // amber-400

/* ---------- Base map (OpenStreetMap) ---------- */
const OSM = {
  url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 19,
};

/* ---------- Custom SVG pins (no emoji, no raster marker images) ---------- */
const teardrop = (fill, inner) => `
  <svg width="32" height="42" viewBox="0 0 32 42" aria-hidden="true" focusable="false">
    <path d="M16 40C16 40 29 26 29 16A13 13 0 0 0 3 16C3 26 16 40 16 40Z" fill="${fill}" stroke="#020617" stroke-width="2"/>
    ${inner}
  </svg>`;

const ICONS = {
  origin: L.divIcon({
    className: 'maritime-pin',
    html: teardrop('#34d399', '<circle cx="16" cy="16" r="5" fill="#022c22"/>'),
    iconSize: [32, 42],
    iconAnchor: [16, 40],
    popupAnchor: [0, -36],
  }),
  destination: L.divIcon({
    className: 'maritime-pin',
    html: teardrop('#f8fafc', '<path d="M12 9v14M12 9h10l-2.5 3.5L22 16H12" fill="#0f172a" stroke="#0f172a" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'),
    iconSize: [32, 42],
    iconAnchor: [16, 40],
    popupAnchor: [0, -36],
  }),
  chokepoint: L.divIcon({
    className: 'maritime-pin',
    html: `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" focusable="false">
      <polygon points="10,2 20,2 28,10 28,20 20,28 10,28 2,20 2,10" fill="#fbbf24" stroke="#451a03" stroke-width="2"/>
      <path d="M10 10l10 10M20 10L10 20" stroke="#451a03" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -14],
  }),
  vessel: L.divIcon({
    className: 'maritime-pin',
    html: `<div class="vessel-marker">
      <span class="vessel-pulse"></span>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
        <circle cx="14" cy="14" r="12" fill="#022c22" stroke="#34d399" stroke-width="2"/>
        <path d="M14 6l5 13-5-3-5 3z" fill="#34d399"/>
      </svg></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  }),
};

const wxIconCache = new Map();
function weatherIcon(windKmh) {
  const value = Math.round(windKmh);
  if (!wxIconCache.has(value)) {
    const { color } = windSeverity(windKmh);
    wxIconCache.set(
      value,
      L.divIcon({
        className: 'maritime-pin',
        html: `<div class="wx-pin" style="--c:${color}">${value}</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        popupAnchor: [0, -16],
      }),
    );
  }
  return wxIconCache.get(value);
}

/* ---------- Weather sample details (shared by hover tooltip and click popup) ---------- */
function SampleDetails({ sample, index, total }) {
  const sev = windSeverity(sample.wind_speed_kmh);
  const penalty = (1 - sample.speed_factor) * 100;
  const wave = sample.wave_height_m;
  return (
    <div className="min-w-48 text-xs tabular-nums">
      <p className="mb-2 flex items-center justify-between gap-4 font-semibold text-slate-50">
        <span>Weather sample {index + 1}/{total}</span>
        <span className="rounded px-1.5 py-0.5 font-semibold" style={{ color: sev.color, border: `1px solid ${sev.color}` }}>
          {sev.label}
        </span>
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5">
        <dt className="text-slate-400">Wind</dt>
        <dd className="text-right font-mono text-slate-100">
          {fmt(sample.wind_speed_kmh, 1)} km/h · {fmt(kmhToKn(sample.wind_speed_kmh), 1)} kn
        </dd>
        <dt className="text-slate-400">Wave height</dt>
        <dd className="text-right font-mono text-slate-100">
          {Number.isFinite(wave) ? `${fmt(wave, 1)} m` : <span className="text-slate-400">not provided</span>}
        </dd>
        <dt className="text-slate-400">Speed factor</dt>
        <dd className="text-right font-mono text-slate-100">
          {fmt(sample.speed_factor, 3)} ({penalty > 0 ? '−' : ''}{fmt(penalty, 1)}%)
        </dd>
        <dt className="text-slate-400">Position</dt>
        <dd className="text-right font-mono text-slate-100">
          {fmtLat(sample.lat)}, {fmtLon(sample.lon)}
        </dd>
      </dl>
    </div>
  );
}

function PinInfo({ title, children }) {
  return (
    <div className="min-w-40 text-xs">
      <p className="font-semibold text-slate-50">{title}</p>
      <p className="mt-0.5 font-mono text-slate-300 tabular-nums">{children}</p>
    </div>
  );
}

/* ---------- Fit-to-route ---------- */
function fitRoute(map, positions, pad) {
  if (positions.length < 2) return;
  const wide = window.innerWidth >= 1024; // floating panels only cover the map on desktop
  map.fitBounds(positions, {
    paddingTopLeft: [wide && pad.left ? 464 : 64, 112],
    paddingBottomRight: [wide && pad.right ? 500 : 64, 208],
    maxZoom: 7,
  });
}

function FitOnPlan({ positions, planId, pad }) {
  const map = useMap();
  const latest = useRef({ positions, pad });
  latest.current = { positions, pad };
  useEffect(() => {
    if (planId) fitRoute(map, latest.current.positions, latest.current.pad);
  }, [map, planId]);
  return null;
}

/* ---------- Legend ---------- */
function Legend({ showDetour }) {
  const Row = ({ swatch, children }) => (
    <li className="flex items-center gap-3">
      <span className="flex w-8 justify-center">{swatch}</span>
      {children}
    </li>
  );
  return (
    <section
      aria-label="Map legend"
      className="hidden rounded-lg border border-slate-800 bg-slate-900/90 p-4 text-xs text-slate-300 backdrop-blur-md lg:block"
    >
      <ul className="space-y-2.5">
        <Row swatch={<span className="h-0.5 w-8 rounded" style={{ background: ROUTE_COLOR }} />}>Route</Row>
        {showDetour && (
          <Row swatch={<span className="w-8 border-t-2 border-dashed" style={{ borderColor: DETOUR_COLOR }} />}>Detour segment</Row>
        )}
        {showDetour && (
          <Row swatch={<span className="w-8 border-t-2 border-dotted border-slate-400" />}>Unrestricted route</Row>
        )}
        <Row swatch={<span className="grid size-5 place-items-center rounded-full border-2 border-emerald-400 bg-slate-950 font-mono text-[10px] text-slate-100">24</span>}>
          Wind, km/h
        </Row>
      </ul>
    </section>
  );
}

/* ---------- Map ---------- */
export default function MaritimeMap({ plan, baseline, planner, vessel, panelsOpen }) {
  const [map, setMap] = useState(null);
  const { form, validation } = planner;

  const routeLatLng = useMemo(() => (plan ? toLatLng(plan.route_coordinates) : []), [plan]);
  const baselineLatLng = useMemo(() => (baseline.coords ? toLatLng(baseline.coords) : null), [baseline.coords]);

  const segments = useMemo(() => {
    if (!plan) return [];
    if (!plan.detour_active) return [{ detour: false, coords: toLatLng(plan.route_coordinates) }];
    // Until the unrestricted route arrives (or if it fails) the whole route is shown as detour.
    return splitRouteByDivergence(plan.route_coordinates, baseline.coords);
  }, [plan, baseline.coords]);

  const closed = useMemo(() => CHOKEPOINTS.filter((c) => form.blockages.includes(c.key)), [form.blockages]);
  const samples = plan?.weather?.available ? plan.weather.samples : [];
  const originPoint = plan ? routeLatLng[0] : null;
  const destPoint = plan ? routeLatLng[routeLatLng.length - 1] : null;

  const onFit = useCallback(() => map && fitRoute(map, routeLatLng, panelsOpen), [map, routeLatLng, panelsOpen]);

  // Beside the left panel on desktop; on narrow screens they would sit on top of it, so they hide until it is collapsed.
  const controlsPos = panelsOpen.left ? 'hidden top-24 lg:left-[27rem] lg:flex' : 'left-6 top-24 flex';

  return (
    <div className="absolute inset-0" role="region" aria-label="Interactive nautical map">
      <MapContainer
        ref={setMap}
        center={[37.5, 24.5]}
        zoom={4}
        minZoom={2}
        zoomControl={false}
        attributionControl={false}
        worldCopyJump
        className="z-0 h-full w-full"
      >
        {/* Standard OpenStreetMap base layer */}
        <TileLayer url={OSM.url} attribution={OSM.attribution} maxZoom={OSM.maxZoom} />
        <AttributionControl position="bottomleft" prefix={false} />

        {plan && <FitOnPlan positions={routeLatLng} planId={plan.planId} pad={panelsOpen} />}

        {/* Unrestricted route as a faint dotted ghost, so the detour reads against it */}
        {plan?.detour_active && baselineLatLng && (
          <Polyline
            positions={baselineLatLng}
            pathOptions={{ color: '#94a3b8', weight: 2, opacity: 0.7, dashArray: '2 7', lineCap: 'round' }}
            interactive={false}
          />
        )}

        {/* Casing keeps the line legible over coastlines */}
        {segments.map((s, i) => (
          <Polyline
            key={`case-${plan.planId}-${i}`}
            positions={s.coords}
            pathOptions={{ color: '#020617', weight: 8, opacity: 0.6 }}
            interactive={false}
          />
        ))}
        {segments.map((s, i) => (
          <Polyline
            key={`route-${plan.planId}-${i}-${s.detour}`}
            positions={s.coords}
            pathOptions={
              s.detour
                ? { color: DETOUR_COLOR, weight: 4, dashArray: '10 8', lineCap: 'butt' }
                : { color: ROUTE_COLOR, weight: 4, lineCap: 'round', lineJoin: 'round' }
            }
            interactive={false}
          />
        ))}

        {/* Weather samplers */}
        {samples.map((s, i) => (
          <Marker
            key={`wx-${plan.planId}-${i}`}
            position={[s.lat, s.lon]}
            icon={weatherIcon(s.wind_speed_kmh)}
            title={`Weather sample ${i + 1}: wind ${fmt(s.wind_speed_kmh, 1)} km/h`}
            riseOnHover
          >
            <Tooltip direction="top" offset={[0, -14]} className="maritime-tip">
              <SampleDetails sample={s} index={i} total={samples.length} />
            </Tooltip>
            <Popup className="maritime-tip" closeButton>
              <SampleDetails sample={s} index={i} total={samples.length} />
            </Popup>
          </Marker>
        ))}

        {/* Origin / destination */}
        {originPoint && (
          <Marker position={originPoint} icon={ICONS.origin} title={`Origin: ${plan.originLabel}`}>
            <Popup className="maritime-tip">
              <PinInfo title={`Origin · ${plan.originLabel}`}>
                {fmtLat(originPoint[0])}, {fmtLon(originPoint[1])}
              </PinInfo>
            </Popup>
          </Marker>
        )}
        {destPoint && (
          <Marker position={destPoint} icon={ICONS.destination} title={`Destination: ${plan.destinationLabel}`}>
            <Popup className="maritime-tip">
              <PinInfo title={`Destination · ${plan.destinationLabel}`}>
                {fmtLat(destPoint[0])}, {fmtLon(destPoint[1])}
              </PinInfo>
            </Popup>
          </Marker>
        )}

        {/* Closed chokepoints = critical waypoints the route must avoid */}
        {closed.map((c) => (
          <Marker key={c.key} position={[c.lat, c.lon]} icon={ICONS.chokepoint} title={`${c.label} — closed`}>
            <Popup className="maritime-tip">
              <PinInfo title={`${c.label} · closed`}>{fmtLat(c.lat)}, {fmtLon(c.lon)}</PinInfo>
            </Popup>
          </Marker>
        ))}

        {/* Tracked vessel */}
        {vessel && (
          <Marker position={[vessel.lat, vessel.lon]} icon={ICONS.vessel} title={`${vessel.name} — ${vessel.status}`}>
            <Popup className="maritime-tip">
              <PinInfo title={vessel.name}>
                {fmt(vessel.speedKnots, 1)} kn · {vessel.status}
              </PinInfo>
            </Popup>
          </Marker>
        )}
      </MapContainer>

      {/* Zoom + fit controls and legend, offset so they clear the floating panels */}
      <div className={`absolute z-10 flex-col gap-3 ${controlsPos}`}>
        <div className="flex flex-col gap-2">
          <IconButton label="Zoom in" onClick={() => map?.zoomIn()}>
            <Plus className="size-5" aria-hidden="true" />
          </IconButton>
          <IconButton label="Zoom out" onClick={() => map?.zoomOut()}>
            <Minus className="size-5" aria-hidden="true" />
          </IconButton>
          <IconButton label="Fit map to route" onClick={onFit} disabled={!plan} className="disabled:opacity-50">
            <Maximize className="size-5" aria-hidden="true" />
          </IconButton>
        </div>
        <Legend showDetour={Boolean(plan?.detour_active)} />
      </div>

      {!plan && !planner.loading && !planner.error && validation.valid && (
        <p className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-slate-800 bg-slate-900/90 px-4 py-2 text-sm text-slate-300 backdrop-blur-md">
          No route yet — press Plan Route.
        </p>
      )}
    </div>
  );
}