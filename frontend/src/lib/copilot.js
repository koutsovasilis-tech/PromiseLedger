// Pure helpers for the AI Voyage Copilot: route context snapshot + a local fallback so the UI is usable
// before the /api/chat backend exists. No React in here.
import { fmt, fmtSigned, fmtUsd, windSeverity } from './format';

/** Compact, serialisable snapshot of what the user is looking at. Sent to the backend with every message. */
export function buildRouteContext(planner) {
  const { plan, profile, form, isStale } = planner;
  if (!plan) {
    return { hasRoute: false, origin: form.origin, destination: form.destination, blockages: form.blockages, profile };
  }
  return {
    hasRoute: true,
    isStale,
    origin: plan.originLabel,
    destination: plan.destinationLabel,
    profile,
    blockages: plan.request.active_blockages,
    distance_nm: plan.distance_nm,
    detour_active: plan.detour_active,
    baseline_distance_nm: plan.baseline_distance_nm,
    extra_distance_nm: plan.extra_distance_nm,
    blocked_chokepoints: plan.blocked_chokepoints,
    weather: plan.weather,
    params: {
      max_speed_knots: plan.request.max_speed_knots,
      fuel_price_usd_per_ton: plan.request.fuel_price_usd_per_ton,
      time_cost_usd_per_hour: plan.request.time_cost_usd_per_hour,
    },
    options: plan.options.map((o) => ({
      name: o.name,
      speed_knots: o.speed_knots,
      eta_hours: o.eta_hours,
      fuel_tons: o.fuel_tons,
      co2_emissions_tons: o.co2_emissions_tons,
      total_cost_usd: o.total_cost_usd,
    })),
  };
}

export const QUICK_PROMPTS = [
  'Compare Eco vs Standard',
  'Explain weather impact',
  'Check Suez detour',
];

const pct = (a, b) => (b ? ((a - b) / b) * 100 : NaN);

/** Deterministic answer from the context alone. Used only when the backend can't be reached. */
export function localReply(question, ctx) {
  if (!ctx.hasRoute) {
    return 'No route is planned yet. Choose an origin and destination in Route Control and press Plan Route, then ask me again.';
  }
  const q = question.toLowerCase();
  const route = `${ctx.origin} → ${ctx.destination}`;
  const eco = ctx.options.find((o) => o.name === 'ECO-FRIENDLY');
  const std = ctx.options.find((o) => o.name === 'STANDARD');
  const fast = ctx.options.find((o) => o.name === 'FASTEST');

  if (/(fast|quick|shortest|earliest)/.test(q) && fast) {
    return (
      `${route}, Fastest profile at ${fmt(fast.speed_knots, 1)} kn: ETA ${fmt(fast.eta_hours, 1)} h, ` +
      `fuel ${fmt(fast.fuel_tons, 1)} t, CO₂ ${fmt(fast.co2_emissions_tons, 1)} t, total ${fmtUsd(fast.total_cost_usd)}.` +
      (std ? ` Versus Standard: ${fmtSigned(fast.eta_hours - std.eta_hours, 1)} h, ${fmtSigned(fast.total_cost_usd - std.total_cost_usd)} USD.` : '')
    );
  }

  if (/(eco|standard|compare|budget)/.test(q) && eco && std) {
    return (
      `${route}, Eco vs Standard:\n` +
      `• Fuel ${fmt(eco.fuel_tons, 1)} t vs ${fmt(std.fuel_tons, 1)} t (${fmtSigned(pct(eco.fuel_tons, std.fuel_tons), 1)}%)\n` +
      `• CO₂ ${fmt(eco.co2_emissions_tons, 1)} t vs ${fmt(std.co2_emissions_tons, 1)} t (${fmtSigned(pct(eco.co2_emissions_tons, std.co2_emissions_tons), 1)}%)\n` +
      `• ETA ${fmt(eco.eta_hours, 1)} h vs ${fmt(std.eta_hours, 1)} h (${fmtSigned(eco.eta_hours - std.eta_hours, 1)} h)\n` +
      `• Total cost ${fmtUsd(eco.total_cost_usd)} vs ${fmtUsd(std.total_cost_usd)} (${fmtSigned(eco.total_cost_usd - std.total_cost_usd)} USD)`
    );
  }

  if (/(weather|wind|storm|sea state)/.test(q)) {
    const w = ctx.weather;
    if (!w?.available) return 'Wind data is unavailable for this route, so no weather penalty has been applied to the ETAs.';
    const sev = windSeverity(w.max_wind_speed_kmh);
    return (
      `Wind along ${route}: average ${fmt(w.wind_speed_kmh, 0)} km/h, peak ${fmt(w.max_wind_speed_kmh, 0)} km/h (${sev.label.toLowerCase()}). ` +
      `The model cuts speed made good by ${fmt(w.speed_penalty_pct, 1)}%, which is already reflected in every option's ETA and fuel figures.`
    );
  }

  if (/(suez|detour|chokepoint|blockage|reroute|panama|hormuz)/.test(q)) {
    if (ctx.detour_active) {
      return (
        `Closed passages: ${ctx.blocked_chokepoints.join(', ')}. The detour adds ${fmt(ctx.extra_distance_nm, 0)} nm ` +
        `(${fmt(ctx.baseline_distance_nm, 0)} → ${fmt(ctx.distance_nm, 0)} nm).`
      );
    }
    return (
      `No detour is active: ${route} is ${fmt(ctx.distance_nm, 0)} nm with all passages open. ` +
      `Toggle Suez in the Route Control closures and re-plan to see the extra distance.`
    );
  }

  const sel = ctx.options.find((o) => o.name === ctx.profile) ?? std;
  return (
    `${route}: ${fmt(ctx.distance_nm, 0)} nm. ` +
    (sel ? `${sel.name} profile → ETA ${fmt(sel.eta_hours, 1)} h, fuel ${fmt(sel.fuel_tons, 1)} t, total ${fmtUsd(sel.total_cost_usd)}. ` : '') +
    'Ask me to compare profiles, explain the weather impact or check a detour.'
  );
}

/** Heuristic parse of raw email text, used only when /api/extract-email isn't available yet. */
export function localExtract(text) {
  const t = text.trim();
  const email = t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
  const isAddressOnly = Boolean(email) && t === email;
  const time = t.match(/\b(\d{1,2}[:.]\d{2}|\d{1,2}\s?(?:am|pm)|\d{4}-\d{2}-\d{2})\b/i)?.[0];
  const port = t.match(/\b(?:at|to|in|port of)\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)/)?.[1];
  const reasons = [];
  if (isAddressOnly) reasons.push('Only an address was provided; paste the message body for promise details.');
  if (!port && !isAddressOnly) reasons.push('No port detected.');
  if (!time && !isAddressOnly) reasons.push('No promised time detected.');
  return {
    counterparty_name: email ? email.split('@')[1].split('.')[0].replace(/^./, (c) => c.toUpperCase()) : null,
    counterparty_type: null,
    port: port ?? null,
    promise_type: null,
    promised_time: time ?? null,
    confidence: isAddressOnly ? 0.2 : 0.55,
    needs_review: true,
    review_reasons: reasons,
  };
}
