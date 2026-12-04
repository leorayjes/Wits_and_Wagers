// In-app question editor (SPEC C-13; ARCHITECTURE AD-22). Edits a draft set in the browser
// and saves it through the server, which checks it like an import (C-4, C-11). Only the
// device holding the host controls gets here (C-12). An imported set open here is locked to
// this device until it saves or cancels (C-14, AD-26). It covers the whole screen (C-15,
// AD-27): a portal layer under the reconnect banner and the hand-over request (R-13).
import type { Question, QuestionSet } from '@wits/shared';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { socket } from '../socket';

export type Draft = QuestionSet;

/** The imported set being edited, at the revision it was opened (C-14). */
export interface Replace {
  id: string;
  revision: string;
}

const randomId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

export const blankQuestion = (value = 100): Question => ({
  id: randomId('q'),
  prompt: '',
  answer: '',
  value,
});

/** A new set with one category and one question to start from. */
export function newDraft(): Draft {
  return {
    schemaVersion: 2,
    id: randomId('set'),
    name: 'New question set',
    categories: [
      {
        id: randomId('cat'),
        name: 'New category',
        questions: [blankQuestion()],
        subcategories: [],
      },
    ],
  };
}

/** A built-in set copied under a new id, so the original stays read-only (C-13). */
export function copyDraft(set: Draft): Draft {
  return {
    ...structuredClone(set),
    id: `${set.id}-copy-${randomId('x').slice(2)}`,
    name: `${set.name} (copy)`,
  };
}

/** "categories.0.questions.1.answer: message" lines from the server, keyed by path. */
function parseErrors(message: string): Map<string, string> {
  const errors = new Map<string, string>();
  for (const line of message.split('\n').slice(1)) {
    const at = line.indexOf(': ');
    if (at > 0) errors.set(line.slice(0, at), line.slice(at + 2));
  }
  return errors;
}

