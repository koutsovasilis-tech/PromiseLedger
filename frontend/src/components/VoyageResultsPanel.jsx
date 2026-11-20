/* eslint-disable react/prop-types */
import { useId } from 'react';
import { Activity, CircleAlert, Clock, Factory, PanelRightClose, Route, TriangleAlert, Wind } from 'lucide-react';
import { PROFILES } from '../lib/maritime';
import { fmt, fmtSigned, fmtUsd, kmhToKn, windSeverity } from '../lib/format';
import { IconButton, Metric, PANEL, PANEL_INSET, PANEL_INSET_CHAT_OPEN, PanelHeader, SectionTitle } from './ui';

/** Horizontal share bar. The numbers beside it carry the meaning; colour only reinforces it. */
function Bar({ parts, label }) {
  return (
    <div role="img" aria-label={label} className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
      {parts.map((p) => (
        <span key={p.key} style={{ width: `${p.pct}%`, background: p.color }} />
      ))}
    </div>
  );
}

function Badge({ children, tone = 'cyan' }) {
  const tones = {
    cyan: 'border-cyan-400/60 text-cyan-200',
    emerald: 'border-emerald-400/60 text-emerald-200',
  };
  return (
    <span className={`rounded border px-1.5 py-0.5 text-xs font-semibold tabular-nums ${tones[tone]}`}>{children}</span>
  );
}

/* ---------- Active card sections ---------- */
function DistanceTime({ plan, option }) {
  const days = option.eta_hours / 24;
  return (
    <section aria-label="Distance and time">
      <SectionTitle icon={Clock}>Distance &amp; time</SectionTitle>
      <dl className="grid grid-cols-3 gap-4">
        <Metric label="Distance" value={fmt(plan.distance_nm, 1)} unit="NM" />
        <Metric label="ETA" value={fmt(option.eta_hours, 1)} unit="h" />
        <Metric label="ETA" value={fmt(days, 1)} unit="days" />
      </dl>
      <p className="mt-3 text-xs text-slate-400">
        Engine <span className="font-mono text-slate-200 tabular-nums">{fmt(option.speed_knots, 1)} kn</span> → made good{' '}
        <span className="font-mono text-slate-200 tabular-nums">{fmt(option.effective_speed_knots, 1)} kn</span>
      </p>
    </section>
  );
}

function Footprint({ option, standard }) {
  const showDelta = standard && standard.name !== option.name;
  const delta = (cur, ref) => (ref ? ((cur - ref) / ref) * 100 : NaN);
  return (
    <section aria-label="Ecological footprint">
      <SectionTitle icon={Factory}>Ecological footprint</SectionTitle>
      <dl className="grid grid-cols-2 gap-4">
        <Metric
          label="Fuel"
          value={fmt(option.fuel_tons, 1)}
          unit="t"
          hint={showDelta ? `${fmtSigned(delta(option.fuel_tons, standard.fuel_tons), 1)}% vs Standard` : undefined}
          tone="emerald"
        />
        <Metric
          label="CO₂ emissions"
          value={fmt(option.co2_emissions_tons, 1)}
          unit="t"
          hint={showDelta ? `${fmtSigned(delta(option.co2_emissions_tons, standard.co2_emissions_tons), 1)}% vs Standard` : undefined}
          tone="emerald"
        />
      </dl>
    </section>
  );
}

function CostBreakdown({ option, request }) {
  const fuelCost = option.fuel_cost_usd;
  const timeCost = Math.max(0, option.total_cost_usd - fuelCost);
  const total = fuelCost + timeCost || 1;
  const fuelPct = (fuelCost / total) * 100;
  const timePct = 100 - fuelPct;

  return (
    <section aria-label="Cost breakdown">
      <SectionTitle icon={Activity}>Cost breakdown</SectionTitle>
      <Bar
        label={`Fuel ${fmt(fuelPct, 0)} percent, time ${fmt(timePct, 0)} percent`}
        parts={[
          { key: 'fuel', pct: fuelPct, color: '#22d3ee' },
          { key: 'time', pct: timePct, color: '#a78bfa' },
        ]}
      />
      <ul className="mt-4 space-y-4 text-sm">
        <li>
          <div className="flex items-baseline justify-between gap-3">
            <span className="flex items-center gap-2 text-slate-300">
              <span className="size-2.5 rounded-sm bg-cyan-400" aria-hidden="true" />
              Fuel cost
              <span className="text-xs text-slate-400 tabular-nums">{fmt(fuelPct, 0)}%</span>
            </span>
            <span className="font-mono font-semibold text-slate-50 tabular-nums">{fmtUsd(fuelCost)}</span>
          </div>
          <p className="pl-4.5 font-mono text-xs text-slate-400 tabular-nums">
            {fmt(option.fuel_tons, 1)} t × {fmtUsd(request.fuel_price_usd_per_ton)}/t
          </p>
        </li>
        <li>
          <div className="flex items-baseline justify-between gap-3">
            <span className="flex items-center gap-2 text-slate-300">
              <span className="size-2.5 rounded-sm bg-violet-400" aria-hidden="true" />
              Time cost
              <span className="text-xs text-slate-400 tabular-nums">{fmt(timePct, 0)}%</span>
            </span>
            <span className="font-mono font-semibold text-slate-50 tabular-nums">{fmtUsd(timeCost)}</span>
          </div>
          <p className="pl-4.5 font-mono text-xs text-slate-400 tabular-nums">
            {fmt(option.eta_hours, 1)} h × {fmtUsd(request.time_cost_usd_per_hour)}/h
          </p>
        </li>
      </ul>
    </section>
  );
}

