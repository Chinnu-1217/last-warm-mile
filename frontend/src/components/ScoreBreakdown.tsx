import { breakdownParts } from '../lib/format';
import type { ScoreBreakdown as Breakdown } from '../lib/types';

/** Stacked bar showing which factors make up the priority score, with a textual legend for every factor. */
export default function ScoreBreakdown({ breakdown, score }: { breakdown: Breakdown; score: number }) {
  const parts = breakdownParts(breakdown);
  const total = Math.max(score, 1);
  return (
    <div className="breakdown">
      <div className="breakdown-bar" role="img" aria-label={`Priority ${Math.round(score)}: ${parts.map((p) => `${p.label} +${p.value}`).join(', ')}`}>
        {parts.map((p, i) =>
          p.value > 0 ? <span key={p.label} className={`seg seg-${i}`} style={{ width: `${(p.value / total) * 100}%` }} /> : null,
        )}
      </div>
      <ul className="breakdown-legend">
        {parts.map((p, i) => (
          <li key={p.label}>
            <span className={`dot seg-${i}`} aria-hidden /> {p.label} <strong>+{p.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
