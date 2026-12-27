// Lobby setup: categories from any set, game rules, bonus rules, and the question library
// (SPEC C-4, C-5, C-6, C-8, C-9, C-11, G-14, G-17, G-25, G-27, W-9, W-12).
import type { CatalogSet, GameSetup as Setup, HostAction } from '@wits/shared';
import {
  STARTING_BANK_CHOICES,
  MAX_AWARDS_PER_PLAYER,
  MIN_AWARDS_PER_PLAYER,
  MAX_BOARD_COLUMNS,
  MAX_CLOSE_SECONDS,
  MAX_QUEUE_SECONDS,
  MIN_CLOSE_SECONDS,
  MIN_QUEUE_SECONDS,
  MAX_BONUS_COUNT,
  MAX_BONUS_MULTIPLIER,
  MIN_BONUS_MULTIPLIER,
} from '@wits/shared/rules';
import { MAX_WAGER_SECONDS, MIN_WAGER_SECONDS } from '@wits/shared/wagers';
import { type ChangeEvent, useState } from 'react';
import { socket } from '../socket';
import { copyDraft, type Draft, newDraft, QuestionEditor, type Replace } from './QuestionEditor';

/** A request the server answered with a refusal; its message is meant for the host. */
class Refused extends Error {}

/** "Animals: Birds" for a sub-category column, "Science" for a whole category. */
export function columnLabels(catalog: CatalogSet[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const set of catalog) {
    for (const c of set.categories) {
      labels.set(c.key, c.name);
      for (const s of c.subcategories) labels.set(s.key, `${c.name}: ${s.name}`);
    }
  }
  return labels;
}

