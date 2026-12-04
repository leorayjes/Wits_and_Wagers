// End-of-game stats cards with awards (SPEC G-22 to G-24; ARCHITECTURE AD-32).
import type { PlayerCard } from '@wits/shared';
import { ordinal } from '@wits/shared/rules';

const DASH = '—';
const names = (list: string[]) => (list.length > 0 ? list.join(', ') : DASH);

export function StatsCard({ card }: { card: PlayerCard }) {
  const w = card.wagering;
  const stats: [string, string][] = [
    ['Right / wrong', `${card.right} / ${card.wrong}`],
    [
      'Quickest buzz',
      card.quickestBuzzMs === null ? DASH : `${(card.quickestBuzzMs / 1000).toFixed(2)} s`,
    ],
    [
      'Best category',
      card.bestCategory
        ? `${card.bestCategory.names.join(', ')} (${card.bestCategory.points.toLocaleString()})`
        : DASH,
    ],
  ];
  // Steal stats only with steals on (G-14), betting stats only with wagering on (W-9).
  if (card.steals) {
    stats.push(['Steals', String(card.steals.count)], ['Nemesis', names(card.steals.nemesis)]);
  }
  if (w) {
    stats.push(
      ['Total wagered', w.staked.toLocaleString()],
      ['Bets won / lost', `${w.betsWon} / ${w.betsLost}`],
      ['Won on bets', w.pointsWon > 0 ? `+${w.pointsWon.toLocaleString()}` : '0'],
      ['Lost on bets', w.pointsLost > 0 ? `−${w.pointsLost.toLocaleString()}` : '0'],
      ['Doubter', names(w.doubters)],
      ['Faithful', names(w.faithful)],
    );
  }

  return (
    <article
      className={`stats-card${card.place === 1 ? ' first' : ''}`}
      aria-label={`${card.name}'s card`}
    >
      <header className="stats-card-head">
        <span className="stats-place">{ordinal(card.place)}</span>
        <span className="stats-name">{card.name}</span>
        <span className="stats-score">{card.score.toLocaleString()}</span>
      </header>
      <ul className="stats-awards">
        {card.awards.map((a) => (
          <li key={a.name}>
            <strong>{a.name}</strong>
            <span>{a.description}</span>
          </li>
        ))}
      </ul>
      <dl className="stats-list">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

/** Every card in standing order, left to right (G-23). */
export function FinalResults({ cards }: { cards: PlayerCard[] }) {
  return (
    <section className="final-results">
      <h2>Final results</h2>
      <div className="stats-cards">
        {cards.map((c) => (
          <StatsCard key={c.playerId} card={c} />
        ))}
      </div>
    </section>
  );
}
