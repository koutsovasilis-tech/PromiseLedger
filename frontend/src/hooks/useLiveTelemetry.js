import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { controlTelemetry, createTelemetrySession, deleteTelemetrySession, getTelemetry } from '../lib/api';
import { DEMO_VESSEL } from '../lib/maritime';

/** Poll period. The map tweens the ship between two snapshots over this time, so it moves smoothly. */
export const POLL_MS = 2500;
const RETRY_MS = 5000;
const BASE_TIME_SCALE = 3600; // simulated seconds per real second at x1 (1 real s = 1 voyage hour => ~3 min Piraeus-Rotterdam)
export const SPEED_STEPS = [1, 2, 4];

export const STATUS_LABEL = { ON_COURSE: 'On Course', WEATHER_DELAY: 'Weather Delay', ARRIVED: 'Arrived' };

/**
 * Live telemetry of the tracked vessel along the planned route.
 *
 * Starts a backend session whenever a new plan arrives, then polls it every POLL_MS (play/pause controlled).
 * Everything is cleaned up on unmount / new plan: timers cleared, in-flight request aborted, session deleted.
 * If the backend is unreachable the dock falls back to DEMO_VESSEL and the hook keeps retrying.
 *
 * @param {object|null} plan     planner.plan (needs route_coordinates, options, weather, request)
 * @param {string} profile       planner.profile: which option's speed the ship sails at
 */
