// Running scoreboard and final standings (SPEC G-11, G-13).
import type { PlayerSummary } from '@wits/shared';

export function Scoreboard({
  players,
  answeringId,
}: {
  players: PlayerSummary[];
  answeringId?: string | null;
}) {
  if (players.length === 0) return null;
  return (
    <ul className="scoreboard">
      {players.map((p) => (
        <li
          key={p.id}
          className={`score-chip${p.connected ? '' : ' offline'}${p.id === answeringId ? ' answering' : ''}`}
        >
          <span className="score-name">{p.name}</span>
          <span className="score-value">{p.score.toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}
