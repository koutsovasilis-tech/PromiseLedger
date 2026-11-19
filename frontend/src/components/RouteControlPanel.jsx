/* eslint-disable react/prop-types */
import { useId, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  CircleAlert,
  Compass,
  Loader2,
  PanelLeftClose,
  Route,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { CHOKEPOINTS, PORTS, PRESET_CHIPS, PROFILES } from '../lib/maritime';
import { fmt } from '../lib/format';
import InboxPanel from '../InboxPanel';
import { IconButton, PANEL, PANEL_INSET, PanelHeader, SectionTitle } from './ui';

const INPUT =
  'h-11 w-full rounded-lg border bg-slate-950/80 px-3 text-sm text-slate-100 placeholder:text-slate-400 transition-colors hover:border-slate-500';
const inputBorder = (invalid) => (invalid ? 'border-rose-400' : 'border-slate-600');

/* ---------- Origin / destination ---------- */
function LocationField({ label, name, value, onChange, error, resolved, listId }) {
  const id = useId();
  const errId = `${id}-err`;
  const showResolved = resolved && !resolved.error;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-300">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="text"
        list={listId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        placeholder="Port or lat, lon — e.g. 37.94, 23.64"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errId : undefined}
        className={`${INPUT} ${inputBorder(error)}`}
      />
      {error ? (
        <p id={errId} className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-300">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : (
        showResolved && (
          <p className="mt-1.5 font-mono text-xs text-slate-400 tabular-nums">
            {resolved.lat.toFixed(3)}°, {resolved.lon.toFixed(3)}°
          </p>
        )
      )}
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`${label} presets`}>
        {PRESET_CHIPS.map((p) => {
          const active = value.trim().toLowerCase() === p.toLowerCase();
          return (
            <button
              key={p}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(p)}
              className={`h-9 rounded-md border px-3 text-xs font-medium transition-colors ${
                active
                  ? 'border-cyan-400 bg-cyan-400/15 text-cyan-200'
                  : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-500 hover:text-slate-100'
              }`}
            >
              {p}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Segmented control (radiogroup with roving tabindex + arrow keys) ---------- */
function Segmented({ labelId, options, value, onChange }) {
  const refs = useRef([]);
  const onKeyDown = (e, index) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].key);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-700 bg-slate-950/70 p-1.5"
    >
      {options.map((o, i) => {
        const checked = o.key === value;
        const Icon = o.icon;
        return (
          <button
            key={o.key}
            ref={(el) => (refs.current[i] = el)}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-md px-1.5 py-2 text-center text-xs font-medium leading-tight transition-colors ${
              checked
                ? 'bg-cyan-400 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <Icon className="size-4" aria-hidden="true" />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Chokepoint switch ---------- */
function ChokepointSwitch({ label, checked, onToggle }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-sm transition-colors ${
        checked
          ? 'border-amber-400/70 bg-amber-400/10 text-amber-100'
          : 'border-slate-700 bg-slate-800/50 text-slate-200 hover:border-slate-500'
      }`}
    >
      <span className="truncate">{label}</span>
      <span
        aria-hidden="true"
        className={`relative h-6 w-10 shrink-0 rounded-full border transition-colors ${
          checked ? 'border-amber-300 bg-amber-400' : 'border-slate-500 bg-slate-700'
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 size-4.5 rounded-full transition-transform ${
            checked ? 'translate-x-4 bg-slate-950' : 'bg-slate-200'
          }`}
        />
      </span>
    </button>
  );
}

/* ---------- Detour alert badge ---------- */
function DetourBadge({ closedCount, plan, isStale, loading }) {
  if (closedCount === 0) return null;
  const fresh = plan && !isStale && !loading;

  let title = 'DETOUR ACTIVE';
  let value = '+— NM';
  let detail = 'Plan the route to calculate the extra distance.';
  let live = false;

  if (fresh && plan.detour_active) {
    value = `+${fmt(plan.extra_distance_nm, 1)} NM`;
    detail = `${fmt(plan.distance_nm, 1)} NM vs ${fmt(plan.baseline_distance_nm, 1)} NM unrestricted`;
    live = true;
  } else if (fresh) {
    title = 'NO DETOUR NEEDED';
    value = '+0 NM';
    detail = 'The closed chokepoints are not on this route.';
  }

  return (
    <div
      role="status"
      className="flex items-center gap-4 rounded-lg border border-amber-400/70 bg-amber-400/10 p-4"
    >
      <TriangleAlert className="size-6 shrink-0 text-amber-400" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold tracking-wider text-amber-300">
          {title}
          <span className="ml-2 font-medium text-amber-200/80">
            · {closedCount} closed
          </span>
        </p>
        <p className="mt-1 text-xs text-amber-100/80">{detail}</p>
      </div>
      <p
        className={`shrink-0 font-mono text-xl font-semibold tabular-nums ${live ? 'text-amber-300' : 'text-amber-300/60'}`}
      >
        {value}
      </p>
    </div>
  );
}

/* ---------- Advanced parameters ---------- */
function ParamField({ label, unit, name, value, onChange, error, hint }) {
  const id = useId();
  const descId = `${id}-desc`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-300">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={descId}
          className={`${INPUT} pr-16 text-right font-mono tabular-nums ${inputBorder(error)}`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-400">
          {unit}
        </span>
      </div>
      <p id={descId} className={`mt-1.5 text-xs ${error ? 'text-rose-300' : 'text-slate-400'}`}>
        {error || hint}
      </p>
    </div>
  );
}

function AdvancedParameters({ params, setParam, errors, showErrors }) {
  const hasError = showErrors && ['maxSpeed', 'fuelPrice', 'timeCost', 'rating'].some((k) => errors[k]);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const expanded = open || hasError;
  const err = (k) => (showErrors ? errors[k] : undefined);

  return (
    <section aria-label="Advanced parameters" className="rounded-lg border border-slate-700 bg-slate-800/30">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full items-center gap-3 rounded-lg px-4 text-left text-sm font-medium text-slate-200 hover:bg-slate-800/60"
      >
        <SlidersHorizontal className="size-4 text-slate-400" aria-hidden="true" />
        <span className="flex-1">Advanced parameters</span>
        {hasError && <span className="text-xs text-rose-300">Fix errors</span>}
        <ChevronDown
          className={`size-4 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      <div id={panelId} hidden={!expanded} className="grid grid-cols-2 gap-x-4 gap-y-5 border-t border-slate-700 p-4">
        <ParamField
          label="Max speed"
          unit="kn"
          name="max_speed_knots"
          value={params.maxSpeed}
          onChange={(v) => setParam('maxSpeed', v)}
          error={err('maxSpeed')}
          hint="max_speed_knots"
        />
        <ParamField
          label="Fuel price"
          unit="USD/t"
          name="fuel_price_usd_per_ton"
          value={params.fuelPrice}
          onChange={(v) => setParam('fuelPrice', v)}
          error={err('fuelPrice')}
          hint="fuel_price_usd_per_ton"
        />
        <ParamField
          label="Time cost"
          unit="USD/h"
          name="time_cost_usd_per_hour"
          value={params.timeCost}
          onChange={(v) => setParam('timeCost', v)}
          error={err('timeCost')}
          hint="time_cost_usd_per_hour"
        />
        <ParamField
          label="Fuel efficiency"
          unit="0–100"
          name="fuel_efficiency_rating"
          value={params.rating}
          onChange={(v) => setParam('rating', v)}
          error={err('rating')}
          hint="100 = 50% lower burn"
        />
      </div>
    </section>
  );
}

/* ---------- Panel ---------- */
export default function RouteControlPanel({ planner, onCollapse }) {
  const {
    form, setField, setParam, swapEndpoints, toggleChokepoint,
    profile, setProfile, validation, showErrors, plan, loading, error, isStale, submit,
  } = planner;
  const errors = validation.errors;
  const profileLabelId = useId();
  const portsListId = useId();

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      aria-label="Route control panel"
      className={`${PANEL} ${PANEL_INSET} absolute left-6 z-10 flex w-96 max-w-[calc(100vw-3rem)] flex-col`}
    >
      <PanelHeader icon={Compass} title="Route Control" subtitle="Plan · compare · avoid chokepoints">
        <IconButton label="Hide control panel" onClick={onCollapse}>
          <PanelLeftClose className="size-5" aria-hidden="true" />
        </IconButton>
      </PanelHeader>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">
        <datalist id={portsListId}>
          {PORTS.map((p) => (
            <option key={p.name} value={p.name} />
          ))}
        </datalist>

        {/* Route inputs */}
        <section aria-labelledby="route-title">
          <SectionTitle id="route-title" icon={Route}>Route</SectionTitle>
          <div className="space-y-3">
            <LocationField
              label="Origin"
              name="origin"
              value={form.origin}
              onChange={(v) => setField('origin', v)}
              error={showErrors ? errors.origin : undefined}
              resolved={validation.origin}
              listId={portsListId}
            />
            <div className="flex justify-center">
              <button
                type="button"
                aria-label="Swap origin and destination"
                title="Swap origin and destination"
                onClick={swapEndpoints}
                className="grid size-11 place-items-center rounded-full border border-slate-700 bg-slate-800/60 text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100"
              >
                <ArrowUpDown className="size-4" aria-hidden="true" />
              </button>
            </div>
            <LocationField
              label="Destination"
              name="destination"
              value={form.destination}
              onChange={(v) => setField('destination', v)}
              error={showErrors ? errors.destination : undefined}
              resolved={validation.destination}
              listId={portsListId}
            />
          </div>
        </section>

        {/* Profile */}
        <section>
          <SectionTitle id={profileLabelId}>Profile</SectionTitle>
          <Segmented labelId={profileLabelId} options={PROFILES} value={profile} onChange={setProfile} />
        </section>

        {/* Chokepoints */}
        <section aria-labelledby="chokepoints-title">
          <SectionTitle id="chokepoints-title" icon={TriangleAlert}>Chokepoints &amp; detours</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            {CHOKEPOINTS.map((c) => (
              <ChokepointSwitch
                key={c.key}
                label={c.label}
                checked={form.blockages.includes(c.key)}
                onToggle={() => toggleChokepoint(c.key)}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-400">Switch on to treat a chokepoint as closed.</p>
          <div className="mt-4">
            <DetourBadge closedCount={form.blockages.length} plan={plan} isStale={isStale} loading={loading} />
          </div>
        </section>

        <AdvancedParameters params={form.params} setParam={setParam} errors={errors} showErrors={showErrors} />

        <InboxPanel />
      </div>

      <footer className="space-y-3 border-t border-slate-800 p-5">
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-400/60 bg-rose-950/60 p-3.5 text-xs text-rose-200"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        <button
          type="submit"
          disabled={loading}
          aria-busy={loading}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-cyan-400 text-sm font-bold tracking-wide text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-wait disabled:bg-cyan-400/70"
        >
          {loading ? (
            <>
              <Loader2 className="size-5 motion-safe:animate-spin" aria-hidden="true" />
              Planning route…
            </>
          ) : (
            <>
              <Route className="size-5" aria-hidden="true" />
              Plan Route
            </>
          )}
        </button>
      </footer>
    </form>
  );
}