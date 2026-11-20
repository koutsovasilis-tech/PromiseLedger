/**
 * Session + plan storage helpers (single source of truth for "who is logged in" and "what plan they are on").
 *
 * Plans are normalised to one of two canonical keys so no component ever has to string-match a display label:
 *   PLAN.FREE    = 'free'
 *   PLAN.PREMIUM = 'premium'
 *
 * Only identity + canonical plan are persisted. Credentials are never stored.
 */

export const PLAN = Object.freeze({ FREE: 'free', PREMIUM: 'premium' });

const SESSION_KEY = 'maritime_user';
// Every auth / plan related key this app has used or could plausibly use. Cleared on logout in BOTH storages.
const AUTH_KEY_PATTERN = /^maritime_(user|session|auth|plan|premium|tier)/i;

/** Accepts 'premium', 'Enterprise Premium ($499/mo)', 'enterprise', ... -> 'premium'. Anything else -> 'free'. */
export function normalizePlan(raw) {
  if (raw === PLAN.PREMIUM) return PLAN.PREMIUM;
  if (typeof raw === 'string' && /premium|enterprise/i.test(raw)) return PLAN.PREMIUM;
  return PLAN.FREE;
}

export const isPremiumPlan = (raw) => normalizePlan(raw) === PLAN.PREMIUM;

/** Short human label, price suffix stripped: 'Enterprise Premium' | 'Free Plan'. */
export const planDisplayName = (raw) => (isPremiumPlan(raw) ? 'Enterprise Premium' : 'Free Plan');

export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();

function stores() {
  const list = [];
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const store = window[name];
      if (store) list.push(store);
    } catch {
      /* storage blocked (privacy mode / sandboxed iframe) */
    }
  }
  return list;
}

/** Removes every auth/plan key from localStorage AND sessionStorage. Never throws. */
export function clearSession() {
  for (const store of stores()) {
    try {
      const doomed = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && (key === SESSION_KEY || AUTH_KEY_PATTERN.test(key))) doomed.push(key);
      }
      doomed.forEach((key) => store.removeItem(key));
    } catch {
      /* ignore */
    }
  }
}

/**
 * Reads and validates the stored session. Returns { email, company, plan } or null.
 * Corrupt / unexpected data is wiped instead of trusted; legacy plan labels are normalised.
 */
export function readSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const email = normalizeEmail(parsed?.email);
    if (!parsed || typeof parsed !== 'object' || !email) {
      clearSession();
      return null;
    }
    const company = typeof parsed.company === 'string' && parsed.company.trim() ? parsed.company : 'Independent Fleet';
    return { email, company, plan: normalizePlan(parsed.plan) };
  } catch {
    clearSession();
    return null;
  }
}

/** Persists a session (identity + canonical plan only). Passing null clears everything. Returns false if storage failed. */
export function writeSession(session) {
  if (!session) {
    clearSession();
    return true;
  }
  try {
    window.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ email: session.email, company: session.company, plan: normalizePlan(session.plan) }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Keeps other tabs in sync (logout / upgrade in one tab is reflected in the rest). Returns an unsubscribe fn. */
export function subscribeToSession(onChange) {
  const handler = (e) => {
    // e.key === null means storage.clear() was called
    if (e.key === null || e.key === SESSION_KEY) onChange(readSession());
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
