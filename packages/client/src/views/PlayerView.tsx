// The phone: mostly one big buzzer (SPEC N-1, N-6, G-4).
import type { GameView } from '@wits/shared';
import { useState } from 'react';
import { socket } from '../socket';
import { Standings } from '../components/Standings';

export function PlayerView({ view, onLeave }: { view: GameView; onLeave: () => void }) {
  const me = view.me;
  const cur = view.current;
  // Instant local feedback before the server's ack arrives (N-6). Keyed by question.
  const [pressedFor, setPressedFor] = useState<string | null>(null);

  if (!me) return null;

  const live = view.phase === 'BUZZING' || view.phase === 'ANSWERING';
  const pressed = cur !== null && pressedFor === cur.questionId;
  const answering = cur?.answeringPlayerId === me.playerId;
  const wrong = cur?.wrongPlayerIds.includes(me.playerId) ?? false;

  const buzz = async () => {
    if (!cur || !me.canBuzz || pressed) return;
    setPressedFor(cur.questionId);
    navigator.vibrate?.(60);
    const result = await socket.emitWithAck('player:buzz');
    if (!result.ok) setPressedFor(null);
  };

  let label = 'Get ready…';
  let state = 'idle';
  if (view.phase === 'LOBBY') label = 'You’re in! Waiting for the host to start.';
  else if (live && answering) [label, state] = ['You’re up! Answer out loud.', 'answering'];
  else if (live && wrong) [label, state] = ['Not this time.', 'out'];
  else if (live && me.buzzPosition) [label, state] = [`#${me.buzzPosition} in line`, 'queued'];
  else if (live && pressed) [label, state] = ['Buzzed!', 'queued'];
  else if (live && me.canBuzz) [label, state] = ['BUZZ', 'live'];

  return (
    <main className="player">
      <header className="player-head">
        <span className="player-name">{me.name}</span>
        <span className="player-score">{me.score.toLocaleString()}</span>
      </header>

      {view.phase === 'GAME_OVER' ? (
        <Standings players={view.players} highlightId={me.playerId} />
      ) : (
        <button
          className={`buzzer buzzer-${state}`}
          disabled={state !== 'live'}
          onPointerDown={buzz}
          aria-live="polite"
        >
          {label}
        </button>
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
