import { NavLink, Route, Routes } from 'react-router-dom';
import CoordinatorPage from './pages/CoordinatorPage';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';
import ReportPage from './pages/ReportPage';
import RequestsPage from './pages/RequestsPage';

export default function App() {
  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="Last Warm Mile home">
          <span className="brand-flame" aria-hidden>🔥</span> Last Warm Mile
        </NavLink>
        <nav className="nav">
          <NavLink to="/report">Report</NavLink>
          <NavLink to="/requests">Volunteer</NavLink>
          <NavLink to="/coordinator">Coordinator</NavLink>
        </nav>
      </header>
      <main className="content">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/report" element={<ReportPage />} />
          <Route path="/requests" element={<RequestsPage />} />
          <Route path="/coordinator" element={<CoordinatorPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <footer className="footer">
        No photos or names of people sleeping outside. Exact locations are shown only to verified volunteers.
      </footer>
    </div>
  );
}
