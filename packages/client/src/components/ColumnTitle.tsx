// A board column's title, sized to fit its tile (SPEC G-2, C-8). Names can be any length and
// tiles any shape, which CSS alone can't allow for, so the text is measured.
import { useLayoutEffect, useRef } from 'react';

const MIN_FONT_PX = 8;

/** Uses the largest size, from the stylesheet's down, that fits without splitting a word. */
function fitText(tile: HTMLElement, text: HTMLElement) {
  text.style.fontSize = '';
  text.style.overflowWrap = 'normal'; // so a word too wide for the tile counts as not fitting
  const style = getComputedStyle(tile);
  const height = tile.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const fits = () => text.offsetHeight <= height && text.scrollWidth <= text.clientWidth;
  let size = parseFloat(getComputedStyle(text).fontSize);
  while (size > MIN_FONT_PX && !fits()) {
    size = Math.max(MIN_FONT_PX, size - 0.5);
    text.style.fontSize = `${size}px`;
  }
  // Split words only as a last resort. Widths are rounded to whole pixels, so allowing it
  // after a fit could still split a word that is a fraction of a pixel too wide.
  if (!fits()) text.style.overflowWrap = '';
}

export function ColumnTitle({ name, parentName }: { name: string; parentName: string | null }) {
  const tileRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const tile = tileRef.current!;
    const text = textRef.current!;
    const fit = () => fitText(tile, text);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(tile);
    return () => observer.disconnect();
  }, [name, parentName]);

  return (
    <div ref={tileRef} className="board-head">
      <span ref={textRef}>
        {/* A sub-category column shows its parent small above it (C-8). */}
        {parentName && <small className="board-parent">{parentName}</small>}
        {name}
      </span>
    </div>
  );
}
