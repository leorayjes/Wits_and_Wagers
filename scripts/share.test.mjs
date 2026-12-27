// Tests for npm run share (SPEC N-23; ARCHITECTURE AD-35).
import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { findTunnelUrl, isListening } from './share.mjs';

describe('findTunnelUrl', () => {
  it("finds the link in cloudflared's banner", () => {
    const banner =
      '2026-12-26T00:00:00Z INF |  Your quick Tunnel has been created! Visit it at:  |\n' +
      '2026-12-26T00:00:00Z INF |  https://some-random-words.trycloudflare.com       |\n';
    expect(findTunnelUrl(banner)).toBe('https://some-random-words.trycloudflare.com');
  });

  it("doesn't take the API's address in an error for the link", () => {
    const error =
      'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": EOF';
    expect(findTunnelUrl(error)).toBeNull();
  });
});

describe('isListening', () => {
  it('tells a port in use from a free one', async () => {
    const server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    expect(await isListening(port)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await isListening(port)).toBe(false);
  });
});
