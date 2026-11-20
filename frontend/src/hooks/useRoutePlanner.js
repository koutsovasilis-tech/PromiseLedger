import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { planTrip } from '../lib/api';
import { DEFAULT_PARAMS, parseParams, resolveLocation } from '../lib/maritime';

/**
 * Owns the whole route-planning workflow so the four UI components stay presentational.
 *
 *  form          what the user typed (strings, so partially typed input is never clobbered)
 *  plan          last successful POST /trips/plan response + the request it was made with
 *  baseline      route coordinates WITHOUT the closures, fetched only when a detour is active so the map can
 *                draw just the diverging stretch dashed amber (the API returns a single polyline)
 *  isStale       the form differs from the request `plan` was computed for
 */
export function useRoutePlanner() {
  const [form, setForm] = useState({
    origin: 'Piraeus',
    destination: 'Rotterdam',
    blockages: [],
    params: DEFAULT_PARAMS,
  });
  const [profile, setProfile] = useState('STANDARD');
  const [plan, setPlan] = useState(null);
  const [baseline, setBaseline] = useState({ status: 'idle', coords: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showErrors, setShowErrors] = useState(false);
  const abortRef = useRef(null);

  const setField = useCallback((name, value) => setForm((f) => ({ ...f, [name]: value })), []);
  const setParam = useCallback(
    (name, value) => setForm((f) => ({ ...f, params: { ...f.params, [name]: value } })),
    [],
  );
  const swapEndpoints = useCallback(
    () => setForm((f) => ({ ...f, origin: f.destination, destination: f.origin })),
    [],
  );
  const toggleChokepoint = useCallback(
    (key) =>
      setForm((f) => ({
        ...f,
        blockages: f.blockages.includes(key) ? f.blockages.filter((b) => b !== key) : [...f.blockages, key],
      })),
    [],
  );

  // Live validation of the current form.
  const validation = useMemo(() => {
    const origin = resolveLocation(form.origin);
    const destination = resolveLocation(form.destination);
    const { values, errors: paramErrors } = parseParams(form.params);
    const errors = { ...paramErrors };
    if (origin.error) errors.origin = origin.error;
    if (destination.error) errors.destination = destination.error;
    if (!origin.error && !destination.error && origin.lat === destination.lat && origin.lon === destination.lon) {
      errors.destination = 'Destination must differ from the origin.';
    }
    return { origin, destination, values, errors, valid: Object.keys(errors).length === 0 };
  }, [form]);

  const buildPayload = useCallback(() => {
    const { origin, destination, values } = validation;
    return {
      origin: [origin.lon, origin.lat],
      destination: [destination.lon, destination.lat],
      active_blockages: [...form.blockages].sort(),
      max_speed_knots: values.maxSpeed,
      fuel_efficiency_rating: values.rating,
      fuel_price_usd_per_ton: values.fuelPrice,
      time_cost_usd_per_hour: values.timeCost,
    };
  }, [validation, form.blockages]);

  const submit = useCallback(async () => {
    setShowErrors(true);
    if (!validation.valid) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const payload = buildPayload();
    setLoading(true);
    setError(null);
    try {
      const result = await planTrip(payload, { signal: controller.signal });
      setPlan({
        ...result,
        request: payload,
        requestKey: JSON.stringify(payload),
        originLabel: validation.origin.label,
        destinationLabel: validation.destination.label,
        planId: Date.now(),
      });
      setLoading(false);

      if (result.detour_active) {
        setBaseline({ status: 'loading', coords: null });
        try {
          const base = await planTrip({ ...payload, active_blockages: [] }, { signal: controller.signal });
          setBaseline({ status: 'ready', coords: base.route_coordinates });
        } catch (e) {
          if (e.name !== 'AbortError') setBaseline({ status: 'error', coords: null });
        }
      } else {
        setBaseline({ status: 'idle', coords: null });
      }
    } catch (e) {
      if (e.name === 'AbortError') return; // superseded by a newer request
      setPlan(null); // never show a stale route next to an error
      setBaseline({ status: 'idle', coords: null });
      setError(e.message);
      setLoading(false);
    }
  }, [validation, buildPayload]);

  // Plan the default route once on mount so the map is never empty. Aborting on cleanup keeps StrictMode honest.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    submitRef.current();
    return () => abortRef.current?.abort();
  }, []);

  const currentKey = validation.valid ? JSON.stringify(buildPayload()) : null;
  const isStale = Boolean(plan) && plan.requestKey !== currentKey;

  return {
    form,
    setField,
    setParam,
    swapEndpoints,
    toggleChokepoint,
    profile,
    setProfile,
    validation,
    showErrors,
    plan,
    baseline,
    loading,
    error,
    isStale,
    submit,
  };
}
