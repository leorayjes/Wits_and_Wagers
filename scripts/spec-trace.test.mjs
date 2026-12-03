// Tests for the spec traceability tooling (SPEC T-1 to T-3).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, extractRefs, parseDecisions, parseSpec, parseTasks } from './spec-trace.mjs';

describe('parseSpec', () => {
  it('reads IDs and phases from requirement rows only', () => {
    const { ids, errors } = parseSpec(
      [
        '| ID | Requirement | Source | Phase |',
        '| G-1 | Do a thing. | Brief | 1 |',
        'G-2 in prose',
      ].join('\n'),
    );
    expect([...ids.keys()]).toEqual(['G-1']);
    expect(ids.get('G-1')?.phase).toBe('1');
    expect(errors).toEqual([]);
  });

  it('flags duplicates and missing phases', () => {
    const { errors } = parseSpec('| G-1 | a | Brief | 1 |\n| G-1 | b | Brief | soon |');
    expect(errors).toHaveLength(2);
  });
});

describe('extractRefs', () => {
  it('expands ranges written with an en dash, hyphen or "to"', () => {
    const { spec } = extractRefs('G-7–G-9 and C-1-C-2 and W-3 to W-4');
    expect([...spec].sort()).toEqual(['C-1', 'C-2', 'G-7', 'G-8', 'G-9', 'W-3', 'W-4']);
  });

  it('finds wildcards and decisions, and ignores look-alikes', () => {
    const refs = extractRefs('R-* and AD-1–AD-3, plus UTF-8, x-1, CONTENT-9');
    expect([...refs.wildcards]).toEqual(['R']);
    expect([...refs.ad]).toEqual([1, 2, 3]);
    expect(refs.spec.size).toBe(0);
  });
});

describe('parseDecisions', () => {
  it('takes the first Serves line of each decision', () => {
    const { decisions } = parseDecisions(
      ['### AD-1 — One', '- **Serves:** G-1', 'mentions **Serves:** later', '## Next'].join('\n'),
    );
    expect(decisions.get(1)?.serves).toBe('- **Serves:** G-1');
  });
});

describe('parseTasks', () => {
  it('records each task with its section', () => {
    const tasks = parseTasks('## Phase 0\n- [x] plan\n## Phase 1\n- [ ] build (G-1)');
    expect(tasks.map((t) => t.section)).toEqual(['Phase 0', 'Phase 1']);
  });
});

describe('check-commit-msg', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wits-msg-'));
  const run = (message) => {
    const file = path.join(dir, 'MSG');
    writeFileSync(file, message);
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'scripts/check-commit-msg.mjs'), file], {
        stdio: 'pipe',
      });
      return true;
    } catch {
      return false;
    }
  };

  it('accepts real requirement IDs, ranges, and none with a reason', () => {
    expect(run('Add buzzer\n\nSpec: G-4, R-9\n')).toBe(true);
    expect(run('Judge flow\n\nSpec: G-6–G-9, AD-6\n')).toBe(true);
    expect(run('Bump deps\n\nSpec: none (dependency bump)\n')).toBe(true);
  });

  it('rejects a missing trailer, unknown IDs, and a bare none', () => {
    expect(run('Add buzzer\n')).toBe(false);
    expect(run('Add buzzer\n\nSpec: G-999\n')).toBe(false);
    expect(run('Add buzzer\n\nSpec: AD-6\n')).toBe(false);
    expect(run('Tidy\n\nSpec: none\n')).toBe(false);
  });

  it('ignores comment lines and lets merges through', () => {
    expect(run('Add buzzer\n# Spec: G-4\n')).toBe(false);
    expect(run('Merge branch main\n')).toBe(true);
  });
});
