// The shared screen: board, question, buzz order, scores (SPEC G-1 to G-5, G-10, G-11, R-9, R-10,
// C-5 to C-8).
// In single-device mode (R-5) it also carries the host controls in a side panel.
import type { GameView } from '@wits/shared';
import { useState } from 'react';
import { Board } from '../components/Board';
import { HandOver, HandOverRequest, useAskForControls } from '../components/HandOver';
import { BonusFx } from '../components/BonusFx';
import { columnLabels } from '../components/GameSetup';
import { HostControls } from '../components/HostControls';
import { JoinQr } from '../components/JoinQr';
import { JudgementFx } from '../components/JudgementFx';
import { BuzzOrder } from '../components/QuestionParts';
import { Scoreboard } from '../components/Scores';
import { Standings } from '../components/Standings';
import { FinalResults } from '../components/StatsCards';
import { Countdown, SettlementBoard } from '../components/Wagering';
import { hostAction, socket } from '../socket';
import { unlockAudio } from '../sounds';
import { useDisplaySound } from '../useDisplaySound';

export function DisplayView({ view, onLeave }: { view: GameView; onLeave: () => void }) {
  const host = view.host!;
  const withControls = host.view === 'both';
  const cur = view.current;
  // On after a reload as soon as the browser allows: at once, or at any tap (G-21, AD-30).
  const soundOn = useDisplaySound();
  const seatsFree = view.players.length < view.maxPlayers;
  const answeringName = view.players.find((p) => p.id === cur?.answeringPlayerId)?.name;
  const title = cur ? `${cur.parentName ? `${cur.parentName}: ` : ''}${cur.categoryName}` : '';
  const labels = columnLabels(host.catalog);

  const asking = useAskForControls();
  const [askError, setAskError] = useState<string | null>(null);

  const toggleControls = () => {
    void socket.emitWithAck('host:setView', { view: withControls ? 'display' : 'both' });
  };

  /** While a connected controller holds the controls, getting them back needs its approval (R-13). */
  const askBack = async () => {
    setAskError(null);
    const result = await asking
      .ask(() => socket.emitWithAck('host:setView', { view: 'both' }))
      .catch(() => null);
    if (result && !result.ok) setAskError(result.message);
  };

  let main;
  switch (view.phase) {
    case 'LOBBY':
      main = (
        <section className="lobby">
          <JoinQr joinUrl={host.joinUrl} lobbyCode={view.lobbyCode} size={300} />
          <div className="lobby-players">
            <h2>
              Players {view.players.length} / {view.maxPlayers}
            </h2>
            {view.players.length === 0 ? (
              <p className="muted">Waiting for players to join…</p>
            ) : (
              <ul>
                {view.players.map((p) => (
                  <li key={p.id} className={p.connected ? undefined : 'offline'}>
                    {p.name}
                  </li>
                ))}
              </ul>
            )}
            {host.setup.columns.length > 0 && (
              <p className="lobby-categories">
                <span className="muted">Categories: </span>
                {host.setup.columns.map((k) => labels.get(k) ?? k).join(' · ')}
              </p>
            )}
          </div>
        </section>
      );
      break;

    case 'BOARD':
    case 'QUESTION_SELECTED':
      main = (
        <section className="board-screen">
          <Board
            columns={view.board}
            selectedId={cur?.questionId}
            onSelect={
              withControls && view.phase === 'BOARD'
                ? (questionId) => void hostAction({ type: 'select', questionId })
                : undefined
            }
          />
          {cur &&
            (cur.bonusMultiplier ? (
              // Revealed only now, when the question is picked (C-7).
              <div className="up-next bonus-reveal">
                BONUS! {title} for {cur.baseValue.toLocaleString()} ×{cur.bonusMultiplier} ={' '}
                {cur.value.toLocaleString()}
              </div>
            ) : (
              <div className="up-next">
                Up next: {title} for {cur.value.toLocaleString()}
              </div>
            ))}
        </section>
      );
      break;

    case 'BUZZING':
    case 'WAGERING':
    case 'ANSWERING':
      main = cur && (
        <section className="question-screen">
          <div className="question-meta">
            {title} · {cur.value.toLocaleString()}
            {cur.bonusMultiplier && (
              <span className="bonus-tag"> Bonus ×{cur.bonusMultiplier}</span>
            )}
          </div>
          <div className="question-prompt">{cur.prompt}</div>
          {view.phase === 'WAGERING' && cur.wagering ? (
            <div className="question-status wagering">
              {answeringName} buzzed first. Place your bets! {cur.wagering.placed} /{' '}
              {cur.wagering.eligible} in
              {cur.wagering.timer && (
                <>
                  {' · '}
                  <Countdown timer={cur.wagering.timer} />
                </>
              )}
            </div>
          ) : (
            <div className={`question-status${answeringName ? ' answering' : ' live'}`}>
              {!answeringName
                ? 'Buzzers are live!'
                : view.phase === 'BUZZING'
                  ? `${answeringName} buzzed first! Queue open for #2`
                  : `${answeringName} is answering`}
              {view.phase === 'BUZZING' && cur.buzzWindow && (
                <>
                  {' · '}
                  <Countdown timer={cur.buzzWindow} />
                </>
              )}
            </div>
          )}
          <BuzzOrder current={cur} players={view.players} />
        </section>
      );
      break;

    case 'GAME_OVER':
      // Every card, in standing order (G-23).
      main = view.results ? (
        <FinalResults cards={view.results.cards} />
      ) : (
        <Standings players={view.players} />
      );
      break;
  }

  return (
    <div className={`display${withControls ? ' with-controls' : ''}`}>
      <div className="display-main">
        <header className="bar">
          <span className="logo small">
            Wits <span>&amp;</span> Wagers
          </span>
          <span className="muted">Game {view.lobbyCode}</span>
          <span className="bar-actions">
            {!soundOn && (
              <button className="sound-off" onClick={unlockAudio}>
                Sound off: tap to turn on
              </button>
            )}
            {/* Only the device holding the controls can hand them over (R-11). */}
            {withControls && <HandOver host={host} label="Host code" />}
            {host.controlsElsewhere && asking.waiting ? (
              <span className="handover-waiting" role="status">
                Waiting for the controller to approve…
                <button className="link" onClick={asking.cancel}>
                  Cancel
                </button>
              </span>
            ) : host.controlsElsewhere ? (
              <span className="handover">
                <span className="muted">Controls are on another device</span>
                <button className="link" onClick={() => void askBack()}>
                  Ask for them
                </button>
              </span>
            ) : (
              <button className="link" onClick={toggleControls}>
                {withControls ? 'Hide controls' : 'Show controls'}
              </button>
            )}
            {askError && <span className="error">{askError}</span>}
            <button className="link" onClick={onLeave}>
              Leave
            </button>
          </span>
        </header>
        <HandOverRequest host={host} />
        <main>{main}</main>
        {/* Once the game is over, the last bet results would only cover the cards (G-23). */}
        {view.phase !== 'GAME_OVER' && (
          <SettlementBoard settlement={view.lastSettlement} players={view.players} />
        )}
        <footer className="display-foot">
          <Scoreboard players={view.players} answeringId={cur?.answeringPlayerId} />
          {/* Latecomers can still scan in while seats are free (R-10). */}
          {seatsFree && view.phase !== 'LOBBY' && view.phase !== 'GAME_OVER' && (
            <div className="corner-qr">
              <JoinQr
                joinUrl={host.joinUrl}
                lobbyCode={view.lobbyCode}
                size={72}
                showText={false}
              />
              <span>Join {view.lobbyCode}</span>
            </div>
          )}
        </footer>
      </div>
      {withControls && (
        <aside className="display-controls">
          <HostControls view={view} showBoard={false} />
        </aside>
      )}
      <JudgementFx judgement={view.lastJudgement} sound={soundOn} />
      <BonusFx current={cur} sound={soundOn} />
    </div>
  );
}
