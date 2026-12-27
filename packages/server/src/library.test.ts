// Question library (SPEC C-3, C-4, C-8, C-9, C-11; ARCHITECTURE AD-16).
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allCategoryQuestions } from '@wits/shared';
import { QuestionLibrary } from './library';

const contentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content');
const tempDir = () => mkdtempSync(path.join(tmpdir(), 'wits-lib-'));

const v1Set = (id: string) =>
  JSON.stringify({
    schemaVersion: 1,
    id,
    name: `Set ${id}`,
    categories: [
      {
        id: 'cat',
        name: 'Cat',
        questions: [{ id: 'q1', prompt: 'Secret prompt', answer: 'Secret answer', value: 100 }],
      },
    ],
  });

describe('built-in content (C-3, C-8)', () => {
  it('loads every built-in set, valid, with the starter as the default board', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    const ids = lib.catalog().map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'starter',
        'nature-and-space',
        'pop-culture',
        'music',
        'literature',
        'video-games',
      ]),
    );
    expect(lib.defaultColumns(8)).toHaveLength(6);
    expect(lib.defaultColumns(8).every((k) => k.startsWith('starter/'))).toBe(true);
    for (const c of lib.get('starter')!.categories) {
      expect(c.questions.map((q) => q.value)).toEqual([200, 400, 600, 800, 1000]);
    }
  });

  it('lists names and counts in the catalog but never questions or answers (R-6)', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    const catalog = JSON.stringify(lib.catalog());
    expect(catalog).not.toContain('Canberra');
    const animals = lib.catalog().find((s) => s.id === 'nature-and-space')!.categories[0]!;
    expect(animals).toMatchObject({ key: 'nature-and-space/animals', questionCount: 15 });
    expect(animals.subcategories.map((s) => s.key)).toContain('nature-and-space/animals/birds');
  });

  it('gives every built-in column a question at every value, so no board has a gap (G-2, C-10)', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    const values = (qs: { value: number }[]) =>
      [...new Set(qs.map((q) => q.value))].sort((a, b) => a - b);
    for (const { id } of lib.catalog()) {
      for (const c of lib.get(id)!.categories) {
        const columns = [{ name: c.name, questions: allCategoryQuestions(c) }, ...c.subcategories];
        for (const column of columns) {
          expect(values(column.questions), `${id}: ${column.name}`).toEqual([
            200, 400, 600, 800, 1000,
          ]);
        }
      }
    }
  });
});

describe('resolve (C-8, C-9)', () => {
  it('makes a whole category one column with all its questions, ids namespaced', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    const r = lib.resolve(['nature-and-space/animals', 'nature-and-space/space']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data[0]).toMatchObject({ name: 'Animals', parentName: null });
    expect(r.data[0]!.questions).toHaveLength(15);
    expect(r.data[0]!.questions[0]!.id).toBe('nature-and-space/mammals-200');
  });

  it('makes a sub-category its own column with its parent named', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    const r = lib.resolve(['nature-and-space/animals/birds']);
    expect(r.ok && r.data[0]).toMatchObject({ name: 'Birds', parentName: 'Animals' });
  });

  it('refuses unknown keys', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    expect(lib.resolve(['starter/nope']).ok).toBe(false);
    expect(lib.resolve(['nature-and-space/animals/nope']).ok).toBe(false);
    expect(lib.resolve(['garbage']).ok).toBe(false);
  });
});

