// Sound on the display, including after a reload (SPEC G-21, G-10; ARCHITECTURE AD-30).
import { useEffect, useSyncExternalStore } from 'react';
import { audioReady, onAudioChange, unlockAudio } from './sounds';

/**
 * Browsers start audio only during a tap. On touch screens that is the lift, not the press,
 * so listen for every event a browser may count.
 */
const TAPS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

/** Whether the display's sound is really on, starting it whenever the browser lets us. */
export function useDisplaySound(): boolean {
  const on = useSyncExternalStore(onAudioChange, audioReady);

  // Straight away: works where the browser allows autoplay for this address.
  useEffect(() => unlockAudio(), []);

  // Otherwise the first tap or key anywhere on the display, not only the sound button.
  useEffect(() => {
    if (on) return;
    const start = () => unlockAudio();
    for (const type of TAPS) window.addEventListener(type, start, true);
    return () => {
      for (const type of TAPS) window.removeEventListener(type, start, true);
    };
  }, [on]);

  return on;
}
