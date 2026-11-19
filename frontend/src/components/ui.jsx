/* eslint-disable react/prop-types */
/* Small shared building blocks: panel chrome and metric tiles. */

export const PANEL =
  'bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-xl shadow-2xl shadow-black/50 text-slate-100';

export function PanelHeader({ icon: Icon, title, subtitle, children }) {
  return (
    <header className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cyan-400/10 text-cyan-300">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold tracking-wide text-slate-50">{title}</h2>
        {subtitle && <p className="truncate text-xs text-slate-400">{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}

export function SectionTitle({ icon: Icon, children, id }) {
  return (
    <h3 id={id} className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
      {Icon && <Icon className="size-4" aria-hidden="true" />}
      {children}
    </h3>
  );
}

export function IconButton({ label, onClick, children, className = '', ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid size-11 shrink-0 place-items-center rounded-lg border border-slate-700 bg-slate-900/90 text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

const TONES = {
  default: 'text-slate-50',
  cyan: 'text-cyan-300',
  amber: 'text-amber-300',
  emerald: 'text-emerald-300',
};

/** Label + big tabular value + optional unit and hint. */
export function Metric({ label, value, unit, hint, tone = 'default', mono = true }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="mt-0.5">
        <span className={`text-lg font-semibold leading-tight tabular-nums ${mono ? 'font-mono' : ''} ${TONES[tone]}`}>
          {value}
        </span>
        {unit && <span className="ml-1 text-xs text-slate-400">{unit}</span>}
        {hint && <span className="mt-0.5 block text-xs text-slate-400">{hint}</span>}
      </dd>
    </div>
  );
}
