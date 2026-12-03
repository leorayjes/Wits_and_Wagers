// Final standings (SPEC G-13). Ties share a rank.
import type { PlayerSummary } from '@wits/shared';

export function Standings({
  players,
  highlightId,
}: {
  players: PlayerSummary[];
  highlightId?: string;
}) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return (
    <section className="standings">
      <h2>Final standings</h2>
      <ol>
        {sorted.map((p) => {
          const rank = sorted.findIndex((q) => q.score === p.score) + 1;
          return (
            <li key={p.id} className={p.id === highlightId ? 'me' : undefined}>
              <span className="rank">#{rank}</span>
              <span className="score-name">{p.name}</span>
              <span className="score-value">{p.score.toLocaleString()}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