export function GameSetup({
  setup,
  catalog,
  sharedScreen,
  repeatColumns,
  busy,
  act,
}: {
  setup: Setup;
  catalog: CatalogSet[];
  /** Single-device mode: the editor warns that answers may be on the TV. */
  sharedScreen: boolean;
  /** Columns with no new questions left at some value after earlier games (G-19). */
  repeatColumns: string[];
  busy: boolean;
  act: (action: HostAction) => Promise<void>;
}) {
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [working, setWorking] = useState(false);
  // SPEC C-13: the set open in the editor, if any.
  const [editing, setEditing] = useState<{ draft: Draft; replace: Replace | null } | null>(null);
  const selected = new Set(setup.columns);
  const disabled = busy || working;

  const save = (next: Partial<Setup>) => act({ type: 'configure', ...setup, ...next });

  const toggle = (key: string, childKeys: string[] = []) => {
    setNote(null);
    if (selected.has(key)) {
      void save({ columns: setup.columns.filter((k) => k !== key) });
      return;
    }
    // A whole category and its own sub-categories exclude each other (C-9).
    const parent = key.split('/').length === 3 ? key.split('/').slice(0, 2).join('/') : null;
    const columns = setup.columns.filter((k) => k !== parent && !childKeys.includes(k));
    if (columns.length >= MAX_BOARD_COLUMNS) {
      setNote({ text: `A board holds at most ${MAX_BOARD_COLUMNS} categories.`, error: true });
      return;
    }
    void save({ columns: [...columns, key] });
  };

  const run = async (work: () => Promise<string | null>) => {
    setWorking(true);
    setNote(null);
    try {
      const done = await work();
      if (done) setNote({ text: done, error: false });
    } catch (err) {
      // The server's own refusals are already plain; anything else is a lost connection or
      // a file the browser couldn't read, so say so plainly (N-22).
      const text =
        err instanceof Refused
          ? err.message
          : "Couldn't reach the server. Check the connection and try again.";
      setNote({ text, error: true });
    } finally {
      setWorking(false);
    }
  };

  const importFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void run(async () => {
      const result = await socket.emitWithAck('host:importSet', { json: await file.text() });
      if (!result.ok) throw new Refused(result.message);
      return `Imported "${result.data.name}".`;
    });
  };

  const exportSet = (set: CatalogSet) =>
    run(async () => {
      const result = await socket.emitWithAck('host:exportSet', { setId: set.id });
      if (!result.ok) throw new Refused(result.message);
      const url = URL.createObjectURL(new Blob([result.data.json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = result.data.fileName;
      a.click();
      URL.revokeObjectURL(url);
      return null;
    });

  const deleteSet = (set: CatalogSet) => {
    if (!window.confirm(`Delete "${set.name}" from this server?`)) return;
    void run(async () => {
      const result = await socket.emitWithAck('host:deleteSet', { setId: set.id });
      if (!result.ok) throw new Refused(result.message);
      return `Deleted "${set.name}".`;
    });
  };

  /**
   * Loads a set's questions (host only) to copy a built-in one, or to edit an imported one,
   * which locks it to this device until the editor saves or cancels (C-13, C-14).
   */
  const openInEditor = (set: CatalogSet) =>
    run(async () => {
      if (set.builtIn) {
        const result = await socket.emitWithAck('host:exportSet', { setId: set.id });
        if (!result.ok) throw new Refused(result.message);
        setEditing({ draft: copyDraft(JSON.parse(result.data.json) as Draft), replace: null });
        return null;
      }
      const result = await socket.emitWithAck('host:editSet', { setId: set.id });
      if (!result.ok) throw new Refused(result.message);
      setEditing({
        draft: JSON.parse(result.data.json) as Draft,
        replace: { id: set.id, revision: result.data.revision },
      });
      return null;
    });

  if (editing) {
    return (
      <QuestionEditor
        initial={editing.draft}
        replace={editing.replace}
        sharedScreen={sharedScreen}
        onDone={(saved) => {
          setEditing(null);
          if (saved) setNote({ text: `Saved "${saved}".`, error: false });
        }}
      />
    );
  }

  return (
    <section className="setup">
      <div className="setup-heading">
        <h3>
          Categories{' '}
          <span className="muted">
            {setup.columns.length} / {MAX_BOARD_COLUMNS}
          </span>
        </h3>
        <button
          className="link"
          disabled={disabled || setup.columns.length === 0}
          onClick={() => {
            setNote(null);
            void save({ columns: [] });
          }}
        >
          Deselect all
        </button>
      </div>
      {catalog.map((set) => (
        <details
          key={set.id}
          className="setup-set"
          open={set.categories.some(
            (c) => selected.has(c.key) || c.subcategories.some((s) => selected.has(s.key)),
          )}
        >
          <summary>
            <span className="setup-set-name">{set.name}</span>
            {!set.builtIn && <span className="badge">imported</span>}
            {set.editing && <span className="badge editing">being edited</span>}
            <span className="muted">
              {' '}
              · {set.questionCount} {set.questionCount === 1 ? 'question' : 'questions'}
            </span>
          </summary>
          <ul className="setup-categories">
            {set.categories.map((c) => (
              <li key={c.key}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(c.key)}
                    disabled={disabled}
                    onChange={() =>
                      toggle(
                        c.key,
                        c.subcategories.map((s) => s.key),
                      )
                    }
                  />
                  {c.name} <span className="muted">({c.questionCount})</span>
                </label>
                {c.subcategories.length > 0 && (
                  <ul>
                    {c.subcategories.map((s) => (
                      <li key={s.key}>
                        <label>
                          <input
                            type="checkbox"
                            checked={selected.has(s.key)}
                            disabled={disabled}
                            onChange={() => toggle(s.key)}
                          />
                          {s.name} <span className="muted">({s.questionCount})</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="setup-set-actions">
            {/* Another host has it open, so it can't be edited or deleted here (C-14). */}
            {!set.editing && (
              <button className="link" disabled={disabled} onClick={() => openInEditor(set)}>
                {set.builtIn ? 'Copy' : 'Edit'}
              </button>
            )}
            <button className="link" disabled={disabled} onClick={() => exportSet(set)}>
              Export
            </button>
            {!set.builtIn && !set.editing && (
              <button className="link danger" disabled={disabled} onClick={() => deleteSet(set)}>
                Delete
              </button>
            )}
          </div>
        </details>
      ))}

      {repeatColumns.length > 0 && (
        <p className="hint repeat-warning">
          Already played, so some questions will repeat in:{' '}
          {repeatColumns.map((k) => columnLabels(catalog).get(k) ?? k).join(', ')}. Pick other
          categories for all-new questions.
        </p>
      )}

      <h3>Rules</h3>
      <label className="setup-toggle">
        <input
          type="checkbox"
          checked={setup.steals}
          disabled={disabled}
          onChange={(e) => save({ steals: e.target.checked })}
        />
        <span>
          Steals <span className="muted">— a wrong answer passes to the next buzzer</span>
        </span>
      </label>
      <label className="setup-toggle">
        <input
          type="checkbox"
          checked={setup.wagering}
          disabled={disabled}
          onChange={(e) => save({ wagering: e.target.checked })}
        />
        <span>
          Wagering <span className="muted">— players bet on each first answer</span>
        </span>
      </label>
      <label className="row">
        <span>
          Starting bank <span className="muted">— points each player starts with</span>
        </span>
        <select
          value={setup.startingBank}
          disabled={disabled}
          onChange={(e) => save({ startingBank: Number(e.target.value) })}
        >
          {STARTING_BANK_CHOICES.map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString()}
            </option>
          ))}
        </select>
      </label>
      <label className="row">
        <span>Betting time</span>
        <select
          value={setup.wagerSeconds}
          disabled={disabled || !setup.wagering}
          onChange={(e) => save({ wagerSeconds: Number(e.target.value) })}
        >
          {[10, 15, 20, 30, 45, 60]
            .filter((n) => n >= MIN_WAGER_SECONDS && n <= MAX_WAGER_SECONDS)
            .map((n) => (
              <option key={n} value={n}>
                {n} seconds
              </option>
            ))}
        </select>
      </label>
      <label className="row">
        <span>
          Awards per player <span className="muted">— at the end of the game</span>
        </span>
        <select
          value={setup.awardsPerPlayer ?? 'none'}
          disabled={disabled}
          onChange={(e) =>
            save({ awardsPerPlayer: e.target.value === 'none' ? null : Number(e.target.value) })
          }
        >
          {Array.from(
            { length: MAX_AWARDS_PER_PLAYER - MIN_AWARDS_PER_PLAYER + 1 },
            (_, i) => MIN_AWARDS_PER_PLAYER + i,
          ).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          <option value="none">No limit</option>
        </select>
      </label>

      <h3>Timing</h3>
      <label className="row">
        <span>
          Queue for #2 <span className="muted">— after the first buzz</span>
        </span>
        <select
          value={setup.queueSeconds}
          // The queue only waits when betting must hold for #2 (G-16).
          disabled={disabled || !setup.wagering || !setup.steals}
          onChange={(e) => save({ queueSeconds: Number(e.target.value) })}
        >
          {[2, 3, 5, 8, 10, 15]
            .filter((n) => n >= MIN_QUEUE_SECONDS && n <= MAX_QUEUE_SECONDS)
            .map((n) => (
              <option key={n} value={n}>
                {n} seconds
              </option>
            ))}
        </select>
      </label>
      <label className="row">
        <span>
          Close button <span className="muted">— if nobody buzzes</span>
        </span>
        <select
          value={setup.closeSeconds}
          disabled={disabled}
          onChange={(e) => save({ closeSeconds: Number(e.target.value) })}
        >
          {[5, 10, 15, 20, 30, 45, 60]
            .filter((n) => n >= MIN_CLOSE_SECONDS && n <= MAX_CLOSE_SECONDS)
            .map((n) => (
              <option key={n} value={n}>
                after {n} seconds
              </option>
            ))}
        </select>
      </label>

      <h3>Bonus questions</h3>
      <div className="row">
        <span>How many</span>
        <span className="stepper">
          <button
            aria-label="Fewer bonus questions"
            disabled={disabled || setup.bonusCount <= 0}
            onClick={() => save({ bonusCount: setup.bonusCount - 1 })}
          >
            −
          </button>
          <span className="stepper-value">{setup.bonusCount}</span>
          <button
            aria-label="More bonus questions"
            disabled={disabled || setup.bonusCount >= MAX_BONUS_COUNT}
            onClick={() => save({ bonusCount: setup.bonusCount + 1 })}
          >
            +
          </button>
        </span>
      </div>
      <label className="row">
        <span>Worth</span>
        <select
          value={setup.bonusMultiplier}
          disabled={disabled || setup.bonusCount === 0}
          onChange={(e) => save({ bonusMultiplier: Number(e.target.value) })}
        >
          {Array.from(
            { length: MAX_BONUS_MULTIPLIER - MIN_BONUS_MULTIPLIER + 1 },
            (_, i) => MIN_BONUS_MULTIPLIER + i,
          ).map((m) => (
            <option key={m} value={m}>
              {m}× the value
            </option>
          ))}
        </select>
      </label>

      <h3>Write or import a question set</h3>
      <button disabled={disabled} onClick={() => setEditing({ draft: newDraft(), replace: null })}>
        New set
      </button>
      <input
        type="file"
        accept=".json,application/json"
        disabled={disabled}
        onChange={importFile}
        aria-label="Question set file"
      />
      <p className="hint">JSON, up to 1 MB. Imported sets stay on this server for future games.</p>
      {note && <p className={note.error ? 'error pre' : 'muted'}>{note.text}</p>}
    </section>
  );
}
