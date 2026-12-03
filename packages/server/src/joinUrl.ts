// Works out the address phones should open (SPEC R-9; ARCHITECTURE AD-13).
import { networkInterfaces } from 'node:os';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);
const VIRTUAL_ADAPTER =
  /vethernet|docker|virtualbox|vmware|wsl|hyper-v|tailscale|zerotier|utun|br-|veth/i;

/**
 * Priority: PUBLIC_URL → the display's own origin (unless loopback) → that origin with its
 * host swapped for the machine's LAN address (keeping the port, so it works in dev and prod).
 */
export function resolveJoinUrl(opts: {
  publicUrl?: string | undefined;
  displayOrigin?: string | undefined;
  lanAddress?: string | null | undefined;
  fallbackPort: number;
}): string {
  if (opts.publicUrl) return stripTrailingSlash(opts.publicUrl);

  let origin: URL | null;
  try {
    origin = opts.displayOrigin ? new URL(opts.displayOrigin) : null;
  } catch {
    origin = null;
  }

  if (origin && !LOOPBACK_HOSTS.has(origin.hostname)) return stripTrailingSlash(origin.origin);

  const host = opts.lanAddress ?? 'localhost';
  const protocol = origin?.protocol ?? 'http:';
  const port = origin ? origin.port : String(opts.fallbackPort);
  return `${protocol}//${host}${port ? `:${port}` : ''}`;
}

/** Private IPv4 addresses of physical-looking adapters, best guess first. */
export function lanAddresses(): string[] {
  const found: { address: string; rank: number }[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (VIRTUAL_ADAPTER.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      found.push({ address: a.address, rank: rankPrivate(a.address) });
    }
  }
  return found.sort((x, y) => x.rank - y.rank).map((f) => f.address);
}

function rankPrivate(ip: string): number {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}
