#!/usr/bin/env node
// Checks that package-lock.json still lists every platform's native packages (SPEC N-18;
// ARCHITECTURE AD-24).
//   node scripts/check-lockfile.mjs [path/to/package-lock.json]
// Tools like esbuild and rolldown ship one optional package per platform. A correct lockfile
// keeps an entry for every one of them, so `npm ci` works on Windows, Linux and macOS alike.
// npm before 11.21.3 could silently drop them when a package was added (npm/cli#4828).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Every optional dependency a locked package declares must have its own entry, either
 * nested under that package or hoisted. Returns the missing ones as "parent -> name".
 */
export function missingOptionalPackages(lock) {
  const packages = lock.packages ?? {};
  const missing = [];
  for (const [location, entry] of Object.entries(packages)) {
    if (!location || !entry.optionalDependencies) continue;
    for (const name of Object.keys(entry.optionalDependencies)) {
      const nested = `${location}/node_modules/${name}`;
      const hoisted = `node_modules/${name}`;
      if (!(nested in packages) && !(hoisted in packages)) {
        missing.push(`${location.replace(/^.*node_modules\//, '')} -> ${name}`);
      }
    }
  }
  return missing;
}

function main() {
  const file = process.argv[2] ?? path.join(ROOT, 'package-lock.json');
  const lock = JSON.parse(readFileSync(file, 'utf8'));
  const missing = missingOptionalPackages(lock);
  if (missing.length === 0) {
    console.log('Lockfile OK: every optional platform package is listed.');
    return;
  }
  console.error(`Lockfile check failed: ${missing.length} optional packages are missing, e.g.`);
  for (const m of missing.slice(0, 8)) console.error(`  ${m}`);
  console.error(
    [
      'Other platforms (or CI) would fail to build. Usually an older npm dropped them while',
      'adding a package. Fix: install npm 11.21.3 or newer (npm install -g npm@11), restore the',
      'lockfile (git checkout package-lock.json), and add the package again.',
    ].join('\n'),
  );
  process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
