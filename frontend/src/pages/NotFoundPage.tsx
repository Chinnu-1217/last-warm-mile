import { Link } from 'react-router-dom';
import Icon from '../components/Icon';

export default function NotFoundPage() {
  return (
    <div className="page page--form">
      <section className="card gate">
        <span className="gate-icon"><Icon name="map-pin" /></span>
        <h1>Page not found</h1>
        <p className="muted">This page doesn’t exist. If you were reporting someone who needs help, start again from the report form.</p>
        <div className="hero-actions">
          <Link to="/report" className="btn btn-primary"><Icon name="message" /> Report a need</Link>
          <Link to="/" className="btn btn-ghost"><Icon name="arrow-left" /> Go home</Link>
        </div>
      </section>
    </div>
  );
}
