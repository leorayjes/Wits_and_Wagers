import { describe, expect, it } from 'vitest';
import { resolveJoinUrl } from './joinUrl';

describe('resolveJoinUrl (R-9, AD-13)', () => {
  it('prefers PUBLIC_URL', () => {
    expect(
      resolveJoinUrl({
        publicUrl: 'https://trivia.example.com/',
        displayOrigin: 'http://192.168.1.5:3000',
        lanAddress: '192.168.1.5',
        fallbackPort: 3000,
      }),
    ).toBe('https://trivia.example.com');
  });

  it("uses the display's origin when it is reachable from other devices", () => {
    expect(
      resolveJoinUrl({ displayOrigin: 'https://abc.trycloudflare.com', fallbackPort: 3000 }),
    ).toBe('https://abc.trycloudflare.com');
  });

  it('swaps a localhost origin for the LAN address, keeping the port', () => {
    expect(
      resolveJoinUrl({
        displayOrigin: 'http://localhost:5173',
        lanAddress: '192.168.1.20',
        fallbackPort: 3000,
      }),
    ).toBe('http://192.168.1.20:5173');
  });

  it('falls back to the LAN address and server port without an origin', () => {
    expect(resolveJoinUrl({ lanAddress: '10.0.0.7', fallbackPort: 3000 })).toBe(
      'http://10.0.0.7:3000',
    );
  });
});
