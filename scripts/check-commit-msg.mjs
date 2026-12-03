#!/usr/bin/env node
// commit-msg hook (SPEC T-3; ARCHITECTURE AD-14): every commit names the requirements it
// serves in a trailer, e.g.
//   Spec: G-4, R-9
//   Spec: G-6–G-9, AD-6
//   Spec: none (dependency bump)
// Also used by scripts/check-commits.mjs in CI (SPEC T-5).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { extractRefs, parseSpec, read } from './spec-trace.mjs';

export const HELP = [
  'Add a trailer naming the SPEC.md requirements this change serves, e.g.',
  '  Spec: G-4, R-9',
  'or, for changes with no product effect:',
  '  Spec: none (dependency bump)',
].join('\n');

/** Returns null when the message is acceptable, otherwise the reason it is not. */
export function checkCommitMessage(raw, specIds = parseSpec(read('SPEC.md')).ids) {
  const message = raw
    .split(/^# -+ >8 -+$/m)[0] // drop `git commit -v` diff
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('#'))
    .join('\n')
    .trim();

  const subject = message.split('\n')[0] ?? '';
  if (/^(Merge|Revert) /.test(subject) || /^(fixup|squash|amend)! /.test(subject)) return null;

  const trailer = /^Spec:\s*(.*)$/im.exec(message);
  if (!trailer) return 'no "Spec:" line.';
  const value = trailer[1].trim();

  if (/^none\b/i.test(value)) {
    return /^none\s*\(\s*\S.*\)\s*$/i.test(value)
      ? null
      : '"Spec: none" needs a reason in brackets.';
  }

  const refs = extractRefs(value);
  if (refs.spec.size === 0) return `"Spec: ${value}" names no requirement IDs.`;
  const unknown = [...refs.spec].filter((id) => !specIds.has(id));
  if (unknown.length > 0) return `not in SPEC.md: ${unknown.join(', ')}.`;
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: check-commit-msg.mjs <commit message file>');
    process.exit(2);
  }
  const problem = checkCommitMessage(readFileSync(file, 'utf8'));
  if (problem) {
    console.error(`Commit message check failed: ${problem}`);
    console.error(HELP);
    process.exit(1);
  }
}
