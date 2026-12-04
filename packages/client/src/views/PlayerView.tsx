// The phone: mostly one big buzzer (SPEC N-1, N-6, G-4), plus the private bet form while
// betting is open (SPEC W-2 to W-6, W-11, W-13).
import type { GameView, WagerSide } from '@wits/shared';
import { useState } from 'react';
import { socket } from '../socket';
import { Standings } from '../components/Standings';
import { StatsCard } from '../components/StatsCards';
import { Countdown, MyResult, WagerForm } from '../components/Wagering';

export function PlayerView({ view, onLeave }: { view: GameView; onLeave: () => void }) {
  const me = view.me;
  const cur = view.current;
  // Instant local feedback before the server's ack arrives (N-6). Keyed by question.
  const [pressedFor, setPressedFor] = useState<string | null>(null);

  if (!me) return null;

  const live = view.phase === 'BUZZING' || view.phase === 'WAGERING' || view.phase === 'ANSWERING';
  const pressed = cur !== null && pressedFor === cur.questionId;
  const answering = cur?.answeringPlayerId === me.playerId;
  const wrong = cur?.wrongPlayerIds.includes(me.playerId) ?? false;
  const betting = view.phase === 'WAGERING' && me.wager?.eligible;
  const answererName = view.players.find((p) => p.id === cur?.answeringPlayerId)?.name ?? '';

  const buzz = async () => {
    if (!cur || !me.canBuzz || pressed) return;
    setPressedFor(cur.questionId);
    navigator.vibrate?.(60);
    const result = await socket.emitWithAck('player:buzz');
    if (!result.ok) setPressedFor(null);
  };

  const bet = async (side: WagerSide, stake: number) => {
    const result = await socket.emitWithAck('player:wager', { side, stake });
    return result.ok ? null : result.message;
  };

  let label = 'Get ready…';
  let state = 'idle';
  let sub: string | null = null;
  if (view.phase === 'LOBBY') label = 'You’re in! Waiting for the host to start.';
  else if (view.phase === 'WAGERING' && answering)
    [label, state] = ['Everyone is betting on you… get ready to answer.', 'answering'];
  else if (live && answering) [label, state] = ['You’re up! Answer out loud.', 'answering'];
  else if (live && wrong) [label, state] = ['Not this time.', 'out'];
  else if (live && me.buzzPosition === 2)
    [label, state] = [
      `You’re #2 in the queue. You answer only if ${answererName} misses.`,
      'queued',
    ];
  else if (live && me.buzzPosition) [label, state] = [`#${me.buzzPosition} in line`, 'queued'];
  else if (live && pressed) [label, state] = ['Buzzed!', 'queued'];
  // The queue for #2 (G-16): open while a second buzz still counts, closed after.
  else if (live && me.canBuzz && cur?.answeringPlayerId)
    [label, state, sub] = ['BUZZ', 'live', 'queue open for #2'];
  else if (live && me.canBuzz) [label, state] = ['BUZZ', 'live'];
  else if (live && cur?.answeringPlayerId) label = 'Queue closed';

  return (
    <main className="player">
      <header className="player-head">
        <span className="player-name">{me.name}</span>
        <span className="player-score">{me.score.toLocaleString()}</span>
      </header>

      <MyResult settlement={view.lastSettlement} playerId={me.playerId} />

      {view.phase === 'GAME_OVER' ? (
        <>
          {/* This player's own card only (G-23). */}
          {view.results?.cards.map((c) => (
            <StatsCard key={c.playerId} card={c} />
          ))}
          <Standings players={view.players} highlightId={me.playerId} />
        </>
      ) : betting && me.wager ? (
        <section className="player-betting">
          <div className="row">
            <strong>{me.wager.placed ? 'Betting closes in' : 'Place your bet'}</strong>
            {cur?.wagering?.timer && <Countdown timer={cur.wagering.timer} />}
          </div>
          {me.buzzPosition === 2 && (
            <p className="muted">
              You’re #2 in the queue: you answer only if {answererName} misses.
            </p>
          )}
          <WagerForm
            key={cur?.questionId}
            answererName={answererName}
            cap={me.wager.cap}
            placed={me.wager.placed}
            onBet={bet}
          />
        </section>
      ) : (
        <>
          {view.phase === 'WAGERING' && !answering && (
            <p className="muted center">
              {me.score > 0
                ? 'You sit this bet out.'
                : 'No points to bet with — you sit this one out.'}
            </p>
          )}
          <button
            className={`buzzer buzzer-${state}`}
            disabled={state !== 'live'}
            onPointerDown={buzz}
            aria-live="polite"
          >
            {label}
            {sub && <small className="buzzer-sub">{sub}</small>}
          </button>
        </>
      )}

      <footer className="player-foot">
        <span className="muted">Game {view.lobbyCode}</span>
        <button className="link" onClick={onLeave}>
          Leave
        </button>
      </footer>
    </main>
  );
}
