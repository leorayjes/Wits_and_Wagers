// Wagering UI pieces (SPEC W-1 to W-13).
import type { PlayerSummary, Settlement, TimerView, Wager, WagerSide } from '@wits/shared';
import { useEffect, useState } from 'react';
import { serverNow } from '../clock';

/**
 * Seconds left on a server timer (W-12, G-16), counted in the server's time, so every screen
 * shows the same figure and reaches zero when the server closes the window (N-19).
 */
export function Countdown({ timer }: { timer: TimerView }) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(timer);
  }, []);
  // Capped at the timer's length: the clock estimate may be a few ms behind (AD-29).
  const left = Math.ceil((timer.endsAt - now) / 1000);
  const seconds = Math.max(0, Math.min(timer.seconds, left));
  return <span className={`countdown${seconds <= 5 ? ' urgent' : ''}`}>{seconds}s</span>;
}

/**
 * The phone's private bet form (W-2 to W-5). A stake of 0 is a pass. Once sent, a bet is
 * final: money on the table (W-13).
 */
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
  const [side, setSide] = useState<WagerSide | null>(null);
  const [stake, setStake] = useState(Math.ceil(cap / 2));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const step = cap >= 200 ? 10 : 1;

  if (placed) {
    return (
      <div className="wager-locked">
        {placed.stake > 0 ? (
          <>
            <div className="muted">Your bet is on the table</div>
            <div className="wager-locked-bet">
              {placed.stake.toLocaleString()} on {placed.side === 'right' ? 'Right' : 'Wrong'}
            </div>
          </>
        ) : (
          <div className="wager-locked-bet">You passed</div>
        )}
        <div className="muted">Waiting for {answererName} to answer…</div>
      </div>
    );
  }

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
        // A stake of 0 is a pass, like the Pass button (W-3).
        disabled={busy || (stake > 0 && !side)}
        onClick={() => send(side ?? 'right', stake)}
      >
        {stake === 0 ? 'Bet 0 (pass)' : 'Place bet (final)'}
      </button>
      <button className="link" disabled={busy} onClick={() => send('right', 0)}>
        Pass
      </button>
      <p className="hint">
        Bets can’t be changed once placed. Betting 0 or no bet in time is a pass.
      </p>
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
