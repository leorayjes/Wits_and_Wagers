// Announces a bonus question the moment it is picked (SPEC C-6, C-7).
import type { CurrentQuestionView } from '@wits/shared';
import { useEffect, useState } from 'react';
import { playBonus } from '../sounds';

export function BonusFx({
  current,
  sound,
}: {
  current: CurrentQuestionView | null;
  sound: boolean;
}) {
  // A bonus already showing when this screen opened is not re-announced.
  const [firstId] = useState(() => (current?.bonusMultiplier ? current.questionId : null));
  const bonusId = current?.bonusMultiplier ? current.questionId : null;
  const fresh = bonusId !== null && bonusId !== firstId;

  useEffect(() => {
    if (fresh && sound) playBonus();
  }, [fresh, sound, bonusId]);

  return null;
}
