/* eslint-disable react/prop-types */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Marker, Polyline, Popup, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { fmt, fmtDuration, fmtHeading } from '../lib/format';
import { lerpLon, pointAlongRoute, routeCumulativeNm } from '../lib/geo';
import { POLL_MS } from '../hooks/useLiveTelemetry';

const TRAIL_STYLE = { color: '#34d399', weight: 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round' };

const vesselIcon = (heading) =>
  L.divIcon({
    className: 'maritime-pin',
    html: `<div class="vessel-marker">
      <span class="vessel-pulse"></span>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
        <circle cx="14" cy="14" r="12" fill="#022c22" stroke="#34d399" stroke-width="2"/>
        <g class="vessel-arrow" transform="rotate(${heading} 14 14)"><path d="M14 6l5 13-5-3-5 3z" fill="#34d399"/></g>
      </svg></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });

/**
 * The tracked vessel: marker + travelled-path overlay, animated imperatively.
 *
 * Between two snapshots (POLL_MS apart) a requestAnimationFrame loop moves the marker along the planned route
 * (simulation) or in a straight line (real feed, whose fixes may be off the route) and extends the green trail up
 * to it. Leaflet objects are updated directly, so React does not re-render the map 60 times a second.
 * Routes and positions on the wire are [lon, lat]; Leaflet gets [lat, lon] here, and only here.
 */
export default function LiveVessel({ telemetry: t, route, follow, onUserPan }) {
  const map = useMap();
  const markerRef = useRef(null);
  const trailRef = useRef(null);
  const frameRef = useRef(0);
  const shownRef = useRef(null); // what is on screen: { frac, lat, lon }
  const sessionRef = useRef(null);
  const followRef = useRef(follow);
  followRef.current = follow;

  const cum = useMemo(() => routeCumulativeNm(route), [route]);
  const routeLL = useMemo(() => route.map(([lon, lat]) => [lat, lon]), [route]);
  // Marker/Polyline props must stay referentially stable: react-leaflet would call setLatLng and undo the animation.
  const [initial] = useState(() => ({ pos: [t.position[1], t.position[0]], icon: vesselIcon(t.heading_deg) }));
  const initialTrail = useMemo(() => [initial.pos], [initial]);

  useMapEvents({ dragstart: () => onUserPan?.() });

  useEffect(() => {
    const marker = markerRef.current;
    const trail = trailRef.current;
    if (!marker || !trail) return undefined;
    const total = cum[cum.length - 1];
    const fromFeed = t.source === 'feed';
    const toFrac = Math.min(1, Math.max(0, t.progress_pct / 100));
    const toLat = t.position[1];
    const toLon = t.position[0];

    marker.getElement()?.querySelector('.vessel-arrow')?.setAttribute('transform', `rotate(${t.heading_deg} 14 14)`);

    const prev = shownRef.current;
    const fresh = sessionRef.current !== t.session_id || !prev || toFrac < prev.frac - 1e-6; // new plan / restart: no tween
    sessionRef.current = t.session_id;
    const from = fresh ? { frac: toFrac, lat: toLat, lon: toLon } : prev;
    const duration = fresh ? 0 : POLL_MS;
    const startedAt = performance.now();

    const draw = (k) => {
      let lat;
      let lon;
      let trailPts;
      if (fromFeed) {
        lat = from.lat + (toLat - from.lat) * k;
        lon = lerpLon(from.lon, toLon, k);
        const { before } = pointAlongRoute(route, cum, toFrac * total);
        trailPts = [...routeLL.slice(0, before), [lat, lon]];
      } else {
        const frac = from.frac + (toFrac - from.frac) * k;
        const { point, before } = pointAlongRoute(route, cum, frac * total);
        [lon, lat] = point;
        trailPts = [...routeLL.slice(0, before), [lat, lon]];
      }
      const frac = fromFeed ? toFrac : from.frac + (toFrac - from.frac) * k;
      shownRef.current = { frac, lat, lon };
      marker.setLatLng([lat, lon]);
      trail.setLatLngs(trailPts);
      if (followRef.current) map.panTo([lat, lon], { animate: false });
    };

    const step = (now) => {
      const k = duration === 0 ? 1 : Math.min(1, (now - startedAt) / duration);
      draw(k);
      if (k < 1) frameRef.current = requestAnimationFrame(step);
    };
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameRef.current);
  }, [t, route, cum, routeLL, map]);

  // Switching "follow" on re-centres at once; while on, the animation loop keeps the ship centred.
  useEffect(() => {
    if (follow && shownRef.current) map.panTo([shownRef.current.lat, shownRef.current.lon]);
  }, [follow, map]);

  return (
    <>
      <Polyline ref={trailRef} positions={initialTrail} pathOptions={TRAIL_STYLE} interactive={false} />
      <Marker
        ref={markerRef}
        position={initial.pos}
        icon={initial.icon}
        zIndexOffset={1000}
        title={`${t.vessel_name} (live)`}
      >
        <Popup className="maritime-tip">
          <div className="min-w-44 text-xs">
            <p className="font-semibold text-slate-50">{t.vessel_name}</p>
            <p className="mt-0.5 font-mono tabular-nums text-slate-300">
              {fmt(t.sog_knots, 1)} kn · {fmtHeading(t.heading_deg)}
            </p>
            <p className="font-mono tabular-nums text-slate-300">
              {fmt(t.progress_pct, 1)}% · ETA {fmtDuration(t.eta_hours_remaining)}
            </p>
            <p className="font-mono tabular-nums text-slate-300">Wind {fmt(t.wind_kmh, 0)} km/h</p>
          </div>
        </Popup>
      </Marker>
    </>
  );
}
