// Test helpers (not used at runtime).
import type { QuestionSet } from '@wits/shared';
import { Game } from './game';

/** Two categories × two questions. */
export const tinySet: QuestionSet = {
  schemaVersion: 1,
  id: 'tiny',
  name: 'Tiny',
  categories: [
    {
      id: 'sci',
      name: 'Science',
      questions: [
        { id: 'sci-200', prompt: 'Red planet?', answer: 'Mars', value: 200 },
        { id: 'sci-400', prompt: 'Symbol for gold?', answer: 'Au', value: 400 },
      ],
    },
    {
      id: 'geo',
      name: 'Geography',
      questions: [
        { id: 'geo-200', prompt: 'Largest ocean?', answer: 'Pacific', value: 200 },
        { id: 'geo-400', prompt: 'Capital of Australia?', answer: 'Canberra', value: 400 },
      ],
    },
  ],
};

export function newGame(maxPlayers = 5): Game {
  let n = 0;
  return new Game({
    lobbyCode: '1234',
    hostCode: 'ABCDEFGH',
    questionSet: tinySet,
    maxPlayers,
    newId: () => `p${++n}`,
  });
}

/** Adds players and returns their ids, failing loudly if a join is refused. */
export function addPlayers(game: Game, ...names: string[]): string[] {
  return names.map((name) => {
    const r = game.join(name);
    if (!r.ok) throw new Error(r.message);
    return r.data.player.id;
  });
}

let clock = 0n;
export function tick(): bigint {
  clock += 1n;
  return clock;
}
