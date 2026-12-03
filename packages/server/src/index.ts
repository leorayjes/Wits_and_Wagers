// Entry point (ARCHITECTURE AD-12): reads env, starts one HTTP + Socket.IO server.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWitsServer } from './app';
import { QuestionLibrary } from './library';
import { lanAddresses } from './joinUrl';

// Works from both src/ (dev, via tsx) and dist/ (built): each is two levels below the repo's packages/.
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const publicUrl = process.env.PUBLIC_URL || undefined;
const clientDist = process.env.CLIENT_DIST ?? path.join(repoRoot, 'packages/client/dist');
const contentDir = process.env.CONTENT_DIR ?? path.join(repoRoot, 'content');
// Imported sets live here (SPEC C-4); git-ignored.
const dataDir = process.env.DATA_DIR ?? path.join(repoRoot, 'data');

const library = await QuestionLibrary.load({
  builtInDir: contentDir,
  importDir: path.join(dataDir, 'question-sets'),
  warn: (message) => console.warn(message),
});
const lan = lanAddresses();
const { httpServer, manager } = createWitsServer({
  library,
  clientDist,
  publicUrl,
  lanAddress: lan[0] ?? null,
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
  for (const ip of lan) console.log(`  Network: http://${ip}:${port}`);
  if (publicUrl) console.log(`  Public:  ${publicUrl}  (used in the join QR)`);
});

const shutdown = () => {
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
