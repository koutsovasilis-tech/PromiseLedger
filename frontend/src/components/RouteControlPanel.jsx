/* eslint-disable react/prop-types */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  CircleAlert,
  Compass,
  Loader2,
  PanelLeftClose,
  Route,
  Search,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { CHOKEPOINTS, PORT_GROUPS, PRESET_CHIPS, PROFILES } from '../lib/maritime';
import { fmt } from '../lib/format';
import InboxPanel from '../InboxPanel';
import { IconButton, PANEL, PANEL_INSET, PanelHeader, SectionTitle } from './ui';

const INPUT =
  'h-11 w-full rounded-lg border bg-slate-950/80 px-3 text-sm text-slate-100 placeholder:text-slate-400 transition-colors hover:border-slate-500';
const inputBorder = (invalid) => (invalid ? 'border-rose-400' : 'border-slate-600');

/* ---------- Port picker: searchable, grouped by region (ARIA combobox + listbox) ---------- */
const matchPort = (p, q) =>
  !q ||
  p.name.toLowerCase().includes(q) ||
  p.locode.toLowerCase().includes(q) ||
  p.country.toLowerCase().includes(q) ||
  p.aliases?.some((a) => a.toLowerCase().includes(q));

function PortPicker({ id, name, listId, value, onChange, invalid, describedBy, placeholder }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapRef = useRef(null);
  const listRef = useRef(null);

  // The text box stays a free-form "port or lat, lon" field; the list filters by what is typed. Once the value is
  // exactly a known port, show everything again so the full list is one click away.
  const query = value.trim().toLowerCase();
  const exact = PORT_GROUPS.some((g) => g.ports.some((p) => p.name.toLowerCase() === query));
  const groups = useMemo(
    () =>
      PORT_GROUPS.map((g) => ({ ...g, ports: g.ports.filter((p) => matchPort(p, exact ? '' : query)) })).filter(
        (g) => g.ports.length > 0,
      ),
    [query, exact],
  );
  const flat = useMemo(() => groups.flatMap((g) => g.ports), [groups]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (port) => {
    onChange(port.name);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (!flat.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + flat.length) % flat.length);
    } else if (e.key === 'Enter' && open && active >= 0 && flat[active]) {
      e.preventDefault(); // pick the highlighted port instead of submitting the form
      choose(flat[active]);
    } else if (e.key === 'Enter' && open) {
      setOpen(false); // let the form submit; just tuck the list away
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  let idx = -1;
  return (
    <div
      ref={wrapRef}
      className="relative"
      onBlur={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget)) setOpen(false); // Tab / click away closes the list
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input
        id={id}
        name={name}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        className={`${INPUT} pl-9 pr-9 ${inputBorder(invalid)}`}
      />
      <ChevronDown
        className={`pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400 transition-transform duration-150 ease-out ${open ? 'rotate-180' : ''}`}
        aria-hidden="true"
      />

      {open && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Ports"
          className="combo-list anim-pop absolute inset-x-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto overscroll-contain rounded-lg border border-slate-700 bg-slate-900 py-1 shadow-2xl shadow-black/60"
        >
          {flat.length === 0 && (
            <p className="px-3 py-3 text-xs text-slate-400">No matching port. You can still type "lat, lon".</p>
          )}
          {groups.map((g) => (
            <div key={g.region} role="group" aria-label={g.region}>
              <p className="sticky top-0 z-10 bg-slate-900/95 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 backdrop-blur-sm">
                {g.region}
              </p>
              {g.ports.map((p) => {
                idx += 1;
                const i = idx;
                const selected = p.name.toLowerCase() === value.trim().toLowerCase();
                return (
                  <div
                    key={p.name}
                    id={`${listId}-${i}`}
                    data-idx={i}
                    role="option"
                    aria-selected={selected}
                    onMouseDown={(e) => e.preventDefault()} // keep focus in the input so blur never eats the click
                    onClick={() => choose(p)}
                    onPointerEnter={() => setActive(i)}
                    className={`flex min-h-10 cursor-pointer items-center gap-3 px-3 text-sm transition-colors duration-150 ease-out ${
                      i === active ? 'bg-slate-800 text-slate-50' : 'text-slate-200'
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {p.name}
                      <span className="ml-2 text-xs text-slate-400">{p.country}</span>
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">{p.locode}</span>
                    {selected && <Check className="size-4 shrink-0 text-cyan-300" aria-hidden="true" />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Origin / destination ---------- */
function LocationField({ label, name, value, onChange, error, resolved }) {
  const id = useId();
  const listId = `${id}-ports`;
  const errId = `${id}-err`;
  const showResolved = resolved && !resolved.error;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-300">
        {label}
      </label>
      <PortPicker
        id={id}
        name={name}
        listId={listId}
        value={value}
        onChange={onChange}
        invalid={Boolean(error)}
        describedBy={error ? errId : undefined}
        placeholder="Search a port or enter lat, lon"
      />
      {error ? (
        <p id={errId} className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-300">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : (
        showResolved && (
          <p className="anim-pop mt-1.5 font-mono text-xs text-slate-400 tabular-nums">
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
              className={`h-9 rounded-md border px-3 text-xs font-medium ${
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
      className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-700 bg-slate-950/70 p-1.5"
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
            className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-md px-1.5 py-2 text-center text-xs font-medium leading-tight ${
              checked
                ? 'bg-cyan-400 text-slate-950'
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
      className="anim-pop flex items-center gap-4 rounded-lg border border-amber-400/70 bg-amber-400/10 p-4"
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
          className={`size-4 text-slate-400 transition-transform duration-150 ease-out ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      <div id={panelId} data-open={expanded} className="collapsible">
      <div className="collapsible-inner">
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 border-t border-slate-700 p-4">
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
      </div>
      </div>
    </section>
  );
}

/* ---------- Panel ---------- */
export default function RouteControlPanel({ planner, onCollapse, open = true }) {
  const {
    form, setField, setParam, swapEndpoints, toggleChokepoint,
    profile, setProfile, validation, showErrors, plan, loading, error, isStale, submit,
  } = planner;
  const errors = validation.errors;
  const profileLabelId = useId();

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      aria-label="Route control panel"
      data-open={open}
      data-side="left"
      className={`${PANEL} ${PANEL_INSET} floating-panel absolute left-6 z-10 flex w-96 max-w-[calc(100vw-3rem)] flex-col`}
    >
      <PanelHeader icon={Compass} title="Route Control" subtitle="Plan · compare · avoid chokepoints">
        <IconButton label="Hide control panel" onClick={onCollapse}>
          <PanelLeftClose className="size-5" aria-hidden="true" />
        </IconButton>
      </PanelHeader>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">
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