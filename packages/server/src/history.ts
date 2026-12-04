// When each question was last shown, server-wide and kept on disk (SPEC G-20, G-19;
// ARCHITECTURE AD-28). Replays avoid shown questions, and reuse the one shown longest ago.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

interface HistoryFile {
  version: 1;
  /** Namespaced question id (`set/question`) → epoch ms it was last shown. */
  shown: Record<string, number>;
}

/** What a game needs from the history: read it for the board, and add to it on show. */
export interface PlayRecord {
  readonly lastShown: ReadonlyMap<string, number>;
  record(questionId: string, at: number): void;
}

export class PlayHistory implements PlayRecord {
  private readonly shown = new Map<string, number>();
  /** The chain of writes, so they run one at a time. */
  private saving: Promise<void> = Promise.resolve();
  /** A write is queued but hasn't started; it will include any change made before it does. */
  private queued = false;

  private constructor(
    private readonly file: string | null,
    private readonly warn: (message: string) => void,
  ) {}

  /** A history that is never saved: for tests, and for a server started without one. */
  static inMemory(): PlayHistory {
    return new PlayHistory(null, () => undefined);
  }

  /** Reads `file` if it exists. A missing or unreadable file starts an empty history. */
  static async load(opts: { file: string; warn: (message: string) => void }): Promise<PlayHistory> {
    const history = new PlayHistory(opts.file, opts.warn);
    let text: string;
    try {
      text = await readFile(opts.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        opts.warn(`Could not read the play history (${(err as Error).message}); starting afresh.`);
      }
      return history;
    }
    try {
      const data = JSON.parse(text) as Partial<HistoryFile>;
      if (data.version !== 1 || typeof data.shown !== 'object' || data.shown === null) {
        throw new Error('not a version 1 history');
      }
      for (const [id, at] of Object.entries(data.shown)) {
        if (Number.isFinite(at)) history.shown.set(id, at);
      }
    } catch (err) {
      opts.warn(`The play history is unreadable (${(err as Error).message}); starting afresh.`);
    }
    return history;
  }

  get lastShown(): ReadonlyMap<string, number> {
    return this.shown;
  }

  /** Called when the host shows a question (G-3). Saves in the background. */
  record(questionId: string, at: number): void {
    this.shown.set(questionId, at);
    this.save();
  }

  /** Drops every question of a deleted set (C-11). */
  forgetSet(setId: string): void {
    const prefix = `${setId}/`;
    let changed = false;
    for (const id of this.shown.keys()) {
      if (!id.startsWith(prefix)) continue;
      this.shown.delete(id);
      changed = true;
    }
    if (changed) this.save();
  }

  /** Resolves once everything recorded so far has been written (or failed to be). */
  flush(): Promise<void> {
    return this.saving;
  }

  private save(): void {
    if (!this.file || this.queued) return;
    const file = this.file;
    this.queued = true;
    this.saving = this.saving.then(async () => {
      this.queued = false; // later changes queue another write
      const data: HistoryFile = { version: 1, shown: Object.fromEntries(this.shown) };
      // Write a temporary file and swap it in, so a crash can't leave half a file.
      const temp = `${file}.tmp`;
      try {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(temp, `${JSON.stringify(data)}\n`, 'utf8');
        await rename(temp, file);
      } catch (err) {
        this.warn(`Could not save the play history: ${(err as Error).message}`);
      }
    });
  }
}
