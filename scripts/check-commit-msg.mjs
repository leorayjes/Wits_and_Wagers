#!/usr/bin/env node
// commit-msg hook (SPEC T-3; ARCHITECTURE AD-14): every commit names the requirements it
// serves in a trailer, e.g.
//   Spec: G-4, R-9
//   Spec: G-6–G-9, AD-6
//   Spec: none (dependency bump)
import { readFileSync } from 'node:fs';
import { extractRefs, parseSpec, read } from './spec-trace.mjs';

const file = process.argv[2];
if (!file) {
  console.error('usage: check-commit-msg.mjs <commit message file>');
  process.exit(2);
}

const message = readFileSync(file, 'utf8')
  .split(/^# -+ >8 -+$/m)[0] // drop `git commit -v` diff
  .split(/\r?\n/)
  .filter((l) => !l.startsWith('#'))
  .join('\n')
  .trim();

const subject = message.split('\n')[0] ?? '';
if (/^(Merge|Revert) /.test(subject) || /^(fixup|squash|amend)! /.test(subject)) process.exit(0);

const trailer = /^Spec:\s*(.*)$/im.exec(message);
const fail = (why) => {
  console.error(`Commit message check failed: ${why}`);
  console.error('Add a trailer naming the SPEC.md requirements this change serves, e.g.');
  console.error('  Spec: G-4, R-9');
  console.error('or, for changes with no product effect:');
  console.error('  Spec: none (dependency bump)');
  process.exit(1);
};

if (!trailer) fail('no "Spec:" line.');
const value = trailer[1].trim();

if (/^none\b/i.test(value)) {
  if (!/^none\s*\(\s*\S.*\)\s*$/i.test(value)) fail('"Spec: none" needs a reason in brackets.');
  process.exit(0);
}

const { ids } = parseSpec(read('SPEC.md'));
const refs = extractRefs(value);
if (refs.spec.size === 0) fail(`"Spec: ${value}" names no requirement IDs.`);
const unknown = [...refs.spec].filter((id) => !ids.has(id));
if (unknown.length > 0) fail(`not in SPEC.md: ${unknown.join(', ')}.`);