function WeatherImpact({ weather }) {
  if (!weather.available) {
    return (
      <section aria-label="Weather impact">
        <SectionTitle icon={Wind}>Weather impact</SectionTitle>
        <p className="flex items-start gap-2 rounded-lg border border-slate-700 bg-slate-800/40 p-4 text-xs text-slate-300">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-400" aria-hidden="true" />
          Weather feed unavailable — no speed penalty applied to this plan.
        </p>
      </section>
    );
  }
  const sev = windSeverity(weather.max_wind_speed_kmh);
  // speed_factor runs 0.75..1.0 on the backend; show where this voyage sits on that span.
  const meterPct = Math.max(0, Math.min(100, ((weather.speed_factor - 0.75) / 0.25) * 100));

  return (
    <section aria-label="Weather impact">
      <SectionTitle icon={Wind}>Weather impact</SectionTitle>
      <dl className="grid grid-cols-2 gap-4">
        <Metric label="Average wind" value={fmt(weather.wind_speed_kmh, 1)} unit="km/h" hint={`${fmt(kmhToKn(weather.wind_speed_kmh), 1)} kn`} />
        <Metric
          label="Max wind"
          value={fmt(weather.max_wind_speed_kmh, 1)}
          unit="km/h"
          hint={`${fmt(kmhToKn(weather.max_wind_speed_kmh), 1)} kn · ${sev.label}`}
        />
        <Metric label="Speed penalty" value={`−${fmt(weather.speed_penalty_pct, 1)}`} unit="%" tone={weather.speed_penalty_pct > 0 ? 'amber' : 'default'} />
        <Metric label="Speed factor" value={fmt(weather.speed_factor, 3)} unit="×" />
      </dl>
      <div className="mt-4">
        <div
          role="meter"
          aria-label="Speed factor"
          aria-valuemin={0.75}
          aria-valuemax={1}
          aria-valuenow={weather.speed_factor}
          aria-valuetext={`${fmt(weather.speed_factor, 3)} of full speed`}
          className="relative h-2 overflow-hidden rounded-full bg-slate-800"
        >
          <span className="absolute inset-y-0 left-0 rounded-full bg-amber-400" style={{ width: `${meterPct}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-xs text-slate-400 tabular-nums">
          <span>0.75×</span>
          <span>1.00×</span>
        </div>
      </div>
    </section>
  );
}

/* ---------- Profile card ---------- */
function ProfileCard({ profile, option, active, onSelect, plan, standard, cheapest, greenest, fastest, dimmed }) {
  const detailsId = useId();
  const Icon = profile.icon;
  const deltaVsBest = option.total_cost_usd - cheapest.total_cost_usd;

  return (
    <li
      className={`rounded-xl border transition-colors ${
        active ? 'border-cyan-400/70 bg-slate-800/70' : 'border-slate-700 bg-slate-900/60 hover:border-slate-500'
      } ${dimmed ? 'opacity-60' : ''}`}
    >
      <button
        type="button"
        aria-pressed={active}
        aria-controls={active ? detailsId : undefined}
        onClick={() => onSelect(profile.key)}
        className="block w-full rounded-xl p-5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Icon className={`size-4 ${active ? 'text-cyan-300' : 'text-slate-400'}`} aria-hidden="true" />
          {profile.label}
          <span className="ml-auto flex gap-1.5">
            {option.name === fastest.name && <Badge>Shortest ETA</Badge>}
            {option.name === cheapest.name && <Badge>Lowest cost</Badge>}
            {option.name === greenest.name && <Badge tone="emerald">Lowest CO₂</Badge>}
          </span>
        </span>
        <span className="mt-3 flex items-end justify-between gap-4">
          <span>
            <span className="block text-xs text-slate-400">Total cost (USD)</span>
            <span
              className={`font-mono font-bold leading-none tabular-nums ${
                active ? 'text-4xl text-cyan-300' : 'text-2xl text-slate-50'
              }`}
            >
              {fmtUsd(option.total_cost_usd)}
            </span>
          </span>
          <span className="pb-0.5 text-right font-mono text-xs text-slate-400 tabular-nums">
            {fmt(option.eta_hours / 24, 1)} d · {fmt(option.speed_knots, 1)} kn
            {deltaVsBest > 0.5 && <span className="block text-amber-300">+{fmtUsd(deltaVsBest)} vs best</span>}
          </span>
        </span>
      </button>

      {active && (
        <div id={detailsId} className="space-y-6 border-t border-slate-700 p-5">
          <DistanceTime plan={plan} option={option} />
          <Footprint option={option} standard={standard} />
          <CostBreakdown option={option} request={plan.request} />
          <WeatherImpact weather={plan.weather} />
        </div>
      )}
    </li>
  );
}

function Skeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-28 rounded-xl border border-slate-700 bg-slate-800/50 motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

/* ---------- Panel ---------- */
export default function VoyageResultsPanel({ planner, onCollapse, chatOpen = false }) {
  const { plan, loading, error, isStale, profile, setProfile } = planner;

  const options = plan ? PROFILES.map((p) => [p, plan.options.find((o) => o.name === p.key)]).filter(([, o]) => o) : [];
  const cheapest = options.length ? options.reduce((a, b) => (b[1].total_cost_usd < a[1].total_cost_usd ? b : a))[1] : null;
  const greenest = options.length ? options.reduce((a, b) => (b[1].co2_emissions_tons < a[1].co2_emissions_tons ? b : a))[1] : null;
  const fastest = options.length ? options.reduce((a, b) => (b[1].eta_hours < a[1].eta_hours ? b : a))[1] : null;
  const standard = plan?.options.find((o) => o.name === 'STANDARD');

  return (
    <aside
      aria-label="Voyage metrics"
      className={`${PANEL} ${chatOpen ? PANEL_INSET_CHAT_OPEN : PANEL_INSET} absolute right-6 z-10 flex w-[420px] max-w-[calc(100vw-3rem)] flex-col`}
    >
      <PanelHeader
        icon={Route}
        title="Voyage Metrics"
        subtitle={plan ? `${plan.originLabel} → ${plan.destinationLabel}` : 'No active plan'}
      >
        <IconButton label="Hide voyage metrics" onClick={onCollapse}>
          <PanelRightClose className="size-5" aria-hidden="true" />
        </IconButton>
      </PanelHeader>

      <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-5" aria-busy={loading}>
        <p role="status" className="sr-only">
          {loading
            ? 'Planning route'
            : plan
              ? `Route planned: ${fmt(plan.distance_nm, 0)} nautical miles. ${PROFILES.length} profiles compared.`
              : ''}
        </p>
        {isStale && !loading && (
          <p role="status" className="flex items-center gap-3 rounded-lg border border-amber-400/60 bg-amber-400/10 p-3.5 text-xs text-amber-100">
            <TriangleAlert className="size-4 shrink-0 text-amber-400" aria-hidden="true" />
            Inputs changed — results are from the previous plan. Press Plan Route to refresh.
          </p>
        )}

        {loading && !plan && <Skeleton />}

        {!loading && !plan && (
          <div className="grid place-items-center gap-3 rounded-xl border border-dashed border-slate-700 px-8 py-14 text-center">
            {error ? (
              <CircleAlert className="size-8 text-rose-300" aria-hidden="true" />
            ) : (
              <Route className="size-8 text-slate-400" aria-hidden="true" />
            )}
            <p className="text-sm font-medium text-slate-200">{error ? 'Route could not be planned' : 'Plan a route to compare profiles'}</p>
            <p className="text-xs text-slate-400">
              {error ? 'See the message beside the Plan Route button.' : 'Cost, ETA, fuel and CO₂ appear here for Standard, Fastest, Eco-Friendly and Budget-Optimized.'}
            </p>
          </div>
        )}

        {plan && (
          <>
            <dl className="grid grid-cols-2 gap-4 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
              <Metric label="Route distance" value={fmt(plan.distance_nm, 1)} unit="NM" />
              {plan.detour_active ? (
                <Metric label="Detour" value={`+${fmt(plan.extra_distance_nm, 1)}`} unit="NM" tone="amber" />
              ) : (
                <Metric label="Detour" value="None" mono={false} />
              )}
            </dl>
            <ul className="space-y-4">
              {options.map(([p, o]) => (
                <ProfileCard
                  key={p.key}
                  profile={p}
                  option={o}
                  active={profile === p.key}
                  onSelect={setProfile}
                  plan={plan}
                  standard={standard}
                  cheapest={cheapest}
                  greenest={greenest}
                  fastest={fastest}
                  dimmed={loading}
                />
              ))}
            </ul>
            <p className="px-1 pt-1 text-xs leading-relaxed text-slate-400">
              Wind is a current-conditions snapshot sampled along the route, not a forecast for each arrival time.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}