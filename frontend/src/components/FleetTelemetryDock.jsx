/* eslint-disable react/prop-types */
import { CloudLightning, Compass, FastForward, Flame, Gauge, MapPin, Pause, Play, RotateCcw, Route, Ship, Timer, Wind } from 'lucide-react';
import { fmt, fmtDuration, fmtHeading, fmtLat, fmtLon, fmtSigned } from '../lib/format';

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

const Unit = ({ children }) => <span className="text-xs font-normal text-slate-400"> {children}</span>;

/** Small square toggle used by the demo controls. */
function ControlButton({ label, onClick, active = false, disabled = false, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={`grid h-9 min-w-9 place-items-center rounded-lg border px-2 text-xs font-semibold transition-colors disabled:opacity-40 ${
        active
          ? 'border-cyan-400/70 bg-cyan-400/10 text-cyan-200'
          : 'border-slate-700 bg-slate-900/90 text-slate-200 hover:border-slate-500 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}

/** What the badge says and which colour it uses, from the live-connection state. */
function badgeFor(live) {
  if (!live) return { text: 'Demo data', tone: 'slate', pulse: false };
  if (live.connection === 'error') return { text: 'Offline · retrying', tone: 'rose', pulse: false };
  if (!live.telemetry) return { text: live.connection === 'connecting' ? 'Connecting…' : 'Demo data', tone: 'slate', pulse: false };
  if (live.finished) return { text: 'Arrived', tone: 'cyan', pulse: false };
  if (!live.playing) return { text: 'Paused', tone: 'amber', pulse: false };
  return { text: live.telemetry.source === 'feed' ? 'Live · AIS feed' : 'Live · simulation', tone: 'emerald', pulse: true };
}
const TONES = {
  slate: { text: 'text-slate-300', dot: 'bg-slate-400', border: 'border-slate-600' },
  rose: { text: 'text-rose-300', dot: 'bg-rose-400', border: 'border-rose-500/60' },
  amber: { text: 'text-amber-300', dot: 'bg-amber-400', border: 'border-amber-500/60' },
  cyan: { text: 'text-cyan-300', dot: 'bg-cyan-400', border: 'border-cyan-500/60' },
  emerald: { text: 'text-emerald-300', dot: 'bg-emerald-400', border: 'border-emerald-500/60' },
};

function LiveBadge({ badge, title }) {
  const tone = TONES[badge.tone];
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${tone.text} ${tone.border}`}
    >
      <span className="relative flex size-2" aria-hidden="true">
        {badge.pulse && <span className={`absolute inline-flex size-full rounded-full opacity-70 motion-safe:animate-ping ${tone.dot}`} />}
        <span className={`relative inline-flex size-2 rounded-full ${tone.dot}`} />
      </span>
      {badge.text}
    </span>
  );
}

/**
 * Floating status bar for the tracked vessel.
 * `vessel` is always set (live values, or DEMO_VESSEL while there is no telemetry); `live` (from useLiveTelemetry) adds
 * the extra readouts, the LIVE badge and the play/pause + demo controls. Without `live` it renders as a static dock.
 */
export default function FleetTelemetryDock({ vessel, live }) {
  const t = live?.telemetry ?? null;
  const badge = badgeFor(live);
  const statusTone = vessel.statusCode === 'WEATHER_DELAY' ? 'text-amber-300' : 'text-emerald-300';
  const isFeed = t?.source === 'feed';

  return (
    <section
      aria-label={`Fleet telemetry: ${vessel.name}`}
      className="pointer-events-auto relative flex w-max max-w-full flex-col gap-3 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/90 px-5 pb-5 pt-4 text-slate-100 shadow-2xl shadow-black/50 backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="flex items-center gap-3">
          <Ship className="size-5 text-cyan-300" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-slate-50">{vessel.name}</p>
            <p className={`text-xs font-medium ${statusTone}`} aria-live="polite">
              {vessel.status}
            </p>
          </div>
          <LiveBadge
            badge={badge}
            title={live?.error ?? (t?.feed_error ? `Feed unavailable, simulating: ${t.feed_error}` : undefined)}
          />
        </div>

        {live && (
          <div className="flex items-center gap-2" role="group" aria-label="Live telemetry controls">
            <ControlButton
              label={live.playing ? 'Pause live updates' : 'Resume live updates'}
              onClick={live.toggle}
              active={!live.playing}
              disabled={!t}
            >
              {live.playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
            </ControlButton>
            {!isFeed && (
              <>
                <ControlButton label={`Simulation speed ×${live.speedMult}. Click to change`} onClick={live.cycleSpeed} disabled={!t}>
                  <span className="flex items-center gap-1">
                    <FastForward className="size-4" aria-hidden="true" />×{live.speedMult}
                  </span>
                </ControlButton>
                <ControlButton
                  label={t?.storm_active ? 'End the storm' : 'Trigger a storm (demo)'}
                  onClick={live.toggleStorm}
                  active={Boolean(t?.storm_active)}
                  disabled={!t || live.finished}
                >
                  <CloudLightning className="size-4" aria-hidden="true" />
                </ControlButton>
              </>
            )}
            <ControlButton label="Restart voyage" onClick={live.restart} disabled={!t || isFeed}>
              <RotateCcw className="size-4" aria-hidden="true" />
            </ControlButton>
          </div>
        )}
      </div>

      <dl className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Stat icon={MapPin} label="Lat / Lon">
          {fmtLat(vessel.lat)} / {fmtLon(vessel.lon)}
        </Stat>
        <Stat icon={Gauge} label="Speed over ground">
          {fmt(vessel.speedKnots, 1)}
          <Unit>knots</Unit>
        </Stat>
        {t && (
          <Stat icon={Compass} label="Heading">
            {fmtHeading(t.heading_deg)}
          </Stat>
        )}
        <Stat icon={Flame} label="Burn rate">
          {fmt(vessel.burnTonsPerDay, 1)}
          <Unit>t/day</Unit>
        </Stat>
        {t && (
          <>
            <Stat icon={Timer} label="ETA">
              {t.status === 'ARRIVED' ? 'Arrived' : fmtDuration(t.eta_hours_remaining)}
              {t.status !== 'ARRIVED' && Math.abs(t.delay_hours) >= 0.1 && (
                <span className={`ml-1.5 text-xs font-semibold ${t.delay_hours > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                  {fmtSigned(t.delay_hours, 1)} h vs plan
                </span>
              )}
            </Stat>
            <Stat icon={Wind} label="Wind">
              {fmt(t.wind_kmh, 0)}
              <Unit>km/h</Unit>
            </Stat>
            <Stat icon={Route} label="Progress">
              {fmt(t.progress_pct, 1)}%
              <Unit>· {fmt(t.distance_remaining_nm, 0)} NM left</Unit>
            </Stat>
          </>
        )}
      </dl>

      {t && (
        <div
          role="progressbar"
          aria-label="Voyage progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(t.progress_pct)}
          className="absolute inset-x-0 bottom-0 h-[3px] bg-slate-800"
        >
          <div className="h-full bg-emerald-400 transition-[width] duration-500" style={{ width: `${t.progress_pct}%` }} />
        </div>
      )}
    </section>
  );
}