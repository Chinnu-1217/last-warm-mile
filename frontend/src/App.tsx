import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import AuthControls from './components/AuthControls';
import DevIdentityPicker from './components/DevIdentityPicker';
import Icon, { BrandMark } from './components/Icon';
import AuthCallbackPage from './pages/AuthCallbackPage';
import CoordinatorPage from './pages/CoordinatorPage';
import MyClaimsPage from './pages/MyClaimsPage';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';
import ProfilePage from './pages/ProfilePage';
import ReportPage from './pages/ReportPage';
import RequestsPage from './pages/RequestsPage';
import { COGNITO_ENABLED, isVerified, useIdentity } from './lib/identity';

/**
 * Navigation follows the viewer's role (all routes stay registered, so deep links keep working):
 *   guest        → Report a need (+ volunteer sign-in in the header)
 *   unverified   → Requests, Report, Profile (pending)
 *   verified     → Find requests, My claims, Report
 *   coordinator  → the verified links + Coordinator
 * This only decides what is offered; the API enforces who may do what.
 */
function NavLinks() {
  const { identity } = useIdentity();
  const verified = isVerified(identity);
  const coordinator = Boolean(identity?.groups.includes('coordinators'));

  if (!identity) {
    return (
      <>
        <NavLink to="/report"><Icon name="message" /> Report a need</NavLink>
        {COGNITO_ENABLED ? null : <NavLink to="/requests"><Icon name="ranking" /> Requests</NavLink>}
      </>
    );
  }
  if (!verified) {
    return (
      <>
        <NavLink to="/requests"><Icon name="ranking" /> Requests</NavLink>
        <NavLink to="/report"><Icon name="message" /> Report</NavLink>
        <NavLink to="/profile"><Icon name="user" /> Profile <span className="badge" title="Waiting for verification">Pending</span></NavLink>
      </>
    );
  }
  return (
    <>
      <NavLink to="/requests"><Icon name="ranking" /> Find requests</NavLink>
      <NavLink to="/my-claims"><Icon name="hand-heart" /> My claims</NavLink>
      <NavLink to="/report"><Icon name="message" /> Report</NavLink>
      {coordinator ? <NavLink to="/coordinator"><Icon name="dashboard" /> Coordinator</NavLink> : null}
      {identity.source === 'dev' ? <NavLink to="/profile"><Icon name="user" /> Profile</NavLink> : null}
    </>
  );
}

export default function App() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="app">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand" aria-label="Last Warm Mile home">
            <BrandMark /> Last Warm Mile
          </NavLink>
          <button
            type="button"
            className="btn btn-quiet nav-toggle"
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} /> Menu
          </button>
          <div id="site-nav" className={`nav-panel${menuOpen ? ' is-open' : ''}`}>
            <nav className="nav" aria-label="Main">
              <NavLinks />
            </nav>
            <div className="nav-actions">
              <AuthControls />
              <DevIdentityPicker />
            </div>
          </div>
        </div>
      </header>
      <main className="content" id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/report" element={<ReportPage />} />
          <Route path="/requests" element={<RequestsPage />} />
          <Route path="/my-claims" element={<MyClaimsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/coordinator" element={<CoordinatorPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <p><Icon name="lock" /> No photos or names of people sleeping outside. Exact locations are shown only to verified volunteers.</p>
          <p>Last Warm Mile · Varanasi winter relief pilot</p>
        </div>
      </footer>
    </div>
  );
}
