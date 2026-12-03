// Right/Wrong flash + sound, once per judgement (SPEC G-10).
import type { Judgement } from '@wits/shared';
import { useEffect, useState } from 'react';
import { playCorrect, playWrong } from '../sounds';

export function JudgementFx({ judgement, sound }: { judgement: Judgement | null; sound: boolean }) {
  // Judgements that happened before this screen opened are not replayed.
  const [firstSeq] = useState(() => judgement?.seq ?? 0);
  const fresh = judgement !== null && judgement.seq > firstSeq;

  useEffect(() => {
    if (fresh && sound) (judgement.correct ? playCorrect : playWrong)();
  }, [fresh, sound, judgement?.seq, judgement?.correct]);

  if (!fresh) return null;
  // Keyed by seq so the CSS animation restarts for every judgement, then fades out by itself.
  return (
    <div
      key={judgement.seq}
      className={`flash ${judgement.correct ? 'flash-good' : 'flash-bad'}`}
      aria-hidden
    />
  );
}
