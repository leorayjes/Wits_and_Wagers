#!/usr/bin/env node
// npm run share: a game night over one public link (SPEC N-23; ARCHITECTURE AD-35).
// Opens a free Cloudflare quick tunnel (no account needed), then starts the game server with
// that address in the join QR. The server listens on this machine only, so every phone comes
// through the tunnel and nobody gets a shorter route to the buzzer. The link is random and
// lasts as long as this process. Needs the cloudflared binary on PATH.
import { spawn } from 'node:child_process';
import { Resolver, resolve4, resolveNs } from 'node:dns/promises';
import { connect } from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LOOPBACK = '127.0.0.1';

/** The tunnel's public address in cloudflared's output; its API's own address doesn't count. */
export function findTunnelUrl(output) {
  return /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(output)?.[0] ?? null;
}

/** Whether something on this machine answers on `port`. */
export function isListening(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: LOOPBACK });
    const done = (answer) => {
      socket.destroy();
      resolve(answer);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * Waits until a new tunnel's name exists, normally 2 to 3 seconds. A phone that looks it up
 * too early keeps the "not found" answer for about 30 seconds, and so does the router for
 * everyone behind it. So this asks Cloudflare's own name server, which nothing caches. If it
 * can't (some networks block that), it gives up after 10 seconds.
 */
async function waitForName(hostname) {
  const giveUp = Date.now() + 10_000;
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  try {
    const [nameServer] = await resolveNs('trycloudflare.com');
    resolver.setServers([(await resolve4(nameServer))[0]]);
  } catch {
    return;
  }
  while (Date.now() < giveUp) {
    try {
      await resolver.resolve4(hostname);
      return;
    } catch {
      await sleep(500);
    }
  }
}

async function main() {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const port = Number(process.env.PORT) || 3000;
  const children = [];
  let stopping = false;

  const running = () => children.filter((c) => c.exitCode === null && c.signalCode === null);

  function shutdown(code) {
    stopping = true;
    for (const child of running()) child.kill();
    process.exit(code);
  }

  // Ctrl-C reaches the server and the tunnel too. Let them finish by themselves, so the server
  // can save its play history, and only then stop whatever is left.
  async function interrupt() {
    if (stopping) return;
    stopping = true;
    for (let i = 0; i < 30 && running().length > 0; i++) await sleep(100);
    shutdown(0);
  }
  process.on('SIGINT', () => void interrupt());
  process.on('SIGTERM', () => shutdown(0));

  function watch(child, name) {
    children.push(child);
    child.on('exit', (code) => {
      if (stopping) return;
      console.error(`\n${name} exited (code ${code ?? 'signal'}) - shutting down.`);
      shutdown(code || 1);
    });
  }

  if (await isListening(port)) {
    console.error(
      `\nPort ${port} is already in use - the game server is probably running in another ` +
        'window.\nClose it first, or run on a different port:\n' +
        `  bash:        PORT=${port + 1} npm run share\n` +
        `  PowerShell:  $env:PORT=${port + 1}; npm run share\n`,
    );
    process.exit(1);
  }

  console.log(`Opening a free Cloudflare tunnel to port ${port}...`);
  const slow = setTimeout(() => {
    console.log('(still waiting for the tunnel URL - cloudflared can take a few seconds)');
  }, 8000);

  const tunnel = spawn('cloudflared', ['tunnel', '--url', `http://${LOOPBACK}:${port}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const url = await new Promise((resolve) => {
    let output = '';
    let found = false;
    const scan = (chunk) => {
      if (found) return; // keep reading, so cloudflared never blocks on a full pipe
      output += chunk;
      const match = findTunnelUrl(output);
      if (!match) return;
      found = true;
      resolve(match);
    };
    tunnel.stdout.on('data', scan);
    tunnel.stderr.on('data', scan);
    tunnel.on('error', (err) => {
      console.error(
        err.code === 'ENOENT'
          ? '\ncloudflared is not installed (or not on PATH).\n' +
              'Install it, then run npm run share again:\n' +
              '  Windows:  winget install Cloudflare.cloudflared\n' +
              '  macOS:    brew install cloudflared\n' +
              '  Linux:    https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/\n'
          : `\ncould not start cloudflared: ${err.message}`,
      );
      shutdown(1);
    });
    // Without a link yet, what cloudflared said is the only clue to what went wrong.
    tunnel.on('exit', () => {
      if (!found && !stopping) console.error(output);
    });
    watch(tunnel, 'tunnel');
  });
  await waitForName(new URL(url).hostname);
  clearTimeout(slow);
  if (stopping) return;

  const server = spawn(process.execPath, ['packages/server/dist/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: LOOPBACK, PUBLIC_URL: url },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  watch(server, 'game server');
  while (!(await isListening(port))) await sleep(100);

  const line = '='.repeat(url.length + 4);
  console.log(`\n${line}\n  ${url}\n${line}`);
  console.log('SHARE THIS LINK, or let players scan the QR code. Everyone joins through it, in');
  console.log('the room or not, so every buzz takes the same route.');
  console.log(`Open the board on this computer at http://localhost:${port}`);
  console.log('The link dies when you close this window (Ctrl-C to stop).\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