export function useLiveTelemetry(plan, profile) {
  const [telemetry, setTelemetry] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [connection, setConnection] = useState('idle'); // idle | connecting | live | error
  const [error, setError] = useState(null);
  const [playing, setPlaying] = useState(true);
  const [speedMult, setSpeedMult] = useState(1);
  const [attempt, setAttempt] = useState(0); // bump to (re)create the session

  const sidRef = useRef(null);
  const speedMultRef = useRef(speedMult);
  speedMultRef.current = speedMult;

  const option = useMemo(
    () => plan?.options?.find((o) => o.name === profile) ?? plan?.options?.[0] ?? null,
    [plan, profile],
  );
  const optionSpeed = option?.speed_knots ?? null;
  const optionSpeedRef = useRef(optionSpeed);
  optionSpeedRef.current = optionSpeed;
  const appliedSpeedRef = useRef(null);

  // Never let an older response overwrite a newer snapshot of the same session.
  const accept = useCallback((snap) => {
    setTelemetry((prev) => (prev && prev.session_id === snap.session_id && snap.seq < prev.seq ? prev : snap));
    setConnection('live');
    setError(null);
  }, []);

  // ---- 1. session lifecycle: one session per plan ----
  useEffect(() => {
    if (!plan || optionSpeedRef.current == null) {
      setSessionId(null);
      setTelemetry(null);
      setConnection('idle');
      return undefined;
    }
    let cancelled = false;
    let retryTimer;
    const controller = new AbortController();
    const speed = optionSpeedRef.current;
    setTelemetry(null); // a new session starts at the origin: never show the old ship on the new route
    const request = plan.request ?? {};

    setConnection('connecting');
    createTelemetrySession(
      {
        route_coordinates: plan.route_coordinates,
        speed_knots: speed,
        max_speed_knots: request.max_speed_knots ?? 20,
        fuel_efficiency_rating: request.fuel_efficiency_rating ?? null,
        fuel_price_usd_per_ton: request.fuel_price_usd_per_ton ?? null,
        time_cost_usd_per_hour: request.time_cost_usd_per_hour ?? null,
        vessel_name: DEMO_VESSEL.name,
        weather_samples: plan.weather?.available
          ? plan.weather.samples.map((s) => ({ lon: s.lon, lat: s.lat, wind_speed_kmh: s.wind_speed_kmh }))
          : [],
        time_scale: BASE_TIME_SCALE * speedMultRef.current,
      },
      { signal: controller.signal },
    )
      .then((snap) => {
        if (cancelled) {
          deleteTelemetrySession(snap.session_id); // superseded while the request was in flight
          return;
        }
        sidRef.current = snap.session_id;
        appliedSpeedRef.current = speed;
        setTelemetry(snap);
        setSessionId(snap.session_id);
        setConnection('live');
        setError(null);
      })
      .catch((e) => {
        if (cancelled || e.name === 'AbortError') return;
        setConnection('error');
        setError(e.message);
        retryTimer = setTimeout(() => setAttempt((a) => a + 1), RETRY_MS);
      });

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(retryTimer);
      if (sidRef.current) deleteTelemetrySession(sidRef.current);
      sidRef.current = null;
      setSessionId(null);
    };
  }, [plan, attempt]);

  const finished = telemetry?.status === 'ARRIVED';

  // ---- 2. polling: recursive timeout (never two requests in flight), aborted and cleared on cleanup ----
  useEffect(() => {
    if (!sessionId || !playing || finished) return undefined;
    let cancelled = false;
    let timer;
    const controller = new AbortController();

    const poll = async (resume) => {
      try {
        // The first call after (re)starting is an empty control request: it re-bases the server clock so the time
        // spent paused is not simulated, and returns the current snapshot. After that, plain GETs.
        const snap = resume
          ? await controlTelemetry(sessionId, {}, { signal: controller.signal })
          : await getTelemetry(sessionId, { signal: controller.signal });
        if (cancelled) return;
        accept(snap);
        if (snap.status === 'ARRIVED') return; // nothing left to simulate: stop polling
      } catch (e) {
        if (cancelled || e.name === 'AbortError') return;
        if (e.status === 404) {
          setAttempt((a) => a + 1); // backend restarted / session expired: start a fresh one
          return;
        }
        setConnection('error');
        setError(e.message);
      }
      timer = setTimeout(() => poll(false), POLL_MS);
    };
    poll(true);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [sessionId, playing, finished, accept]);

  // ---- 3. demo controls ----
  const send = useCallback(
    async (body) => {
      const id = sidRef.current;
      if (!id) return;
      try {
        accept(await controlTelemetry(id, body));
      } catch (e) {
        if (e.status === 404) setAttempt((a) => a + 1);
        else {
          setConnection('error');
          setError(e.message);
        }
      }
    },
    [accept],
  );

  // Switching the cost profile mid-voyage changes the engine speed of the running session.
  useEffect(() => {
    if (!sessionId || optionSpeed == null || appliedSpeedRef.current === optionSpeed) return;
    appliedSpeedRef.current = optionSpeed;
    send({ speed_knots: optionSpeed });
  }, [sessionId, optionSpeed, send]);

  const toggle = useCallback(() => setPlaying((p) => !p), []);
  const cycleSpeed = useCallback(() => {
    const next = SPEED_STEPS[(SPEED_STEPS.indexOf(speedMultRef.current) + 1) % SPEED_STEPS.length];
    setSpeedMult(next);
    send({ time_scale: BASE_TIME_SCALE * next });
  }, [send]);
  const toggleStorm = useCallback(() => send({ storm: !telemetry?.storm_active }), [send, telemetry?.storm_active]);
  const restart = useCallback(() => {
    setPlaying(true);
    send({ restart: true });
  }, [send]);

  // The shape the dock and the map already use (DEMO_VESSEL), now fed by live data.
  const vessel = useMemo(() => {
    if (!telemetry) return { ...DEMO_VESSEL, statusCode: null, headingDeg: 0 };
    return {
      name: telemetry.vessel_name,
      status: STATUS_LABEL[telemetry.status] ?? telemetry.status,
      statusCode: telemetry.status,
      lat: telemetry.position[1],
      lon: telemetry.position[0],
      speedKnots: telemetry.sog_knots,
      burnTonsPerDay: telemetry.fuel_burn_tons_per_day,
      headingDeg: telemetry.heading_deg,
    };
  }, [telemetry]);

  return {
    vessel,
    telemetry, // full snapshot (null until the first one arrives => the UI shows demo data)
    connection,
    error,
    playing,
    finished,
    isLive: connection === 'live' && playing && !finished,
    speedMult,
    toggle,
    cycleSpeed,
    toggleStorm,
    restart,
  };
}
