// Wagering UI pieces (SPEC W-1 to W-13).
import type { PlayerSummary, Settlement, Wager, WagerSide } from '@wits/shared';
import { useEffect, useState } from 'react';

/**
 * Seconds left, counted down locally from the time left when the view arrived (W-12).
 * Re-mount it (key) with each new view so it restarts from the server's figure.
 */
export function Countdown({ remainingMs }: { remainingMs: number }) {
  const [endAt] = useState(() => Date.now() + remainingMs);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((endAt - now) / 1000));
  return <span className={`countdown${seconds <= 5 ? ' urgent' : ''}`}>{seconds}s</span>;
}

/** The phone's private bet form (W-2 to W-5, W-13). A stake of 0 is a pass. */
export function WagerForm({
  answererName,
  cap,
  placed,
  onBet,
}: {
  answererName: string;
  cap: number;
  placed: Wager | null;
  onBet: (side: WagerSide, stake: number) => Promise<string | null>;
}) {
  const [side, setSide] = useState<WagerSide | null>(placed?.side ?? null);
  const [stake, setStake] = useState(placed?.stake || Math.ceil(cap / 2));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const step = cap >= 200 ? 10 : 1;

  const send = async (s: WagerSide, amount: number) => {
    setBusy(true);
    setError(await onBet(s, amount).catch(() => 'Could not reach the server.'));
    setBusy(false);
  };

  return (
    <div className="wager-form">
      <div className="wager-question">Will {answererName} get it right?</div>
      <div className="wager-sides">
        <button
          className={`side right${side === 'right' ? ' chosen' : ''}`}
          onClick={() => setSide('right')}
        >
          Right
        </button>
        <button
          className={`side wrong${side === 'wrong' ? ' chosen' : ''}`}
          onClick={() => setSide('wrong')}
        >
          Wrong
        </button>
      </div>
      <label className="wager-stake">
        <span>
          Stake <strong>{stake.toLocaleString()}</strong>{' '}
          <span className="muted">of {cap.toLocaleString()} max</span>
        </span>
        <input
          type="range"
          min={0}
          max={cap}
          step={step}
          value={stake}
          onChange={(e) => setStake(Number(e.target.value))}
        />
      </label>
      <div className="wager-quick">
        {[0.25, 0.5, 1].map((f) => (
          <button key={f} onClick={() => setStake(Math.floor(cap * f))}>
            {f === 1 ? 'Max' : `${f * 100}%`}
          </button>
        ))}
      </div>
      <button
        className="primary big"
        disabled={busy || !side || stake <= 0}
        onClick={() => side && send(side, stake)}
      >
        {placed && placed.stake > 0 ? 'Change bet' : 'Place bet'}
      </button>
      <button className="link" disabled={busy} onClick={() => send('right', 0)}>
        Pass
      </button>
      {placed && (
        <p className="muted">
          {placed.stake > 0
            ? `Your bet: ${placed.stake.toLocaleString()} on ${placed.side === 'right' ? 'Right' : 'Wrong'}. You can change it until betting closes.`
            : 'You passed. You can still bet until betting closes.'}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/**
 * Every bettor's result, revealed after the first answer is judged (W-11). Fades out on its
 * own; keyed by seq so each settlement shows once.
 */
export function SettlementBoard({
  settlement,
  players,
}: {
  settlement: Settlement | null;
  players: PlayerSummary[];
}) {
  const [firstSeq] = useState(() => settlement?.seq ?? 0);
  if (!settlement || settlement.seq <= firstSeq) return null;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? '?';
  return (
    <div key={settlement.seq} className="settlement" role="status">
      <div className="settlement-title">
        Bets on {nameOf(settlement.answererId)}: {settlement.correct ? 'Right' : 'Wrong'}
      </div>
      {settlement.results.length === 0 ? (
        <div className="muted">Nobody bet.</div>
      ) : (
        <ul>
          {settlement.results.map((r) => (
            <li key={r.playerId} className={r.delta >= 0 ? 'won' : 'lost'}>
              <span>
                {nameOf(r.playerId)} bet {r.stake.toLocaleString()} on{' '}
                {r.side === 'right' ? 'Right' : 'Wrong'}
              </span>
              <strong>
                {r.delta >= 0 ? '+' : '−'}
                {Math.abs(r.delta).toLocaleString()}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A player's own result on their phone (W-11). */
export function MyResult({
  settlement,
  playerId,
}: {
  settlement: Settlement | null;
  playerId: string;
}) {
  const [firstSeq] = useState(() => settlement?.seq ?? 0);
  if (!settlement || settlement.seq <= firstSeq) return null;
  const mine = settlement.results.find((r) => r.playerId === playerId);
  if (!mine) return null;
  return (
    <div key={settlement.seq} className={`my-result ${mine.delta >= 0 ? 'won' : 'lost'}`}>
      {mine.delta >= 0
        ? `You won your bet: +${mine.delta.toLocaleString()}`
        : `You lost your bet: −${Math.abs(mine.delta).toLocaleString()}`}
    </div>
  );
}
