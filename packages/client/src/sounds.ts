// Right/Wrong cues, synthesized with Web Audio so there are no sound files to ship
// (SPEC G-10; ARCHITECTURE AD-10). Browsers need one user tap before audio can play.
let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}

export function audioReady(): boolean {
  return ctx?.state === 'running';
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
