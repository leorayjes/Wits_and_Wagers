#!/usr/bin/env node
// Verifies that docs and code map to the spec (SPEC T-1, T-2; ARCHITECTURE AD-14).
//   1. Every requirement in SPEC.md is well formed and unique.
//   2. Every spec/AD reference in the docs and source exists.
//   3. Every architecture decision cites the requirements it serves.
//   4. Every TODO task after Phase 0 cites at least one requirement.
//   5. Every requirement is covered by at least one TODO task.
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { ROOT, extractRefs, parseDecisions, parseSpec, parseTasks, read } from './spec-trace.mjs';

const errors = [];

const spec = parseSpec(read('SPEC.md'));
errors.push(...spec.errors);
const prefixes = new Set([...spec.ids.keys()].map((id) => id[0]));

const arch = parseDecisions(read('ARCHITECTURE.md'));
errors.push(...arch.errors);
const adNumbers = [...arch.decisions.keys()].sort((a, b) => a - b);
adNumbers.forEach((n, i) => {
  if (n !== i + 1)
    errors.push(
      `ARCHITECTURE.md: decisions must be numbered AD-1..AD-n; found AD-${n} in position ${i + 1}`,
    );
});
for (const [n, d] of arch.decisions) {
  if (!d.serves) {
    errors.push(`ARCHITECTURE.md:${d.line}: AD-${n} has no **Serves:** line`);
  } else if (extractRefs(d.serves).spec.size === 0) {
    errors.push(`ARCHITECTURE.md:${d.line}: AD-${n} must serve at least one spec requirement`);
  }
}

// 2. Dangling references in docs and source.
const files = ['SPEC.md', 'ARCHITECTURE.md', 'TODO.md', 'README.md']
  .filter((f) => existsSync(path.join(ROOT, f)))
  .concat(sourceFiles('packages'), sourceFiles('e2e'), sourceFiles('docs'));
for (const file of files) {
  read(file)
    .split(/\r?\n/)
    .forEach((line, i) => {
      const refs = extractRefs(line);
      for (const id of refs.spec) {
        if (!spec.ids.has(id)) errors.push(`${file}:${i + 1}: ${id} is not defined in SPEC.md`);
      }
      for (const p of refs.wildcards) {
        if (!prefixes.has(p)) errors.push(`${file}:${i + 1}: ${p}-* matches no requirements`);
      }
      for (const n of refs.ad) {
        if (!arch.decisions.has(n))
          errors.push(`${file}:${i + 1}: AD-${n} is not in ARCHITECTURE.md`);
      }
    });
}

// 4 & 5. TODO tasks.
const tasks = parseTasks(read('TODO.md'));
const covered = new Set();
for (const t of tasks) {
  const refs = extractRefs(t.text).spec;
  refs.forEach((id) => covered.add(id));
  if (refs.size === 0 && !/Phase 0/i.test(t.section)) {
    errors.push(`TODO.md:${t.line}: task cites no spec requirement: ${t.text.trim()}`);
  }
}
for (const [id, { line }] of spec.ids) {
  if (!covered.has(id)) errors.push(`SPEC.md:${line}: ${id} is not covered by any TODO.md task`);
}

if (errors.length > 0) {
  console.error(`Spec trace failed (${errors.length}):`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(
  `Spec trace OK: ${spec.ids.size} requirements, ${arch.decisions.size} decisions, ` +
    `${tasks.length} tasks, ${files.length} files scanned.`,
);

function sourceFiles(dir) {
  const out = [];
  const walk = (rel) => {
    for (const name of readdirSync(path.join(ROOT, rel))) {
      if (name === 'node_modules' || name === 'dist') continue;
      const child = path.posix.join(rel, name);
      if (statSync(path.join(ROOT, child)).isDirectory()) walk(child);
      else if (/\.(ts|tsx|css|mjs|md)$/.test(name)) out.push(child);
    }
  };
  walk(dir);
  return out;
}
