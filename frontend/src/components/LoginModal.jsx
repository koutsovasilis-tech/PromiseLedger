/* eslint-disable react/prop-types */
import { memo, useEffect, useState } from 'react';
import { Anchor, ArrowRight, Bot, Building2, Eye, EyeOff, Lock, Mail, Route, Wind } from 'lucide-react';
import { PANEL } from './ui';
import { isPremiumPlan, planDisplayName } from '../lib/auth';

/* ---------- Presentation helpers (no auth logic lives here) ---------- */

const INPUT =
  'h-11 w-full rounded-lg border border-slate-700 bg-slate-950/70 pl-10 pr-3 text-sm text-slate-50 transition-colors ' +
  'placeholder:text-slate-500 hover:border-slate-600 focus:border-cyan-400';

const FEATURES = [
  { icon: Route, title: 'Detour-aware routing', text: 'Close a chokepoint and compare the detour with the open route.' },
  { icon: Wind, title: 'Weather impact', text: 'Wind samples along the route feed speed, ETA and fuel.' },
  { icon: Bot, title: 'Live fleet and AI copilot', text: 'Follow a vessel on the map and ask questions in plain language.' },
];

// Concentric range rings, bearing ticks every 5 degrees (major every 30).
const TICKS = Array.from({ length: 72 }, (_, i) => {
  const a = (i * 5 * Math.PI) / 180;
  const major = i % 6 === 0;
  const r2 = major ? 272 : 281;
  return {
    x1: 300 + 290 * Math.sin(a),
    y1: 300 - 290 * Math.cos(a),
    x2: 300 + r2 * Math.sin(a),
    y2: 300 - r2 * Math.cos(a),
    major,
  };
});
// [x, y, pinging]: placed in the arcs that stay visible around the form card.
const BLIPS = [
  [62, 330, true],
  [262, 52, false],
  [520, 196, true],
  [330, 548, false],
  [118, 470, false],
];

/** Decorative radar: range rings, bearing ticks, a sweeping beam and a few contacts. Centred on the form card. */
const Radar = memo(function Radar({ className }) {
  return (
    <div aria-hidden="true" className={className}>
      <div className="login-sweep absolute rounded-full" style={{ inset: '1.67%' }} />
      <svg viewBox="0 0 600 600" className="absolute inset-0 size-full" fill="none" focusable="false">
        <circle cx="300" cy="300" r="290" className="stroke-slate-600" strokeWidth="1" />
        {[218, 145, 72].map((r) => (
          <circle key={r} cx="300" cy="300" r={r} className="stroke-slate-700" strokeWidth="1" strokeDasharray={r === 72 ? '2 5' : undefined} />
        ))}
        <path d="M300 10V590M10 300H590" className="stroke-slate-700" strokeWidth="1" />
        <path d="M95 95L505 505M505 95L95 505" className="stroke-slate-800" strokeWidth="1" />
        {TICKS.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className={t.major ? 'stroke-slate-500' : 'stroke-slate-700'} strokeWidth="1" />
        ))}
        {[
          ['N', 300, 54],
          ['E', 548, 304],
          ['S', 300, 552],
          ['W', 52, 304],
        ].map(([l, x, y]) => (
          <text key={l} x={x} y={y} textAnchor="middle" className="fill-slate-500 font-mono" fontSize="11">
            {l}
          </text>
        ))}
        <circle cx="300" cy="300" r="2.5" className="fill-cyan-400" />

        {BLIPS.map(([cx, cy, ping], i) => (
          <g key={`${cx}-${cy}`}>
            <circle cx={cx} cy={cy} r="3" className={ping ? 'fill-emerald-400' : 'fill-slate-500'} />
            {ping && (
              <circle cx={cx} cy={cy} r="4" strokeWidth="1.5" className="login-blip stroke-emerald-400" style={{ animationDelay: `${i * 0.9}s` }} />
            )}
          </g>
        ))}
      </svg>
    </div>
  );
});

/** Kept in its own component so the per-second tick never re-renders the form. */
function UtcClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return <span>{now.toISOString().slice(11, 19)}</span>;
}

