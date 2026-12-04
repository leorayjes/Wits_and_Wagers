// The addresses phones could open, and the best guess among them (SPEC R-9, R-14;
// ARCHITECTURE AD-13, AD-31).
import { isIP } from 'node:net';
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';
import type { JoinOption } from '@wits/shared';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);
const VIRTUAL_ADAPTER =
  /vethernet|docker|virtualbox|vmware|wsl|hyper-v|tailscale|zerotier|^zt|utun|^tun|^tap|^wg|wireguard|vpn|nordlynx|br-|veth/i;

/** One IPv4 address of one network adapter. */
export interface NetworkAddress {
  /** The adapter's name, as the operating system gives it (e.g. "Wi-Fi", "eth0"). */
  name: string;
  address: string;
}

export const PUBLIC_URL_LABEL = 'PUBLIC_URL';
export const SCREEN_LABEL = "This screen's address";

/**
 * Every address the join QR could use, best guess first (AD-31): PUBLIC_URL, the screen's
 * own origin unless it is loopback, then each adapter's address. An address is listed once.
 */
export function joinOptions(opts: {
  publicUrl?: string | undefined;
  displayOrigin?: string | undefined;
  network: readonly NetworkAddress[];
  fallbackPort: number;
}): JoinOption[] {
  const options: JoinOption[] = [];
  if (opts.publicUrl)
    options.push({ url: stripTrailingSlash(opts.publicUrl), label: PUBLIC_URL_LABEL });

  const origin = parseOrigin(opts.displayOrigin);
  const reachable = origin && !LOOPBACK_HOSTS.has(origin.hostname);
  if (reachable) add(options, { url: origin.origin, label: SCREEN_LABEL });

  // An adapter's address takes the screen's port when the screen was opened at an address
  // (in dev, Vite's port); a screen opened at a hostname, like a tunnel, says nothing about it.
  const keepPort = origin && (!reachable || isIP(origin.hostname.replace(/^\[|\]$/g, '')) !== 0);
  const protocol = keepPort ? origin.protocol : 'http:';
  const port = keepPort ? origin.port : String(opts.fallbackPort);
  for (const a of opts.network) {
    add(options, { url: `${protocol}//${a.address}${port ? `:${port}` : ''}`, label: a.name });
  }
  return options;
}

/** The best guess (AD-13): the first option, or this machine itself when there is none. */
export function bestJoinUrl(options: readonly JoinOption[], fallbackPort: number): string {
  return options[0]?.url ?? `http://localhost:${fallbackPort}`;
}

/** The screen's own address keeps its place, but says which adapter it is. */
function add(options: JoinOption[], option: JoinOption): void {
  const same = options.find((o) => o.url === option.url);
  if (!same) options.push(option);
  else if (same.label === SCREEN_LABEL) same.label = `${option.label} (this screen's address)`;
}

/**
 * IPv4 addresses of this machine's adapters: physical-looking adapters first, then virtual
 * ones (VPN, Docker, WSL), each group by how home-network-like the address is (AD-31).
 */
export function networkAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): NetworkAddress[] {
  const found: { name: string; address: string; rank: number }[] = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    const virtual = VIRTUAL_ADAPTER.test(name);
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      found.push({ name, address: a.address, rank: (virtual ? 10 : 0) + rankPrivate(a.address) });
    }
  }
  return found.sort((x, y) => x.rank - y.rank).map(({ name, address }) => ({ name, address }));
}

function rankPrivate(ip: string): number {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

function parseOrigin(origin: string | undefined): URL | null {
  try {
    return origin ? new URL(origin) : null;
  } catch {
    return null;
  }
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}
