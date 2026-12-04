// Right/Wrong cues, synthesized with Web Audio so there are no sound files to ship
// (SPEC G-10; ARCHITECTURE AD-10). Browsers need one user tap before audio can play, and a
// reload needs another, unless the browser allows autoplay for this address (G-21, AD-30).
let ctx: AudioContext | null = null;
const listeners = new Set<() => void>();

function context(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    // Running, suspended or interrupted: whatever the browser decides, screens follow it.
    ctx.addEventListener('statechange', () => {
      for (const listener of listeners) listener();
    });
  }
  return ctx;
}

/**
 * Asks the browser to start audio. During a tap it always can; without one, only where
 * autoplay is allowed, and otherwise it stays suspended until a later call from a tap.
 */
export function unlockAudio(): void {
  const audio = context();
  if (audio.state !== 'running') void audio.resume().catch(() => undefined);
}

export function audioReady(): boolean {
  return ctx?.state === 'running';
}

/** Calls `listener` whenever audio starts or stops; returns an unsubscribe. */
export function onAudioChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function tone(freq: number, start: number, duration: number, type: OscillatorType, volume = 0.2) {
  if (!ctx) return;
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

export function playCorrect(): void {
  tone(523.25, 0, 0.18, 'triangle');
  tone(659.25, 0.12, 0.18, 'triangle');
  tone(783.99, 0.24, 0.4, 'triangle');
}

export function playWrong(): void {
  tone(160, 0, 0.55, 'sawtooth', 0.15);
  tone(110, 0, 0.55, 'square', 0.08);
}

/** Rising arpeggio when a bonus question is revealed (SPEC C-7). */
export function playBonus(): void {
  [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) =>
    tone(f, i * 0.09, 0.35, 'square', 0.08),
  );
}
