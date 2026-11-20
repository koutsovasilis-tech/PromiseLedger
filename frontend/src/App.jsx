/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { Anchor, Crown, LogOut, PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import LoginModal from './components/LoginModal';
import UpgradeModal from './components/UpgradeModal';
import RouteControlPanel from './components/RouteControlPanel';
import MaritimeMap from './components/MaritimeMap';
import VoyageResultsPanel from './components/VoyageResultsPanel';
import FleetTelemetryDock from './components/FleetTelemetryDock';
import ChatComponent from './components/ChatComponent';
import { IconButton } from './components/ui';
import { useRoutePlanner } from './hooks/useRoutePlanner';
import { useLiveTelemetry } from './hooks/useLiveTelemetry';

const dummyLogins = [
  { email: 'bluestar@maritime.gr', pass: '1234', company: 'Blue Star Ferries', plan: 'Free Plan' },
  { email: 'lng.athena@energy.com', pass: '1234', company: 'LNG Athena Corp', plan: 'Enterprise Premium ($499/mo)' },
  { email: 'zeus.bulk@shipping.gr', pass: '1234', company: 'Zeus Bulk Carriers', plan: 'Free Plan' },
];

const UPGRADED_KEY = 'maritime_upgraded_emails';
const normEmail = (e) => String(e || '').trim().toLowerCase();

function loadUpgradedEmails() {
  try {
    const raw = JSON.parse(localStorage.getItem(UPGRADED_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(normEmail) : [];
  } catch {
    return [];
  }
}

function CommandCenter({ user, onLogout, onOpenUpgrade }) {
  const planner = useRoutePlanner();
  const live = useLiveTelemetry(planner.plan, planner.profile);
  const [leftOpen, setLeftOpen] = useState(true);
  const isWide = () => typeof window === 'undefined' || window.innerWidth >= 1024;
  const [rightOpen, setRightOpen] = useState(isWide);
  const [chatOpen, setChatOpen] = useState(false);

  const isPremium = Boolean(user.plan && user.plan.includes('Premium'));

  const showLeft = () => {
    setLeftOpen(true);
    if (!isWide()) setRightOpen(false);
  };
  const showRight = () => {
    setRightOpen(true);
    if (!isWide()) setLeftOpen(false);
  };

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-slate-950 font-sans text-slate-100 tabular-nums">
      <MaritimeMap
        plan={planner.plan}
        baseline={planner.baseline}
        planner={planner}
        vessel={live.vessel}
        live={live}
        panelsOpen={{ left: leftOpen, right: rightOpen }}
      />

      {/* Left: control panel */}
      <div className={leftOpen ? 'contents' : 'hidden'}>
        <RouteControlPanel planner={planner} onCollapse={() => setLeftOpen(false)} />
      </div>
      {!leftOpen && (
        <IconButton label="Show control panel" onClick={showLeft} className="absolute left-6 top-6 z-10">
          <PanelLeftOpen className="size-5" aria-hidden="true" />
        </IconButton>
      )}

      {/* Right: results */}
      <div className={rightOpen ? 'contents' : 'hidden'}>
        <VoyageResultsPanel planner={planner} onCollapse={() => setRightOpen(false)} chatOpen={chatOpen} />
      </div>
      {!rightOpen && (
        <IconButton label="Show voyage metrics" onClick={showRight} className="absolute right-6 top-6 z-10">
          <PanelRightOpen className="size-5" aria-hidden="true" />
        </IconButton>
      )}

      {/* Top-centre identity chip + Plan / Upgrade */}
      <header className="absolute left-1/2 top-6 z-10 hidden -translate-x-1/2 items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/90 py-2 pl-5 pr-2 shadow-2xl shadow-black/50 backdrop-blur-md md:flex">
        <Anchor className="size-4 shrink-0 text-cyan-300" aria-hidden="true" />
        <div className="leading-tight">
          <h1 className="text-sm font-semibold text-slate-50">Smart Maritime Operations</h1>
          <p className="flex items-center gap-2 text-xs text-slate-400">
            <span className="max-w-40 truncate">{user.company}</span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                isPremium
                  ? 'border-cyan-400/50 bg-cyan-400/10 text-cyan-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300'
              }`}
            >
              {isPremium ? 'Enterprise Premium' : 'Free Plan'}
            </span>
          </p>
        </div>

        {!isPremium && (
          <button
            type="button"
            onClick={onOpenUpgrade}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-400 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-300"
          >
            <Crown className="size-4" aria-hidden="true" />
            Upgrade
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="flex h-11 shrink-0 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Log out
        </button>
      </header>

      {/* Bottom-right: AI chat */}
      <ChatComponent id="chat-window" open={chatOpen} onOpen={() => setChatOpen(true)} onClose={() => setChatOpen(false)} />

      {/* Telemetry dock */}
      <div
        className={`pointer-events-none absolute bottom-6 left-[5.5rem] right-[5.5rem] z-10 flex justify-center ${
          chatOpen ? 'lg:left-6 lg:right-[27rem]' : ''
        }`}
      >
        <FleetTelemetryDock vessel={live.vessel} live={live} />
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [toast, setToast] = useState('');
  // Upgraded accounts live in their own storage key so logging out (which clears
  // `maritime_user`) or reloading the page never drops a paid plan.
  const [upgradedEmails, setUpgradedEmails] = useState(loadUpgradedEmails);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('maritime_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        setUser(parsed);
        if (parsed?.email && parsed?.plan?.includes('Premium')) {
          const key = normEmail(parsed.email);
          setUpgradedEmails((prev) => (prev.includes(key) ? prev : [...prev, key]));
        }
      }
    } catch {
      /* storage unavailable or corrupted */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(UPGRADED_KEY, JSON.stringify(upgradedEmails));
    } catch {
      /* ignore */
    }
  }, [upgradedEmails]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const accounts = dummyLogins.map((d) =>
    upgradedEmails.includes(normEmail(d.email))
      ? { ...d, plan: 'Enterprise Premium ($499/mo)' }
      : d,
  );

  const persistUser = (next) => {
    setUser(next);
    try {
      if (next) localStorage.setItem('maritime_user', JSON.stringify(next));
      else localStorage.removeItem('maritime_user');
    } catch {
      /* ignore */
    }
  };

  const handleLogin = (e) => {
    e.preventDefault();
    const known = accounts.find((d) => normEmail(d.email) === normEmail(email));
    const isUpgraded = upgradedEmails.includes(normEmail(email));
    persistUser({
      email: email.trim(),
      company: known ? known.company : companyName || 'Independent Fleet',
      plan: isUpgraded ? 'Enterprise Premium ($499/mo)' : (known ? known.plan : 'Free Plan'),
    });
  };

  const handleLogout = () => {
    setShowUpgradeModal(false);
    persistUser(null);
  };

  const confirmUpgrade = () => {
    const key = normEmail(user.email);
    setUpgradedEmails((prev) => (prev.includes(key) ? prev : [...prev, key]));
    persistUser({ ...user, plan: 'Enterprise Premium ($499/mo)' });
    setShowUpgradeModal(false);
    setToast('Account upgraded to Enterprise Premium.');
  };

  if (!user) {
    return (
      <LoginModal
        email={email} setEmail={setEmail}
        password={password} setPassword={setPassword}
        companyName={companyName} setCompanyName={setCompanyName}
        isRegistering={isRegistering} setIsRegistering={setIsRegistering}
        onLogin={handleLogin} dummyLogins={accounts}
      />
    );
  }

  return (
    <>
      <CommandCenter
        user={user}
        onLogout={handleLogout}
        onOpenUpgrade={() => setShowUpgradeModal(true)}
      />
      <UpgradeModal
        isOpen={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        companyName={user.company}
        onConfirm={confirmUpgrade}
      />
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 rounded-xl border border-emerald-400/60 bg-slate-900/95 px-4 py-3 text-sm font-medium text-emerald-200 shadow-2xl"
        >
          {toast}
        </div>
      )}
    </>
  );
}