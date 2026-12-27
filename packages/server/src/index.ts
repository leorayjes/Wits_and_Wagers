// Entry point (ARCHITECTURE AD-12): reads env, starts one HTTP + Socket.IO server.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWitsServer } from './app';
import { PlayHistory } from './history';
import { QuestionLibrary } from './library';
import { networkAddresses } from './joinUrl';

// Works from both src/ (dev, via tsx) and dist/ (built): each is two levels below the repo's packages/.
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const publicUrl = process.env.PUBLIC_URL || undefined;
const clientDist = process.env.CLIENT_DIST ?? path.join(repoRoot, 'packages/client/dist');
const contentDir = process.env.CONTENT_DIR ?? path.join(repoRoot, 'content');
// Imported sets and the play history live here (SPEC C-4, G-20); git-ignored.
const dataDir = process.env.DATA_DIR ?? path.join(repoRoot, 'data');

const library = await QuestionLibrary.load({
  builtInDir: contentDir,
  importDir: path.join(dataDir, 'question-sets'),
  warn: (message) => console.warn(message),
});
// Inside a container, the network addresses are the container's own, not the machine's
// (ARCHITECTURE AD-23), so they are no use in the join QR. Nor are they when the server only
// listens on this machine, as it does behind `npm run share` (AD-35).
const inContainer = existsSync('/.dockerenv') || process.env.container !== undefined;
const thisMachineOnly = ['127.0.0.1', 'localhost', '::1'].includes(host);
// Read again whenever views are sent, so a host can pick an adapter that came up later (AD-31).
const network = () => (inContainer || thisMachineOnly ? [] : networkAddresses());
// When each question was last shown, across lobbies and restarts (SPEC G-20, AD-28).
const history = await PlayHistory.load({
  file: path.join(dataDir, 'played.json'),
  warn: (message) => console.warn(message),
});
const { httpServer, manager } = createWitsServer({
  library,
  history,
  clientDist,
  publicUrl,
  network,
  port,
});

const sweep = setInterval(
  () => {
    const removed = manager.sweepIdle();
    if (removed.length > 0) console.log(`Removed idle games: ${removed.join(', ')}`);
  },
  10 * 60 * 1000,
);
sweep.unref();

httpServer.listen(port, host, () => {
  const sets = library.catalog();
  console.log(`Wits and Wagers server on port ${port}`);
  console.log(
    `  Question sets: ${sets.length} (${sets.filter((s) => !s.builtIn).length} imported)`,
  );
  console.log(`  Local:   http://localhost:${port}`);
  for (const a of network()) console.log(`  Network: http://${a.address}:${port}  (${a.name})`);
  if (publicUrl) console.log(`  Public:  ${publicUrl}  (used in the join QR)`);
  if (inContainer && !publicUrl) {
    console.warn(
      "  Running in a container without PUBLIC_URL: open the display through this machine's " +
        'network address (not localhost), or set PUBLIC_URL so the join QR is right. ' +
        'See docs/HOSTING.md.',
    );
  }
});

const shutdown = () => {
  // Let the last play-history write finish (AD-28).
  httpServer.close(() => void history.flush().then(() => process.exit(0)));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
