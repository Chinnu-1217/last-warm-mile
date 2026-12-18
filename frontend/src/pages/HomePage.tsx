import { Link } from 'react-router-dom';

export default function HomePage() {
  return (
    <section className="hero">
      <h1>Who needs warmth first tonight?</h1>
      <p className="lead">
        Saw someone out in the cold? Tell us in your own words, in Hindi, English or Hinglish. We turn reports into a
        ranked list so the nearest volunteer reaches the most urgent person first.
      </p>
      <div className="hero-actions">
        <Link to="/report" className="btn btn-primary btn-lg">Report someone in need</Link>
        <Link to="/requests" className="btn btn-ghost btn-lg">I'm a volunteer</Link>
      </div>
      <ol className="steps">
        <li><strong>Report</strong>: type what you saw. No login needed.</li>
        <li><strong>Rank</strong>: cold, number of people and waiting time set the priority.</li>
        <li><strong>Respond</strong>: a verified volunteer claims the request and delivers.</li>
      </ol>
    </section>
  );
}
