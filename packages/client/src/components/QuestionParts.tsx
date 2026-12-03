// Pieces of the question screen shared by display and controller.
import type { CurrentQuestionView, PlayerSummary } from '@wits/shared';
import { useState } from 'react';

/** Buzz order as the server received it (SPEC G-5). */
export function BuzzOrder({
  current,
  players,
}: {
  current: CurrentQuestionView;
  players: PlayerSummary[];
}) {
  if (current.buzzOrder.length === 0) return null;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? '?';
  return (
    <ol className="buzz-order">
      {current.buzzOrder.map((id) => {
        const cls = current.wrongPlayerIds.includes(id)
          ? 'wrong'
          : id === current.answeringPlayerId
            ? 'answering'
            : undefined;
        return (
          <li key={id} className={cls}>
            {nameOf(id)}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The answer. In single-device mode it stays hidden until held down, so a shared screen
 * does not leak it (SPEC R-5).
 */
export function AnswerReveal({ answer, hidden }: { answer: string; hidden: boolean }) {
  const [holding, setHolding] = useState(false);
  if (!hidden) {
    return (
      <div className="answer">
        <span className="muted">Answer</span> {answer}
      </div>
    );
  }
  return (
    <button
      className="answer answer-hold"
      onPointerDown={() => setHolding(true)}
      onPointerUp={() => setHolding(false)}
      onPointerLeave={() => setHolding(false)}
      onPointerCancel={() => setHolding(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {holding ? answer : 'Hold to see the answer'}
    </button>
  );
}
