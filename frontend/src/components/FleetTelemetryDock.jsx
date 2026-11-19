/* eslint-disable react/prop-types */
import { Flame, Gauge, MapPin, Ship } from 'lucide-react';
import { fmt, fmtLat, fmtLon } from '../lib/format';

function Stat({ icon: Icon, label, children }) {
  return (
    <div className="flex items-center gap-2.5">
      <Icon className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
      <div>
        <dt className="text-xs text-slate-400">{label}</dt>
        <dd className="font-mono text-sm font-semibold text-slate-50 tabular-nums">{children}</dd>
      </div>
    </div>
  );
}

/** Floating status bar for the tracked vessel. Values come from the `vessel` prop (demo data until an AIS feed exists). */
export default function FleetTelemetryDock({ vessel }) {
  return (
    <section
      aria-label={`Fleet telemetry: ${vessel.name}`}
      className="absolute bottom-4 left-1/2 z-10 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-2xl border border-slate-800 bg-slate-900/90 px-5 py-2.5 text-slate-100 shadow-2xl shadow-black/50 backdrop-blur-md"
    >
      <div className="flex items-center gap-3">
        <Ship className="size-5 text-cyan-300" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-slate-50">{vessel.name}</p>
          <p className="flex items-center gap-2 text-xs font-medium text-emerald-300">
            <span className="relative flex size-2.5" aria-hidden="true">
              <span className="absolute inline-flex size-full rounded-full bg-emerald-400 opacity-70 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
            </span>
            {vessel.status}
          </p>
        </div>
      </div>

      <span className="hidden h-8 w-px bg-slate-700 sm:block" aria-hidden="true" />

      <dl className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Stat icon={MapPin} label="Lat / Lon">
          {fmtLat(vessel.lat)} / {fmtLon(vessel.lon)}
        </Stat>
        <Stat icon={Gauge} label="Speed">
          {fmt(vessel.speedKnots, 1)} <span className="text-xs font-normal text-slate-400">knots</span>
        </Stat>
        <Stat icon={Flame} label="Burn rate">
          {fmt(vessel.burnTonsPerDay, 1)} <span className="text-xs font-normal text-slate-400">t/day</span>
        </Stat>
      </dl>
    </section>
  );
}
