#!/usr/bin/env node
// CI: checks the Spec: trailer on every commit a push or pull request brings in
// (SPEC T-3, T-5; ARCHITECTURE AD-15).
//   node scripts/check-commits.mjs <base-sha> <head-sha>
// If base is missing or unknown (new branch, force push), only head is checked.
import { execFileSync } from 'node:child_process';
import { HELP, checkCommitMessage } from './check-commit-msg.mjs';
import { parseSpec, read } from './spec-trace.mjs';

const [base, head = 'HEAD'] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const known = (sha) => {
  if (!sha || /^0+$/.test(sha)) return false;
  try {
    git('cat-file', '-e', `${sha}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

const shas = known(base)
  ? git('rev-list', '--no-merges', `${base}..${head}`).split('\n').filter(Boolean)
  : [git('rev-parse', head)];

const ids = parseSpec(read('SPEC.md')).ids;
const failures = [];
for (const sha of shas) {
  const message = git('log', '-1', '--format=%B', sha);
  const problem = checkCommitMessage(message, ids);
  if (problem) failures.push(`${sha.slice(0, 7)} ${message.split('\n')[0]}: ${problem}`);
}

if (failures.length > 0) {
  console.error(`Commit message check failed for ${failures.length} commit(s):`);
  for (const f of failures) console.error(`  ${f}`);
  console.error(HELP);
  process.exit(1);
}
console.log(`Commit messages OK (${shas.length} checked).`);