export function QuestionEditor({
  initial,
  replace,
  sharedScreen,
  onDone,
}: {
  initial: Draft;
  /** The imported set being edited, or null for a new set or a copy. */
  replace: Replace | null;
  /** Single-device mode: this screen may be on the TV (R-5, R-6). */
  sharedScreen: boolean;
  onDone: (savedName: string | null) => void;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLElement>(null);

  // The page behind doesn't scroll while the editor is open (AD-27). Focus moves into the
  // editor without opening a phone's keyboard.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  const update = (change: (d: Draft) => void) => {
    const next = structuredClone(draft);
    change(next);
    setDraft(next);
  };

  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const result = await socket.emitWithAck('host:saveSet', {
        set: draft,
        replaceId: replace?.id ?? null,
        revision: replace?.revision ?? null,
      });
      if (result.ok) return onDone(result.data.name);
      // A refused save keeps the draft, so nothing typed is lost (C-14).
      setErrors(parseErrors(result.message));
      setProblem(result.message);
    } catch {
      setProblem('Could not reach the server.');
    } finally {
      setSaving(false);
    }
  };

  /** Leaves without saving, and frees the set for other hosts (C-14). */
  const cancel = () => {
    if (replace) void socket.emitWithAck('host:closeEditor');
    onDone(null);
  };

  const field = (path: string) => (errors.has(path) ? 'invalid' : undefined);
  /** Whether any refused field sits under `path` (outline marks, C-15). */
  const hasErrorsUnder = (path: string) =>
    [...errors.keys()].some((key) => key === path || key.startsWith(`${path}.`));
  const jumpTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const questionCount = draft.categories.reduce(
    (n, c) => n + c.questions.length + c.subcategories.reduce((m, s) => m + s.questions.length, 0),
    0,
  );
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const questions = (list: Question[], path: string, set: (d: Draft) => Question[]) => (
    <ol className="editor-questions">
      {list.map((q, qi) => (
        <li key={q.id} className="editor-question">
          <span className="editor-question-number" aria-hidden>
            {qi + 1}
          </span>
          <input
            aria-label="Question"
            placeholder="Question"
            className={`editor-prompt ${field(`${path}.${qi}.prompt`) ?? ''}`}
            value={q.prompt}
            onChange={(e) => update((d) => (set(d)[qi]!.prompt = e.target.value))}
          />
          <input
            aria-label="Answer"
            placeholder="Answer"
            className={`editor-answer ${field(`${path}.${qi}.answer`) ?? ''}`}
            value={q.answer}
            onChange={(e) => update((d) => (set(d)[qi]!.answer = e.target.value))}
          />
          <input
            aria-label="Points"
            type="number"
            min={1}
            step={100}
            className={`editor-value ${field(`${path}.${qi}.value`) ?? ''}`}
            value={q.value}
            onChange={(e) => update((d) => (set(d)[qi]!.value = Number(e.target.value)))}
          />
          <button
            className="link danger editor-remove"
            aria-label="Remove question"
            onClick={() => update((d) => void set(d).splice(qi, 1))}
          >
            ✕
          </button>
        </li>
      ))}
      <li>
        <button
          className="link"
          onClick={() =>
            update((d) => {
              const target = set(d);
              const last = target.at(-1)?.value ?? 0;
              target.push(blankQuestion(last + 100));
            })
          }
        >
          + Question
        </button>
      </li>
    </ol>
  );

  const outline = (
    <nav className="editor-outline" aria-label="Categories in this set">
      <ol>
        {draft.categories.map((c, ci) => (
          <li key={c.id}>
            <button className="link" onClick={() => jumpTo(`editor-c${ci}`)}>
              {c.name || 'Untitled category'} <span className="muted">({c.questions.length})</span>
              {hasErrorsUnder(`categories.${ci}`) && (
                <span className="editor-error-mark" title="Has errors">
                  !
                </span>
              )}
            </button>
            {c.subcategories.length > 0 && (
              <ol>
                {c.subcategories.map((sub, si) => (
                  <li key={sub.id}>
                    <button className="link" onClick={() => jumpTo(`editor-c${ci}-s${si}`)}>
                      {sub.name || 'Untitled sub-category'}{' '}
                      <span className="muted">({sub.questions.length})</span>
                      {hasErrorsUnder(`categories.${ci}.subcategories.${si}`) && (
                        <span className="editor-error-mark" title="Has errors">
                          !
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );

  return createPortal(
    <div className="editor-layer">
      <section
        ref={dialog}
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="editor-title"
        tabIndex={-1}
      >
        <header className="editor-bar">
          <div className="editor-bar-row">
            <h2 id="editor-title">{replace ? 'Edit set' : 'New set'}</h2>
            <input
              aria-label="Set name"
              placeholder="Set name"
              className={`editor-name ${field('name') ?? ''}`}
              value={draft.name}
              onChange={(e) => update((d) => (d.name = e.target.value))}
            />
            <span className="muted">
              {count(draft.categories.length, 'category', 'categories')} ·{' '}
              {count(questionCount, 'question', 'questions')}
            </span>
            <span className="editor-bar-actions">
              <button onClick={cancel}>Cancel</button>
              <button className="primary" disabled={saving} onClick={() => void save()}>
                Save set
              </button>
            </span>
          </div>
          {sharedScreen && (
            <p className="hint repeat-warning">
              This screen may be shared: anyone watching can see the answers you type. A controller
              device keeps them private.
            </p>
          )}
          {problem && <p className="error pre editor-problem">{problem}</p>}
        </header>

        <div className="editor-body">
          {outline}
          <div className="editor-categories">
            {draft.categories.map((c, ci) => (
              <fieldset key={c.id} id={`editor-c${ci}`} className="editor-category">
                <div className="row">
                  <input
                    aria-label="Category name"
                    className={field(`categories.${ci}.name`)}
                    value={c.name}
                    onChange={(e) => update((d) => (d.categories[ci]!.name = e.target.value))}
                  />
                  <button
                    className="link danger"
                    onClick={() => update((d) => void d.categories.splice(ci, 1))}
                  >
                    Remove category
                  </button>
                </div>
                {questions(
                  c.questions,
                  `categories.${ci}.questions`,
                  (d) => d.categories[ci]!.questions,
                )}
                {c.subcategories.map((sub, si) => (
                  <fieldset key={sub.id} id={`editor-c${ci}-s${si}`} className="editor-sub">
                    <div className="row">
                      <input
                        aria-label="Sub-category name"
                        className={field(`categories.${ci}.subcategories.${si}.name`)}
                        value={sub.name}
                        onChange={(e) =>
                          update(
                            (d) => (d.categories[ci]!.subcategories[si]!.name = e.target.value),
                          )
                        }
                      />
                      <button
                        className="link danger"
                        onClick={() =>
                          update((d) => void d.categories[ci]!.subcategories.splice(si, 1))
                        }
                      >
                        Remove
                      </button>
                    </div>
                    {questions(
                      sub.questions,
                      `categories.${ci}.subcategories.${si}.questions`,
                      (d) => d.categories[ci]!.subcategories[si]!.questions,
                    )}
                  </fieldset>
                ))}
                <button
                  className="link"
                  onClick={() =>
                    update((d) =>
                      d.categories[ci]!.subcategories.push({
                        id: randomId('sub'),
                        name: 'New sub-category',
                        questions: [blankQuestion()],
                      }),
                    )
                  }
                >
                  + Sub-category
                </button>
              </fieldset>
            ))}
            <button
              className="editor-add-category"
              onClick={() =>
                update((d) =>
                  d.categories.push({
                    id: randomId('cat'),
                    name: 'New category',
                    questions: [blankQuestion()],
                    subcategories: [],
                  }),
                )
              }
            >
              + Category
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
