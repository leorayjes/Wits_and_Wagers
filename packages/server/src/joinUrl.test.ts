// SPEC R-9, R-14; ARCHITECTURE AD-13, AD-31: the join addresses and the best guess.
import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { bestJoinUrl, joinOptions, networkAddresses } from './joinUrl';

const wifi = { name: 'Wi-Fi', address: '192.168.1.5' };
const wsl = { name: 'vEthernet (WSL)', address: '172.22.96.1' };

const best = (opts: Parameters<typeof joinOptions>[0]) =>
  bestJoinUrl(joinOptions(opts), opts.fallbackPort);

describe('the best guess (R-9, AD-13)', () => {
  it('prefers PUBLIC_URL', () => {
    expect(
      best({
        publicUrl: 'https://trivia.example.com/',
        displayOrigin: 'http://192.168.1.5:3000',
        network: [wifi],
        fallbackPort: 3000,
      }),
    ).toBe('https://trivia.example.com');
  });

  it("uses the display's origin when it is reachable from other devices", () => {
    expect(
      best({
        displayOrigin: 'https://abc.trycloudflare.com',
        network: [wifi],
        fallbackPort: 3000,
      }),
    ).toBe('https://abc.trycloudflare.com');
  });

  it('swaps a localhost origin for the LAN address, keeping the port', () => {
    expect(
      best({
        displayOrigin: 'http://localhost:5173',
        network: [{ name: 'Ethernet', address: '192.168.1.20' }],
        fallbackPort: 3000,
      }),
    ).toBe('http://192.168.1.20:5173');
  });

  it('falls back to the LAN address and server port without an origin', () => {
    expect(best({ network: [{ name: 'eth0', address: '10.0.0.7' }], fallbackPort: 3000 })).toBe(
      'http://10.0.0.7:3000',
    );
  });

  it('falls back to this machine with no address at all', () => {
    expect(best({ displayOrigin: 'http://localhost:3000', network: [], fallbackPort: 3000 })).toBe(
      'http://localhost:3000',
    );
  });
});

describe('joinOptions (R-14, AD-31)', () => {
  it('lists PUBLIC_URL, the screen and every adapter, labeled, in that order', () => {
    expect(
      joinOptions({
        publicUrl: 'https://trivia.example.com',
        displayOrigin: 'https://abc.trycloudflare.com',
        network: [wifi, wsl],
        fallbackPort: 3000,
      }),
    ).toEqual([
      { url: 'https://trivia.example.com', label: 'PUBLIC_URL' },
      { url: 'https://abc.trycloudflare.com', label: "This screen's address" },
      // A tunnel hostname says nothing about the server's port, so adapters use its own.
      { url: 'http://192.168.1.5:3000', label: 'Wi-Fi' },
      { url: 'http://172.22.96.1:3000', label: 'vEthernet (WSL)' },
    ]);
  });

  it("lists the screen's address once, naming its adapter", () => {
    expect(
      joinOptions({
        displayOrigin: 'http://192.168.1.5:5173',
        network: [wsl, wifi],
        fallbackPort: 3000,
      }),
    ).toEqual([
      { url: 'http://192.168.1.5:5173', label: "Wi-Fi (this screen's address)" },
      { url: 'http://172.22.96.1:5173', label: 'vEthernet (WSL)' },
    ]);
  });

  it('lists only the adapters for a screen at localhost', () => {
    expect(
      joinOptions({ displayOrigin: 'http://localhost:3000', network: [wifi], fallbackPort: 3000 }),
    ).toEqual([{ url: 'http://192.168.1.5:3000', label: 'Wi-Fi' }]);
  });
});

describe('networkAddresses (AD-31)', () => {
  const v4 = (address: string, internal = false) =>
    ({ address, family: 'IPv4', internal }) as NetworkInterfaceInfo;

  it('puts physical adapters first and virtual ones (VPN, Docker, WSL) last', () => {
    expect(
      networkAddresses({
        'vEthernet (WSL)': [v4('172.22.96.1')],
        docker0: [v4('172.17.0.1')],
        Tailscale: [v4('100.101.102.103')],
        Ethernet: [v4('10.0.0.4')],
        'Wi-Fi': [v4('192.168.1.5')],
      }),
    ).toEqual([
      { name: 'Wi-Fi', address: '192.168.1.5' },
      { name: 'Ethernet', address: '10.0.0.4' },
      { name: 'vEthernet (WSL)', address: '172.22.96.1' },
      { name: 'docker0', address: '172.17.0.1' },
      { name: 'Tailscale', address: '100.101.102.103' },
    ]);
  });

  it('skips loopback, link-local and IPv6 addresses', () => {
    expect(
      networkAddresses({
        lo: [v4('127.0.0.1', true)],
        Ethernet: [
          v4('169.254.10.20'),
          { address: 'fe80::1', family: 'IPv6', internal: false } as NetworkInterfaceInfo,
        ],
      }),
    ).toEqual([]);
  });
});
