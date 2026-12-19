import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import VolunteerEntry from '../components/VolunteerEntry';

const STEPS = [
  { icon: 'message', title: 'Report', text: 'Type or speak what you saw, in Hindi, English or Hinglish, and say where.' },
  { icon: 'ranking', title: 'Prioritize', text: 'Cold, group size, waiting time and repeat reports set a priority you can inspect.' },
  { icon: 'hand-heart', title: 'Deliver', text: 'A verified volunteer claims the request, collects supplies and confirms delivery.' },
] as const;

export default function HomePage() {
  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="enter-once">
          <p className="kicker"><Icon name="snowflake" /> Varanasi winter relief</p>
          <h1 id="home-title">No one should be left <em>in the cold.</em></h1>
          <p className="lead">Tell us where someone needs help in Varanasi. Nearby volunteers can see what’s needed and respond.</p>
          <div className="hero-actions">
            <Link to="/report" className="btn btn-primary btn-lg"><Icon name="map-pin" /> Report a need</Link>
            <VolunteerEntry className="btn btn-ghost btn-lg" />
          </div>
          <p className="hero-note"><Icon name="shield-check" /> No sign-in needed to report.</p>
        </div>
        <figure className="hero-art">
          <picture>
            <source type="image/webp" media="(max-width: 800px)" srcSet="/assets/varanasi-winter-720.webp" />
            <source type="image/webp" srcSet="/assets/varanasi-winter.webp" />
            <img
              src="/assets/varanasi-winter.png"
              width={1254}
              height={1254}
              fetchPriority="high"
              alt="Illustration of a volunteer in an orange jacket handing a folded blanket to an older man on the steps of the Varanasi ghats, with boats on the Ganga and temples behind them at sunset."
            />
          </picture>
        </figure>
      </section>

      <section className="how" aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
        <ol className="steps">
          {STEPS.map((s) => (
            <li key={s.title}>
              <span className="step-icon"><Icon name={s.icon} /></span>
              <div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="trust" aria-label="Privacy and safety">
        <div><Icon name="lock" /><span><strong>Privacy first</strong>No names or photos. The public only sees an approximate area.</span></div>
        <div><Icon name="shield-check" /><span><strong>Verified volunteers</strong>A coordinator checks each volunteer before they can claim.</span></div>
        <div><Icon name="check-circle" /><span><strong>One owner per request</strong>Only one volunteer can claim a request at a time.</span></div>
      </section>
    </div>
  );
}
