// The host's controls (SPEC R-3, R-5, G-3, G-4, G-6 to G-9, G-12 to G-14, R-8, R-14, C-5, C-6,
// W-6, W-7).
// Used full-screen on the controller and as a side panel in single-device mode.
import type { CurrentQuestionView, GameView, HostAction } from '@wits/shared';
import { MAX_MAX_PLAYERS, MIN_MAX_PLAYERS } from '@wits/shared/rules';
import { useState } from 'react';
import { hostAction } from '../socket';
import { Board } from './Board';
import { GameSetup } from './GameSetup';
import { JoinAddressPicker } from './JoinQr';
import { AnswerReveal, BuzzOrder } from './QuestionParts';
import { Standings } from './Standings';
import { FinalResults } from './StatsCards';
import { Countdown } from './Wagering';

export function HostControls({ view, showBoard }: { view: GameView; showBoard: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = view.current;
  const hideAnswer = view.host?.view === 'both';
  const nameOf = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? '';

  const act = async (action: HostAction) => {
    setBusy(true);
    setError(null);
    const message = await hostAction(action).catch(() => 'Could not reach the server.');
    if (message) setError(message);
    setBusy(false);
  };

  let body;
  switch (view.phase) {
    case 'LOBBY':
      body = (
        <>
          <div className="row">
            <span>
              {view.players.length} / {view.maxPlayers} players
            </span>
            <span className="stepper">
              <button
                aria-label="Fewer seats"
                disabled={busy || view.maxPlayers <= Math.max(MIN_MAX_PLAYERS, view.players.length)}
                onClick={() => act({ type: 'setMaxPlayers', maxPlayers: view.maxPlayers - 1 })}
              >
                −
              </button>
              <button
                aria-label="More seats"
                disabled={busy || view.maxPlayers >= MAX_MAX_PLAYERS}
                onClick={() => act({ type: 'setMaxPlayers', maxPlayers: view.maxPlayers + 1 })}
              >
                +
              </button>
            </span>
          </div>
          {view.host && <JoinAddressPicker host={view.host} />}
          {view.host && (
            <GameSetup
              setup={view.host.setup}
              catalog={view.host.catalog}
              sharedScreen={view.host.view === 'both'}
              repeatColumns={view.host.repeatColumns}
              busy={busy}
              act={act}
            />
          )}
          <button
            className="primary big"
            disabled={busy || view.players.length === 0 || !view.host?.setup.columns.length}
            onClick={() => act({ type: 'start' })}
          >
            Start game
          </button>
        </>
      );
      break;

    case 'BOARD':
      body = showBoard ? (
        <Board
          columns={view.board}
          compact
          onSelect={(questionId) => act({ type: 'select', questionId })}
        />
      ) : (
        <p className="muted">Pick a question on the board.</p>
      );
      break;

    case 'QUESTION_SELECTED':
      body = cur && (
        <>
          {/* On a shared screen the prompt stays hidden until it is shown (G-3). */}
          <QuestionHeader cur={cur} showPrompt={!hideAnswer} />
          {cur.answer && <AnswerReveal answer={cur.answer} hidden={hideAnswer} />}
          <button className="primary big" disabled={busy} onClick={() => act({ type: 'show' })}>
            Show question
          </button>
          <p className="hint">Buzzers go live the moment it appears on screen.</p>
          <button disabled={busy} onClick={() => act({ type: 'unselect' })}>
            Back to board
          </button>
        </>
      );
      break;

    case 'BUZZING':
    case 'WAGERING':
    case 'ANSWERING':
      body = cur && (
        <>
          <QuestionHeader cur={cur} showPrompt />
          {cur.answer && <AnswerReveal answer={cur.answer} hidden={hideAnswer} />}
          {view.phase === 'WAGERING' && cur.wagering ? (
            // Counts only: the host never sees a bet before settlement (W-6).
            <>
              <div className="answering-now">
                {nameOf(cur.answeringPlayerId)} buzzed first. Bets are in: {cur.wagering.placed} /{' '}
                {cur.wagering.eligible}
                {cur.wagering.timer && (
                  <>
                    {' · '}
                    <Countdown timer={cur.wagering.timer} />
                  </>
                )}
              </div>
              <button
                className="primary big"
                disabled={busy}
                onClick={() => act({ type: 'closeWagers' })}
              >
                Close betting now
              </button>
            </>
          ) : view.phase === 'ANSWERING' && cur.answeringPlayerId ? (
            <>
              <div className="answering-now">{nameOf(cur.answeringPlayerId)} is answering</div>
              <div className="judge-buttons">
                <button
                  className="right"
                  disabled={busy}
                  onClick={() => act({ type: 'judge', correct: true })}
                >
                  Right
                </button>
                <button
                  className="wrong"
                  disabled={busy}
                  onClick={() => act({ type: 'judge', correct: false })}
                >
                  Wrong
                </button>
              </div>
            </>
          ) : cur.answeringPlayerId ? (
            // Waiting for a possible stealer before betting opens (G-16).
            <div className="answering-now">
              {nameOf(cur.answeringPlayerId)} buzzed first. Queue open for #2
              {cur.buzzWindow && (
                <>
                  {' · '}
                  <Countdown timer={cur.buzzWindow} />
                </>
              )}
            </div>
          ) : (
            <div className="answering-now muted">Buzzers are live…</div>
          )}
          <BuzzOrder current={cur} players={view.players} />
          {/* Once anyone buzzes, the question must be judged (G-15). */}
          {/* Only for a question nobody buzzed on within 15 s; otherwise judge it (G-15). */}
          {cur.canClose ? (
            <button disabled={busy} onClick={() => act({ type: 'close' })}>
              Nobody buzzed: close question (no points)
            </button>
          ) : (
            cur.buzzOrder.length === 0 && (
              <p className="hint">
                Close appears if nobody buzzes within {view.host?.setup.closeSeconds ?? 15} seconds.
              </p>
            )
          )}
        </>
      );
      break;

    case 'GAME_OVER':
      body = (
        <>
          <Standings players={view.players} />
          {/* SPEC G-18: same players and settings, new questions (G-19). */}
          <button className="primary big" disabled={busy} onClick={() => act({ type: 'restart' })}>
            Play again
          </button>
          {/* The controller shows every card; beside the display they'd be shown twice (G-23). */}
          {showBoard && view.results && <FinalResults cards={view.results.cards} />}
        </>
      );
      break;
  }

  return (
    <section className="host-controls">
      {body}
      {error && <p className="error">{error}</p>}
      {view.phase !== 'LOBBY' && view.players.length > 0 && (
        <details className="adjust">
          <summary>Adjust scores</summary>
          <ul>
            {view.players.map((p) => (
              <li key={p.id} className="row">
                <span>
                  {p.name} <strong>{p.score.toLocaleString()}</strong>
                </span>
                <span className="stepper">
                  <button
                    disabled={busy}
                    onClick={() => act({ type: 'adjustScore', playerId: p.id, delta: -100 })}
                  >
                    −100
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => act({ type: 'adjustScore', playerId: p.id, delta: 100 })}
                  >
                    +100
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {view.phase !== 'LOBBY' && view.phase !== 'GAME_OVER' && (
        <div className="row">
          <button
            className="link"
            disabled={busy}
            onClick={() => {
              // SPEC G-18: back to the lobby, same players and settings, scores reset.
              if (window.confirm('Restart? Scores reset and everyone goes back to the lobby.'))
                void act({ type: 'restart' });
            }}
          >
            Restart
          </button>
          <button
            className="link danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm('End the game now and show final standings?'))
                void act({ type: 'end' });
            }}
          >
            End game
          </button>
        </div>
      )}
    </section>
  );
}

function QuestionHeader({ cur, showPrompt }: { cur: CurrentQuestionView; showPrompt: boolean }) {
  return (
    <div className="question-header">
      <div className="muted">
        {cur.parentName ? `${cur.parentName}: ` : ''}
        {cur.categoryName} · {cur.value.toLocaleString()}
      </div>
      {cur.bonusMultiplier && (
        <div className="bonus-tag">
          Bonus ×{cur.bonusMultiplier} (face value {cur.baseValue.toLocaleString()})
        </div>
      )}
      {showPrompt && cur.prompt && <div className="question-text">{cur.prompt}</div>}
    </div>
  );
}