describe('import, export, delete (C-4, C-11)', () => {
  it('saves an import to disk, migrated to v2, and loads it again after a restart', async () => {
    const dir = tempDir();
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: dir });
    const r = await lib.importSet(v1Set('mine'));
    expect(r.ok).toBe(true);
    const saved = JSON.parse(readFileSync(path.join(dir, 'mine.json'), 'utf8'));
    expect(saved.schemaVersion).toBe(2);

    const again = await QuestionLibrary.load({ builtInDir: contentDir, importDir: dir });
    expect(again.catalog().find((s) => s.id === 'mine')).toMatchObject({ builtIn: false });
  });

  it('exports any set as v2 JSON', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    const r = lib.exportSet('starter');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.fileName).toBe('starter.json');
      expect(JSON.parse(r.data.json).schemaVersion).toBe(2);
    }
  });

  it('explains what is wrong with a bad file', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: tempDir() });
    const notJson = await lib.importSet('{ nope');
    expect(!notJson.ok && notJson.message).toMatch(/not valid JSON/);
    const invalid = await lib.importSet(
      JSON.stringify({ schemaVersion: 2, id: 'x', name: 'X', categories: [] }),
    );
    expect(!invalid.ok && invalid.message).toMatch(/not a valid question set/);
  });

  it('refuses files over 1 MB, built-in ids, and duplicate imports', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: tempDir() });
    expect((await lib.importSet(' '.repeat(1_000_001))).ok).toBe(false);
    expect((await lib.importSet(v1Set('starter'))).ok).toBe(false);
    expect((await lib.importSet(v1Set('dup'))).ok).toBe(true);
    expect((await lib.importSet(v1Set('dup'))).ok).toBe(false);
  });

  it('refuses to import when the server has no import folder', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: null });
    expect((await lib.importSet(v1Set('mine'))).ok).toBe(false);
  });

  it('deletes imported sets and their files, but never built-in ones', async () => {
    const dir = tempDir();
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: dir });
    await lib.importSet(v1Set('gone'));
    expect((await lib.deleteSet('gone')).ok).toBe(true);
    expect(existsSync(path.join(dir, 'gone.json'))).toBe(false);
    expect(lib.get('gone')).toBeUndefined();
    expect((await lib.deleteSet('starter')).ok).toBe(false);
  });

  it('skips a broken imported file at start-up instead of crashing', async () => {
    const dir = tempDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'broken.json'), '{ nope');
    const warnings: string[] = [];
    const lib = await QuestionLibrary.load({
      builtInDir: contentDir,
      importDir: dir,
      warn: (m) => warnings.push(m),
    });
    expect(lib.get('starter')).toBeDefined();
    expect(warnings).toHaveLength(1);
  });
});

describe('saving from the editor (C-13)', () => {
  const draft = (id: string, answer = 'A') => ({
    schemaVersion: 2,
    id,
    name: `Draft ${id}`,
    categories: [
      {
        id: 'c',
        name: 'C',
        questions: [{ id: 'q', prompt: 'P', answer, value: 100 }],
        subcategories: [],
      },
    ],
  });

  it('creates a new set, then saves changes over it', async () => {
    const dir = tempDir();
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: dir });
    expect((await lib.saveSet(draft('mine'), null)).ok).toBe(true);
    const at = { id: 'mine', revision: lib.revision('mine')! };
    expect((await lib.saveSet(draft('mine', 'Changed'), at)).ok).toBe(true);
    const saved = JSON.parse(readFileSync(path.join(dir, 'mine.json'), 'utf8'));
    expect(saved.categories[0].questions[0].answer).toBe('Changed');
  });

  it('checks a draft like an import and reports the problem paths', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: tempDir() });
    const r = await lib.saveSet(draft('bad', ''), null);
    expect(!r.ok && r.message).toMatch(/categories.0.questions.0.answer/);
  });

  it('never writes over a built-in set, a different id, or an existing id', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: tempDir() });
    const starter = { id: 'starter', revision: lib.revision('starter')! };
    expect((await lib.saveSet(draft('starter'), starter)).ok).toBe(false);
    expect((await lib.saveSet(draft('starter'), null)).ok).toBe(false);
    await lib.saveSet(draft('one'), null);
    expect(
      (await lib.saveSet(draft('two'), { id: 'one', revision: lib.revision('one')! })).ok,
    ).toBe(false);
    expect((await lib.saveSet(draft('one'), null)).ok).toBe(false);
  });

  it('refuses a save over a set that changed since the editor opened it (C-14)', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: tempDir() });
    await lib.saveSet(draft('shared'), null);
    const opened = { id: 'shared', revision: lib.revision('shared')! };
    expect((await lib.saveSet(draft('shared', 'First'), opened)).ok).toBe(true);
    expect(lib.revision('shared')).not.toBe(opened.revision);
    const stale = await lib.saveSet(draft('shared', 'Second'), opened);
    expect(!stale.ok && stale.message).toMatch(/changed by someone else/);
    expect(lib.get('shared')?.categories[0]?.questions[0]?.answer).toBe('First');
  });

  it('lets only one of two saves started together from one revision through (C-14)', async () => {
    const lib = await QuestionLibrary.load({ builtInDir: contentDir, importDir: tempDir() });
    await lib.saveSet(draft('race'), null);
    const opened = { id: 'race', revision: lib.revision('race')! };
    const results = await Promise.all([
      lib.saveSet(draft('race', 'X'), opened),
      lib.saveSet(draft('race', 'Y'), opened),
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, false]);
    expect(lib.get('race')?.categories[0]?.questions[0]?.answer).toBe('X');
  });
});
