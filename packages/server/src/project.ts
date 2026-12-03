// View projector (ARCHITECTURE AD-5, pillar P2): builds what one device may see.
// Every field added here needs a privacy decision. Answers reach only host views with
// controls (SPEC R-6); prompts reach nobody until the question is shown, except those views.
import { type BoardColumn, type GameView, findQuestion } from '@wits/shared';
import type { Game } from './game';
import type { Session } from './manager';

export function projectView(game: Game, session: Session, joinUrl: string): GameView {
  const hasControls = session.role === 'host' && session.hostView !== 'display';
  const shown = game.phase === 'BUZZING' || game.phase === 'ANSWERING';

  const board: BoardColumn[] = game.questionSet.categories.map((c) => ({
    categoryId: c.id,
    categoryName: c.name,
    cells: [...c.questions]
      .sort((a, b) => a.value - b.value)
      .map((q) => ({ questionId: q.id, value: q.value, used: game.usedQuestionIds.has(q.id) })),
  }));

  let current: GameView['current'] = null;
  if (game.current) {
    const found = findQuestion(game.questionSet, game.current.questionId);
    if (found) {
      current = {
        questionId: found.question.id,
        categoryName: found.category.name,
        value: found.question.value,
        prompt: shown || hasControls ? found.question.prompt : null,
        answer: hasControls ? found.question.answer : null,
        buzzOrder: game.current.buzzes.map((b) => b.playerId),
        answeringPlayerId: game.current.answeringPlayerId,
        wrongPlayerIds: [...game.current.wrong],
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
    me,
    host:
      session.role === 'host' && session.hostView
        ? { view: session.hostView, hostCode: game.hostCode, joinUrl }
        : null,
  };
}
