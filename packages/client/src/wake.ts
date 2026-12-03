// Keeps the screen awake during a game (SPEC N-11 to N-13; ARCHITECTURE AD-19).
//
// 1. The Screen Wake Lock API, where the browser offers it. It does only on secure pages
//    (HTTPS or localhost), so not on the plain-HTTP Wi-Fi address phones usually use.
// 2. Otherwise, or if the lock is refused, a tiny silent looping video. Playing video keeps
//    phones awake, and muted inline video may play without a tap. If it can't start yet,
//    every later tap tries again.
// 3. If neither works, the status is "blocked" and the app shows a hint (N-13).
import nosleepMedia from 'nosleep.js/src/media.js';
import { useEffect, useRef, useState } from 'react';

export type WakeStatus = 'off' | 'awake' | 'blocked';

interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

/** What ScreenWake needs from the browser; injected so it can be tested without one. */
export interface WakeEnv {
  /** Present only where the Wake Lock API is usable (secure pages). */
  wakeLock: { request(type: 'screen'): Promise<Sentinel> } | null;
  playVideo(): Promise<void>;
  pauseVideo(): void;
  isVisible(): boolean;
  on(event: 'visibilitychange' | 'pointerdown', listener: () => void): () => void;
}

export class ScreenWake {
  status: WakeStatus = 'off';
  private wanted = false;
  private lock: Sentinel | null = null;
  private pending: Promise<void> | null = null;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly env: WakeEnv,
    private readonly onChange: (status: WakeStatus) => void = () => {},
  ) {}

  start(): void {
    if (this.wanted) return;
    this.wanted = true;
    // Browsers drop wake locks and pause video when the page is hidden: re-acquire on return.
    this.offs.push(
      this.env.on('visibilitychange', () => {
        if (this.env.isVisible()) void this.acquire();
      }),
    );
    // Some browsers only start the video after a tap: any tap tries again until awake.
    this.offs.push(
      this.env.on('pointerdown', () => {
        if (this.status !== 'awake') void this.acquire();
      }),
    );
    void this.acquire();
  }

  stop(): void {
    this.wanted = false;
    for (const off of this.offs.splice(0)) off();
    const lock = this.lock;
    this.lock = null;
    if (lock) void lock.release().catch(() => {});
    this.env.pauseVideo();
    this.set('off');
  }

  /** One attempt at a time; resolves once this attempt has settled. */
  acquire(): Promise<void> {
    this.pending ??= this.tryAcquire().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async tryAcquire(): Promise<void> {
    if (!this.wanted || !this.env.isVisible()) return;
    if (this.lock) return this.set('awake');
    if (this.env.wakeLock) {
      try {
        const lock = await this.env.wakeLock.request('screen');
        if (!this.wanted) {
          void lock.release().catch(() => {});
          return;
        }
        this.lock = lock;
        lock.addEventListener('release', () => {
          if (this.lock === lock) this.lock = null; // re-acquired when visible again
        });
        return this.set('awake');
      } catch {
        // Refused (e.g. battery saver or a permissions policy): fall back to the video.
      }
    }
    try {
      await this.env.playVideo();
      if (this.wanted) this.set('awake');
    } catch {
      if (this.wanted) this.set('blocked');
    }
  }

  private set(status: WakeStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.onChange(status);
  }
}

/** The real browser environment. The silent clips come from nosleep.js (MIT, Rich Tibbett). */
export function browserWakeEnv(): WakeEnv {
  let video: HTMLVideoElement | null = null;
  const getVideo = () => {
    if (video) return video;
    const v = document.createElement('video');
    v.muted = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('title', 'Keeps the screen awake');
    for (const [type, src] of [
      ['webm', nosleepMedia.webm],
      ['mp4', nosleepMedia.mp4],
    ] as const) {
      const source = document.createElement('source');
      source.src = src;
      source.type = `video/${type}`;
      v.appendChild(source);
    }
    // As in nosleep.js: loop the short webm clip, and keep the longer mp4 clip near its start.
    v.addEventListener('loadedmetadata', () => {
      if (v.duration <= 1) v.loop = true;
      else
        v.addEventListener('timeupdate', () => {
          if (v.currentTime > 0.5) v.currentTime = Math.random();
        });
    });
    video = v;
    return v;
  };
  const canLock = window.isSecureContext && 'wakeLock' in navigator;
  return {
    wakeLock: canLock ? navigator.wakeLock : null,
    playVideo: () => getVideo().play(),
    pauseVideo: () => video?.pause(),
    isVisible: () => document.visibilityState === 'visible',
    on: (event, listener) => {
      const target: EventTarget = event === 'visibilitychange' ? document : window;
      target.addEventListener(event, listener);
      return () => target.removeEventListener(event, listener);
    },
  };
}

/** Keeps the screen awake while `active` (a game is open on this device). */
export function useScreenWake(active: boolean): WakeStatus {
  const [status, setStatus] = useState<WakeStatus>('off');
  const wake = useRef<ScreenWake | null>(null);
  useEffect(() => {
    if (!active) return;
    wake.current ??= new ScreenWake(browserWakeEnv(), setStatus);
    const current = wake.current;
    current.start();
    return () => current.stop();
  }, [active]);
  return status;
}
