// ScreenWake with a fake browser (SPEC N-11 to N-13; ARCHITECTURE AD-19).
import { describe, expect, it, vi } from 'vitest';
import { ScreenWake, type WakeEnv } from './wake';

vi.mock('nosleep.js/src/media.js', () => ({ default: { webm: '', mp4: '' } }));

function fakeEnv(opts: { lock?: 'grant' | 'refuse' | 'none'; video?: 'play' | 'refuse' } = {}) {
  const listeners = new Map<string, Set<() => void>>();
  let visible = true;
  const released: string[] = [];
  const lockReleases: (() => void)[] = [];
  const env: WakeEnv & { requests: number; plays: number; pauses: number } = {
    requests: 0,
    plays: 0,
    pauses: 0,
    wakeLock:
      (opts.lock ?? 'grant') === 'none'
        ? null
        : {
            request: async () => {
              env.requests++;
              if (opts.lock === 'refuse') throw new Error('NotAllowedError');
              let onRelease = () => {};
              lockReleases.push(() => onRelease());
              return {
                release: async () => {
                  released.push('lock');
                },
                addEventListener: (_t, l) => {
                  onRelease = l;
                },
              };
            },
          },
    playVideo: async () => {
      env.plays++;
      if (opts.video === 'refuse') throw new Error('NotAllowedError');
    },
    pauseVideo: () => {
      env.pauses++;
    },
    isVisible: () => visible,
    on: (event, listener) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => set.delete(listener);
    },
  };
  const fire = async (event: string) => {
    for (const l of listeners.get(event) ?? []) l();
    await new Promise((r) => setTimeout(r, 0));
  };
  const setVisible = (v: boolean) => {
    visible = v;
  };
  const browserReleasesLock = () => lockReleases.at(-1)?.();
  return { env, fire, setVisible, released, browserReleasesLock, listeners };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('ScreenWake', () => {
  it('uses the Wake Lock API where it is allowed (N-11)', async () => {
    const { env } = fakeEnv();
    const statuses: string[] = [];
    const wake = new ScreenWake(env, (s) => statuses.push(s));
    wake.start();
    await settle();
    expect(env.requests).toBe(1);
    expect(env.plays).toBe(0);
    expect(statuses).toEqual(['awake']);
  });

  it('falls back to the silent video on plain-HTTP pages (no Wake Lock API)', async () => {
    const { env } = fakeEnv({ lock: 'none' });
    const wake = new ScreenWake(env);
    wake.start();
    await settle();
    expect(env.plays).toBe(1);
    expect(wake.status).toBe('awake');
  });

  it('falls back to the video when the lock is refused', async () => {
    const { env } = fakeEnv({ lock: 'refuse' });
    const wake = new ScreenWake(env);
    wake.start();
    await settle();
    expect(env.plays).toBe(1);
    expect(wake.status).toBe('awake');
  });

  it('reports blocked when nothing works, and retries on the next tap (N-13)', async () => {
    const { env, fire } = fakeEnv({ lock: 'none', video: 'refuse' });
    const wake = new ScreenWake(env);
    wake.start();
    await settle();
    expect(wake.status).toBe('blocked');
    await fire('pointerdown');
    expect(env.plays).toBe(2);
  });

  it('re-acquires the lock when the page becomes visible again', async () => {
    const { env, fire, setVisible, browserReleasesLock } = fakeEnv();
    const wake = new ScreenWake(env);
    wake.start();
    await settle();
    setVisible(false);
    browserReleasesLock(); // the browser drops it when the page is hidden
    await fire('visibilitychange');
    expect(env.requests).toBe(1); // nothing to do while hidden
    setVisible(true);
    await fire('visibilitychange');
    expect(env.requests).toBe(2);
    expect(wake.status).toBe('awake');
  });

  it('does not ask twice when taps and visibility changes overlap', async () => {
    const { env, fire } = fakeEnv({ lock: 'none', video: 'refuse' });
    const wake = new ScreenWake(env);
    wake.start(); // first attempt in flight
    await Promise.all([fire('pointerdown'), fire('pointerdown')]);
    expect(env.plays).toBeLessThanOrEqual(2);
  });

  it('lets go of everything when the game is left', async () => {
    const { env, released, listeners } = fakeEnv();
    const wake = new ScreenWake(env);
    wake.start();
    await settle();
    wake.stop();
    expect(released).toEqual(['lock']);
    expect(env.pauses).toBe(1);
    expect(wake.status).toBe('off');
    expect([...listeners.values()].every((s) => s.size === 0)).toBe(true);
  });
});