function Field({ id, label, icon: Icon, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-medium text-slate-300">
        {label}
      </label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

/* ---------- Login view ---------- */

export default function LoginView({
  email, setEmail,
  password, setPassword,
  companyName, setCompanyName,
  isRegistering, setIsRegistering,
  onLogin, dummyLogins, loginError = ''
}) {
  const [showPassword, setShowPassword] = useState(false); // purely visual: reveals the typed text

  return (
    <main className="relative isolate flex min-h-dvh w-full items-center justify-center overflow-hidden bg-slate-950 px-6 py-10 font-sans tabular-nums text-slate-100">
      {/* Atmosphere */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="login-glow absolute inset-0" />
        <div className="login-graticule absolute inset-0" />
      </div>

      <div className="relative z-10 grid w-full max-w-6xl items-center gap-10 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-16">
        {/* Left: brand + value */}
        <section className="login-rise mx-auto w-full max-w-md lg:mx-0 lg:max-w-none">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-slate-800 bg-slate-900/90 text-cyan-300">
              <Anchor className="size-5" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <h1 className="text-sm font-semibold text-slate-50">Smart Maritime Operations</h1>
              <p className="text-xs text-slate-400">Netcompany Hackathon · Challenge 2</p>
            </div>
          </div>

          <div className="mt-16 hidden lg:block">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-cyan-300">Command center</p>
            <h2 className="mt-4 max-w-xl text-4xl font-semibold leading-[1.08] tracking-tight text-slate-50 xl:text-5xl">
              Plan every voyage around weather and closures.
            </h2>
            <p className="mt-5 max-w-md text-base leading-relaxed text-slate-400">
              Compare routes, avoid closed chokepoints and follow your fleet from one map.
            </p>
            <ul className="mt-10 grid max-w-md gap-5">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex items-start gap-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cyan-400/10 text-cyan-300">
                    <Icon className="size-4.5" aria-hidden="true" />
                  </span>
                  <div className="leading-snug">
                    <p className="text-sm font-semibold text-slate-100">{title}</p>
                    <p className="mt-0.5 text-sm text-slate-400">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-12 font-mono text-xs text-slate-500" aria-hidden="true">
              UTC <UtcClock />
            </p>
          </div>
        </section>

        {/* Right: form card, with the radar centred behind it */}
        <div className="login-rise relative mx-auto w-full max-w-md lg:mx-0 lg:max-w-none" style={{ '--login-delay': '120ms' }}>
        <Radar className="pointer-events-none absolute left-1/2 top-1/2 -z-10 size-136 -translate-x-1/2 -translate-y-1/2 opacity-40 sm:opacity-50 lg:size-224 lg:opacity-100" />
        <section className={`${PANEL} relative overflow-hidden p-6 sm:p-8`}>
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-0 h-px bg-linear-to-r from-transparent via-cyan-400/70 to-transparent" />

          <header className="mb-7">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-cyan-300">Fleet access</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50">
              {isRegistering ? 'Create your account' : 'Sign in'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-400">
              {isRegistering ? 'Register on the Free Plan to start planning voyages.' : 'Enter your credentials to open the command center.'}
            </p>
          </header>

          <form onSubmit={onLogin} className="flex flex-col gap-5">
            {isRegistering && (
              <Field id="login-company" label="Company Name" icon={Building2}>
                <input
                  id="login-company"
                  type="text"
                  placeholder="e.g. Aegean Shipping S.A."
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className={INPUT}
                />
              </Field>
            )}
            <Field id="login-email" label="Email Address" icon={Mail}>
              <input
                id="login-email"
                type="email"
                required
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field id="login-password" label="Password" icon={Lock}>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={loginError ? 'true' : undefined}
                aria-describedby={loginError ? 'login-error' : undefined}
                className={`${INPUT} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute right-0 top-0 grid size-11 place-items-center rounded-lg text-slate-400 transition-colors hover:text-slate-100"
              >
                {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
              </button>
            </Field>

            {loginError && (
              <p id="login-error" role="alert" className="-mt-2 text-sm font-medium text-rose-300">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className="group mt-1 flex h-11 items-center justify-center gap-2 rounded-lg bg-cyan-400 text-sm font-semibold text-slate-950 transition-[background-color,transform] hover:bg-cyan-300 active:translate-y-px"
            >
              {isRegistering ? 'Create Free Account' : 'Sign In'}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </button>
          </form>

          <section aria-labelledby="login-demo-heading" className="mt-7">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="h-px flex-1 bg-slate-800" />
              <h3 id="login-demo-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Demo logins for judges
              </h3>
              <span aria-hidden="true" className="h-px flex-1 bg-slate-800" />
            </div>
            <div className="mt-4 flex flex-col gap-2">
              {dummyLogins.map((d, i) => {
                const selected = email === d.email;
                const premium = isPremiumPlan(d.plan);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => { setEmail(d.email); setPassword(d.pass); }}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      selected
                        ? 'border-cyan-400/60 bg-cyan-400/5'
                        : 'border-slate-700 bg-slate-950/40 hover:border-slate-500 hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-md bg-cyan-400/10 text-cyan-300">
                      <Building2 className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-slate-100">{d.company}</span>
                        {d.plan && (
                          <span
                            className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium ${
                              premium ? 'border-cyan-400/40 text-cyan-300' : 'border-slate-700 text-slate-400'
                            }`}
                          >
                            <span className="sm:hidden">{planDisplayName(d.plan).split(' ')[0]}</span>
                            <span className="hidden sm:inline">{planDisplayName(d.plan)}</span>
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block truncate font-mono text-xs text-slate-400">{d.email}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <p className="mt-6 flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-slate-400">
            {isRegistering ? 'Already have an account?' : "Don't have an account?"}
            <button
              type="button"
              onClick={() => setIsRegistering(!isRegistering)}
              className="inline-flex min-h-11 items-center rounded px-1 font-semibold text-cyan-300 underline decoration-cyan-400/40 underline-offset-4 transition-colors hover:text-cyan-200 hover:decoration-cyan-200"
            >
              {isRegistering ? 'Sign In' : 'Register (Free Plan)'}
            </button>
          </p>
        </section>
        </div>
      </div>
    </main>
  );
}