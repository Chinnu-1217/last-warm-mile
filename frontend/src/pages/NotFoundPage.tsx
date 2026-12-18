import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="card">
      <h1>Page not found</h1>
      <Link to="/" className="btn btn-ghost">Go home</Link>
    </section>
  );
}
