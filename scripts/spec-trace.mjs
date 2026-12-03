// Parses requirement IDs out of SPEC.md and references out of any text (SPEC T-1 to T-3).
// Format contract (documented in SPEC.md §1): a requirement is a Markdown table row whose
// first cell is its ID, e.g. `| G-4 | ... | Brief | 1 |`; the last cell is its phase.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PREFIXES = 'RGWCNT';
const ROW = new RegExp(`^\\|\\s*([${PREFIXES}]-\\d+)\\s*\\|`);
const ID = new RegExp(`\\b([${PREFIXES}])-(\\d+)\\b`, 'g');
// "G-7–G-9" (en dash) or "G-7-G-9" or "G-7 to G-9"
const RANGE = new RegExp(`\\b([${PREFIXES}])-(\\d+)\\s*(?:–|-|to)\\s*\\1-(\\d+)\\b`, 'g');
const WILDCARD = new RegExp(`\\b([${PREFIXES}])-\\*`, 'g');
const AD = /\bAD-(\d+)\b/g;
const AD_RANGE = /\bAD-(\d+)\s*(?:–|-|to)\s*AD-(\d+)\b/g;

export function read(rel) {
  return readFileSync(path.join(ROOT, rel), 'utf8');
}

/** Requirement IDs defined in SPEC.md → { phase, line }. */
export function parseSpec(text) {
  const ids = new Map();
  const errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const m = ROW.exec(line);
    if (!m) return;
    const id = m[1];
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    const phase = cells.at(-1);
    if (ids.has(id)) errors.push(`SPEC.md:${i + 1}: ${id} is defined twice`);
    if (!/^\d+$/.test(phase ?? '')) {
      errors.push(`SPEC.md:${i + 1}: ${id} needs a phase number in its last column`);
    }
    ids.set(id, { phase, line: i + 1 });
  });
  return { ids, errors };
}

/** Every spec ID, wildcard and AD reference in a piece of text (ranges expanded). */
export function extractRefs(text) {
  const spec = new Set();
  const wildcards = new Set();
  const ad = new Set();
  for (const m of text.matchAll(RANGE)) {
    for (let n = Number(m[2]); n <= Number(m[3]); n++) spec.add(`${m[1]}-${n}`);
  }
  for (const m of text.matchAll(ID)) spec.add(`${m[1]}-${m[2]}`);
  for (const m of text.matchAll(WILDCARD)) wildcards.add(m[1]);
  for (const m of text.matchAll(AD_RANGE)) {
    for (let n = Number(m[1]); n <= Number(m[2]); n++) ad.add(n);
  }
  for (const m of text.matchAll(AD)) ad.add(Number(m[1]));
  return { spec, wildcards, ad };
}

/** Architecture decisions: number → { line, serves (the Serves: line or null) }. */
export function parseDecisions(text) {
  const decisions = new Map();
  const errors = [];
  const lines = text.split(/\r?\n/);
  let currentAd = null;
  lines.forEach((line, i) => {
    const heading = /^###\s+AD-(\d+)\b/.exec(line);
    if (heading) {
      const n = Number(heading[1]);
      if (decisions.has(n)) errors.push(`ARCHITECTURE.md:${i + 1}: AD-${n} is defined twice`);
      currentAd = { line: i + 1, serves: null };
      decisions.set(n, currentAd);
      return;
    }
    if (/^#{1,3}\s/.test(line)) currentAd = null;
    // The first Serves line counts; later mentions are prose.
    if (currentAd && !currentAd.serves && /\*\*Serves:\*\*/.test(line)) currentAd.serves = line;
  });
  return { decisions, errors };
}

/** TODO tasks with the `## ` section they sit in. */
export function parseTasks(text) {
  const tasks = [];
  let section = '';
  text.split(/\r?\n/).forEach((line, i) => {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) section = h[1];
    if (/^\s*- \[[ xX]\]\s/.test(line)) tasks.push({ section, text: line, line: i + 1 });
  });
  return tasks;
}
