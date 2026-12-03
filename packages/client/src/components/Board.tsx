// Jeopardy-style grid: a column per category, a row per value (SPEC G-2, N-8).
// `compact` renders one row per category instead, which fits a phone-sized controller.
import type { BoardCell, BoardColumn } from '@wits/shared';

interface BoardProps {
  columns: BoardColumn[];
  selectedId?: string | null;
  onSelect?: (questionId: string) => void;
  compact?: boolean;
}

function Cell({
  cell,
  selectedId,
  onSelect,
}: {
  cell: BoardCell;
  selectedId?: string | null;
  onSelect?: (questionId: string) => void;
}) {
  const cls = `board-cell${cell.used ? ' used' : ''}${cell.questionId === selectedId ? ' selected' : ''}`;
  const label = <span>{cell.used ? '' : cell.value.toLocaleString()}</span>;
  return onSelect && !cell.used ? (
    <button className={cls} onClick={() => onSelect(cell.questionId)}>
      {label}
    </button>
  ) : (
    <div className={cls}>{label}</div>
  );
}

export function Board({ columns, selectedId, onSelect, compact = false }: BoardProps) {
  if (compact) {
    return (
      <div className="board-rows">
        {columns.map((c) => (
          <div key={c.key} className="board-row">
            <div className="board-row-name">
              {c.parentName ? `${c.parentName}: ` : ''}
              {c.name}
            </div>
            <div
              className="board-row-cells"
              style={{ gridTemplateColumns: `repeat(${c.cells.length}, minmax(0, 1fr))` }}
            >
              {c.cells.map((cell) => (
                <Cell
                  key={cell.questionId}
                  cell={cell}
                  selectedId={selectedId}
                  onSelect={onSelect}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const rows = Math.max(0, ...columns.map((c) => c.cells.length));
  return (
    <div
      className="board"
      style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
    >
      {columns.map((c) => (
        <div key={c.key} className="board-head">
          <span>
            {/* A sub-category column shows its parent small above it (C-8). */}
            {c.parentName && <small className="board-parent">{c.parentName}</small>}
            {c.name}
          </span>
        </div>
      ))}
      {Array.from({ length: rows }, (_, r) =>
        columns.map((c) => {
          const cell = c.cells[r];
          return cell ? (
            <Cell key={cell.questionId} cell={cell} selectedId={selectedId} onSelect={onSelect} />
          ) : (
            <div key={`${c.key}-${r}`} className="board-cell used" />
          );
        }),
      )}
    </div>
  );
}
