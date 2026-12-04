import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PlayHistory } from './history';

const tempFile = () => path.join(mkdtempSync(path.join(tmpdir(), 'wits-history-')), 'played.json');

describe('PlayHistory (G-20, AD-28)', () => {
  it('starts empty when there is no file, and saves what is recorded', async () => {
    const file = tempFile();
    const warnings: string[] = [];
    const history = await PlayHistory.load({ file, warn: (m) => warnings.push(m) });
    expect(history.lastShown.size).toBe(0);
    history.record('tiny/sci-200', 100);
    history.record('tiny/geo-400', 200);
    history.record('tiny/sci-200', 300); // shown again: only the latest time is kept
    await history.flush();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      shown: { 'tiny/sci-200': 300, 'tiny/geo-400': 200 },
    });
    expect(warnings).toEqual([]);
  });

  it('comes back after a restart', async () => {
    const file = tempFile();
    const before = await PlayHistory.load({ file, warn: () => undefined });
    before.record('tiny/sci-200', 100);
    await before.flush();
    const after = await PlayHistory.load({ file, warn: () => undefined });
    expect([...after.lastShown]).toEqual([['tiny/sci-200', 100]]);
  });

  it('starts afresh from an unreadable file, says so, and replaces it', async () => {
    const file = tempFile();
    writeFileSync(file, '{ not json');
    const warnings: string[] = [];
    const history = await PlayHistory.load({ file, warn: (m) => warnings.push(m) });
    expect(history.lastShown.size).toBe(0);
    expect(warnings).toHaveLength(1);
    history.record('tiny/sci-200', 100);
    await history.flush();
    expect(JSON.parse(readFileSync(file, 'utf8')).shown).toEqual({ 'tiny/sci-200': 100 });
  });

  it('ignores entries that are not times', async () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ version: 1, shown: { a: 5, b: 'soon', c: null } }));
    const history = await PlayHistory.load({ file, warn: () => undefined });
    expect([...history.lastShown]).toEqual([['a', 5]]);
  });

  it("forgets a deleted set's questions, and only that set's", async () => {
    const file = tempFile();
    const history = await PlayHistory.load({ file, warn: () => undefined });
    history.record('gone/c-q', 1);
    history.record('gone-too/c-q', 2); // a different set whose id starts the same
    history.record('tiny/sci-200', 3);
    history.forgetSet('gone');
    await history.flush();
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).shown)).toEqual([
      'gone-too/c-q',
      'tiny/sci-200',
    ]);
  });

  it('keeps working in memory when the file cannot be written', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wits-history-'));
    writeFileSync(path.join(dir, 'blocker'), ''); // a file where a folder should be
    const warnings: string[] = [];
    const history = await PlayHistory.load({
      file: path.join(dir, 'blocker', 'played.json'),
      warn: (m) => warnings.push(m),
    });
    history.record('tiny/sci-200', 100);
    await history.flush();
    expect(history.lastShown.get('tiny/sci-200')).toBe(100);
    expect(warnings.some((m) => m.startsWith('Could not save the play history'))).toBe(true);
  });
});
