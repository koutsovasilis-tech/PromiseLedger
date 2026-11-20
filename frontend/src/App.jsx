/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { Anchor, LogOut, PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import LoginModal from './components/LoginModal';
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

function CommandCenter({ user, onLogout }) {
  const planner = useRoutePlanner();
  const live = useLiveTelemetry(planner.plan, planner.profile);
  const [leftOpen, setLeftOpen] = useState(true);
  // Below lg the two panels cannot sit side by side, so start with only the control panel and let each open the other shut.
  const isWide = () => typeof window === 'undefined' || window.innerWidth >= 1024;
  const [rightOpen, setRightOpen] = useState(isWide);
  // AI chat lives in the bottom-right corner; the dock and the voyage panel make room while it is open.
  const [chatOpen, setChatOpen] = useState(false);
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

      {/* Left: control panel (kept mounted so form state and accordion survive collapsing) */}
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

      {/* Top-centre identity chip */}
      <header className="absolute left-1/2 top-6 z-10 hidden -translate-x-1/2 items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/90 py-2 pl-5 pr-2 shadow-2xl shadow-black/50 backdrop-blur-md md:flex">
        <Anchor className="size-4 text-cyan-300" aria-hidden="true" />
        <div className="leading-tight">
          <h1 className="text-sm font-semibold text-slate-50">Smart Maritime Operations</h1>
          <p className="max-w-48 truncate text-xs text-slate-400">{user.company}</p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Log out
        </button>
      </header>

      {/* Bottom-right: AI chat (launcher, then a window growing upward from the corner) */}
      <ChatComponent id="chat-window" open={chatOpen} onOpen={() => setChatOpen(true)} onClose={() => setChatOpen(false)} />

      {/* Telemetry dock, centred between the side gutters (clear of the chat launcher, and of the open chat from lg up) */}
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

  useEffect(() => {
    try {
      const saved = localStorage.getItem('maritime_user');
      if (saved) setUser(JSON.parse(saved));
    } catch {
      /* storage unavailable or corrupted: fall back to the login screen */
    }
  }, []);

  const handleLogin = (e) => {
    e.preventDefault();
    const known = dummyLogins.find((d) => d.email === email);
    const next = {
      email,
      company: known ? known.company : companyName || 'Independent Fleet',
      plan: known ? known.plan : 'Free Plan',
    };
    setUser(next);
    try {
      localStorage.setItem('maritime_user', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const handleLogout = () => {
    setUser(null);
    try {
      localStorage.removeItem('maritime_user');
    } catch {
      /* ignore */
    }
  };

  if (!user) {
    return (
      <LoginModal
        email={email} setEmail={setEmail}
        password={password} setPassword={setPassword}
        companyName={companyName} setCompanyName={setCompanyName}
        isRegistering={isRegistering} setIsRegistering={setIsRegistering}
        onLogin={handleLogin} dummyLogins={dummyLogins}
      />
    );
  }

  return <CommandCenter user={user} onLogout={handleLogout} />;
}