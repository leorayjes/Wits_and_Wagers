// View projector (ARCHITECTURE AD-5, pillar P2): builds what one device may see.
// Every field added here needs a privacy decision. Answers reach only host views with
// controls (SPEC R-6); prompts reach nobody until the question is shown, except those views.
// Bonus flags reach nobody until the question is picked (SPEC C-7). Bets reach only the
// player who placed them until the first answer is judged (SPEC W-6, W-11).
// End-of-game cards reach every host view; a phone gets only its own player's (SPEC G-23).
import {
  type BoardColumn,
  type CatalogSet,
  type ControlsRequestFrom,
  type GameView,
  type JoinOption,
  effectiveValue,
  findBoardQuestion,
} from '@wits/shared';
import type { Game } from './game';
import type { Session } from './manager';

export function projectView(
  game: Game,
  session: Session,
  join: { joinUrl: string; joinOptions: JoinOption[] },
  catalog: CatalogSet[],
  hosting: { controlsElsewhere: boolean; controlsRequest: ControlsRequestFrom | null } = {
    controlsElsewhere: false,
    controlsRequest: null,
  },
): GameView {
  const hasControls = session.role === 'host' && session.hostView !== 'display';
  const results = game.results();
  const shown = game.phase === 'BUZZING' || game.phase === 'ANSWERING';

  // Face values only: the board never says which cells are bonuses (C-7).
  const board: BoardColumn[] = (game.board?.columns ?? []).map((c) => ({
    key: c.key,
    name: c.name,
    parentName: c.parentName,
    cells: c.questions.map((q) => ({
      questionId: q.id,
      value: q.value,
      used: game.usedQuestionIds.has(q.id),
    })),
  }));

  let current: GameView['current'] = null;
  const round = game.current?.round ?? null;
  if (game.current && game.board) {
    const found = findBoardQuestion(game.board, game.current.questionId);
    if (found) {
      current = {
        questionId: found.question.id,
        categoryName: found.column.name,
        parentName: found.column.parentName,
        value: effectiveValue(game.board, found.question),
        baseValue: found.question.value,
        bonusMultiplier: found.bonus ? game.board.bonusMultiplier : null,
        prompt: shown || hasControls ? found.question.prompt : null,
        answer: hasControls ? found.question.answer : null,
        buzzOrder: game.current.buzzes.map((b) => b.playerId),
        answeringPlayerId: game.current.answeringPlayerId,
        wrongPlayerIds: [...game.current.wrong],
        canClose: game.canClose(),
        // Deadlines, not time left, so a late or resent view can't shift a countdown (N-19).
        buzzWindow:
          game.phase === 'BUZZING' && game.current.buzzWindowDeadline !== null
            ? { endsAt: game.current.buzzWindowDeadline, seconds: game.setup.queueSeconds }
            : null,
        // Counts only: who bet what stays on the server (W-6).
        wagering: round
          ? {
              open: game.phase === 'WAGERING',
              placed: [...round.eligible].filter((id) => round.wagers.has(id)).length,
              eligible: round.eligible.size,
              timer:
                game.phase === 'WAGERING' && round.deadline !== null
                  ? { endsAt: round.deadline, seconds: game.setup.wagerSeconds }
                  : null,
            }
          : null,
      };
    }
  }

  const player = session.playerId ? game.players.get(session.playerId) : undefined;
  const me: GameView['me'] = player
    ? {
        playerId: player.id,
        name: player.name,
        score: player.score,
        canBuzz: game.canBuzz(player.id),
        buzzPosition: current ? current.buzzOrder.indexOf(player.id) + 1 || null : null,
        // This player's own bet only (W-6).
        wager:
          round && game.phase === 'WAGERING'
            ? {
                eligible: round.eligible.has(player.id),
                cap: round.eligible.has(player.id) ? game.wagerCapFor(player.id) : 0,
                placed: round.wagers.get(player.id) ?? null,
              }
            : null,
      }
    : null;

  return {
    role: session.role,
    lobbyCode: game.lobbyCode,
    phase: game.phase,
    maxPlayers: game.maxPlayers,
    players: [...game.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.connected,
    })),
    board,
    current,
    lastJudgement: game.lastJudgement,
    lastSettlement: game.lastSettlement,
    me,
    // Hosts see every card; a phone sees only its own player's (G-23, P2).
    results: results && {
      cards:
        session.role === 'host' ? results : results.filter((c) => c.playerId === session.playerId),
    },
    host:
      session.role === 'host' && session.hostView
        ? {
            view: session.hostView,
            hostCode: game.hostCode,
            joinUrl: join.joinUrl,
            joinOptions: join.joinOptions,
            controlsElsewhere: hosting.controlsElsewhere,
            // Only the holder is asked to hand over (R-13).
            controlsRequest: hasControls ? hosting.controlsRequest : null,
            repeatColumns: game.repeatColumns(),
            setup: { ...game.setup, columns: [...game.setup.columns] },
            catalog,
          }
        : null,
  };
}
