// Test helpers (not used at runtime).
import type { GameSetup, QuestionSet } from '@wits/shared';
import { Game } from './game';
import type { PlayRecord } from './history';
import { QuestionLibrary } from './library';

/** Two categories × two questions. */
export const tinySet: QuestionSet = {
  schemaVersion: 2,
  id: 'tiny',
  name: 'Tiny',
  categories: [
    {
      id: 'sci',
      name: 'Science',
      subcategories: [],
      questions: [
        { id: 'sci-200', prompt: 'Red planet?', answer: 'Mars', value: 200 },
        { id: 'sci-400', prompt: 'Symbol for gold?', answer: 'Au', value: 400 },
      ],
    },
    {
      id: 'geo',
      name: 'Geography',
      subcategories: [],
      questions: [
        { id: 'geo-200', prompt: 'Largest ocean?', answer: 'Pacific', value: 200 },
        { id: 'geo-400', prompt: 'Capital of Australia?', answer: 'Canberra', value: 400 },
      ],
    },
  ],
};

export const tinyLibrary = () => QuestionLibrary.fromSets([tinySet]);

/** Both tiny categories, no bonus questions, so scores stay predictable. */
export const tinySetup: GameSetup = {
  columns: ['tiny/sci', 'tiny/geo'],
  bonusCount: 0,
  bonusMultiplier: 2,
  wagering: false,
  steals: true,
  wagerSeconds: 20,
  queueSeconds: 5,
  closeSeconds: 15,
  awardsPerPlayer: 3,
  startingBank: 0,
};

export function newGame(
  maxPlayers = 5,
  setup: Partial<GameSetup> = {},
  now: () => number = () => 0,
  /** Share one between games to play several lobbies on one server (G-20). */
  history?: PlayRecord,
): Game {
  let n = 0;
  return new Game({
    lobbyCode: '1234',
    hostCode: 'ABCDEFGH',
    columns: tinyLibrary(),
    setup: { ...tinySetup, ...setup },
    maxPlayers,
    newId: () => `p${++n}`,
    random: () => 0,
    now,
    history,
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
