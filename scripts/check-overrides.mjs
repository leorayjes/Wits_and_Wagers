#!/usr/bin/env node
// Checks every temporary dependency override (SPEC N-17; ARCHITECTURE AD-2).
//   node scripts/check-overrides.mjs             offline: installed packages (pre-commit, CI)
//   node scripts/check-overrides.mjs --upstream  also asks the npm registry (CI)
// Fails when an override has stopped applying, or when upstream allows a patched version,
// meaning the override should be removed.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Each override in package.json, why it exists, and the first patched version. Shape:
 *   { parent: 'engine.io-client', dep: 'ws', patched: '8.22.3', why: 'GHSA-… (ws 8.0.0 to 8.22.2)' }
 * Empty for now: the ws override was removed on 2026-12-26, once engine.io-client 6.6.9
 * asked for ws ^8.23.0 itself.
 */
export const OVERRIDES = [];

/** "8.21.0" -> [8, 21, 0]; ignores pre-release tags. */
export function parseVersion(v) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!m) throw new Error(`Not a version: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** The lowest version a simple npm range ("~8.21.0", "^8.23.1", ">=8.0.0", "8.21.3") allows. */
export function rangeFloor(range) {
  const first = range.trim().split(/\s+/)[0] ?? '';
  return first.replace(/^[~^>=v]+/, '');
}

/**
 * - "not-applied": the installed version is still vulnerable, so the override isn't working.
 * - "removable": upstream's own range now starts at a patched version.
 * - "needed": still required, and working.
 */
export function evaluate({ declaredRange, installedVersion, patched }) {
  if (compareVersions(installedVersion, patched) < 0) return 'not-applied';
  if (compareVersions(rangeFloor(declaredRange), patched) >= 0) return 'removable';
  return 'needed';
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** The dep's version as the parent resolves it: nested first, else hoisted. */
function installedVersion(parent, dep) {
  for (const dir of [
    path.join(ROOT, 'node_modules', parent, 'node_modules', dep),
    path.join(ROOT, 'node_modules', dep),
  ]) {
    const file = path.join(dir, 'package.json');
    if (existsSync(file)) return readJson(file).version;
  }
  throw new Error(`${dep} is not installed for ${parent}; run npm ci`);
}

function main() {
  const upstream = process.argv.includes('--upstream');
  const declaredOverrides = readJson(path.join(ROOT, 'package.json')).overrides ?? {};
  const problems = [];
  for (const o of OVERRIDES) {
    if (!declaredOverrides[o.parent]?.[o.dep]) {
      problems.push(`${o.parent} > ${o.dep}: listed here but missing from package.json overrides`);
      continue;
    }
    const parentPkg = readJson(path.join(ROOT, 'node_modules', o.parent, 'package.json'));
    const installed = installedVersion(o.parent, o.dep);
    const status = evaluate({
      declaredRange: parentPkg.dependencies[o.dep],
      installedVersion: installed,
      patched: o.patched,
    });
    const label = `${o.parent}@${parentPkg.version} > ${o.dep}`;
    if (status === 'not-applied') {
      problems.push(
        `${label}: installed ${installed} is still vulnerable (${o.why}); the override isn't applying`,
      );
    } else if (status === 'removable') {
      problems.push(
        `${label}: upstream now allows ${o.dep} ${parentPkg.dependencies[o.dep]}; remove the override (AD-2)`,
      );
    } else {
      console.log(
        `ok: ${label} overridden to ${installed} (upstream still wants ${parentPkg.dependencies[o.dep]}: ${o.why})`,
      );
    }
    if (upstream) {
      const latest = execFileSync(
        'npm',
        ['view', o.parent, 'version', `dependencies.${o.dep}`, '--json'],
        {
          encoding: 'utf8',
          shell: process.platform === 'win32',
        },
      );
      const info = JSON.parse(latest);
      const range = info[`dependencies.${o.dep}`];
      if (compareVersions(rangeFloor(range), o.patched) >= 0) {
        problems.push(
          `${o.parent}@${info.version} on npm now wants ${o.dep} ${range}: update it and remove the override (AD-2)`,
        );
      } else {
        console.log(`ok: latest ${o.parent}@${info.version} on npm still wants ${o.dep} ${range}`);
      }
    }
  }
  for (const p of Object.keys(declaredOverrides)) {
    if (!OVERRIDES.some((o) => o.parent === p)) {
      problems.push(`package.json override for ${p} has no entry in scripts/check-overrides.mjs`);
    }
  }
  if (problems.length > 0) {
    console.error(`Override check failed (${problems.length}):`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
