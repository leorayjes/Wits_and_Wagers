// The question library (SPEC C-3, C-4, C-5, C-11; ARCHITECTURE AD-16).
// Built-in sets come from content/ and are read-only. Imported sets are saved one file
// per set in the import folder and offered to every later game.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  type CatalogSet,
  type ColumnSource,
  type QuestionSet,
  type Result,
  allCategoryQuestions,
  columnKey,
  countQuestions,
  fail,
  MAX_IMPORT_BYTES,
  ok,
  parseColumnKey,
  parseQuestionSet,
} from '@wits/shared';

/** Keeps a home server's disk safe from a runaway host. */
export const MAX_IMPORTED_SETS = 200;

interface Entry {
  set: QuestionSet;
  builtIn: boolean;
}

export class QuestionLibrary {
  private readonly entries = new Map<string, Entry>();

  private constructor(private readonly importDir: string | null) {}

  /**
   * Loads every *.json in builtInDir (failing loudly: those ship with the app) and in
   * importDir (skipping bad files with a warning, so one bad import can't stop the server).
   */
  static async load(opts: {
    builtInDir: string;
    importDir: string | null;
    warn?: (message: string) => void;
  }): Promise<QuestionLibrary> {
    const library = new QuestionLibrary(opts.importDir);
    for (const file of await jsonFiles(opts.builtInDir)) {
      const set = await readSetFile(file);
      if (library.entries.has(set.id)) throw new Error(`Duplicate built-in set id "${set.id}"`);
      library.entries.set(set.id, { set, builtIn: true });
    }
    if (opts.importDir) {
      for (const file of await jsonFiles(opts.importDir)) {
        try {
          const set = await readSetFile(file);
          if (library.entries.has(set.id)) throw new Error(`id "${set.id}" is already in use`);
          library.entries.set(set.id, { set, builtIn: false });
        } catch (err) {
          opts.warn?.(`Skipping imported set ${path.basename(file)}: ${(err as Error).message}`);
        }
      }
    }
    if (library.entries.size === 0) throw new Error(`No question sets in ${opts.builtInDir}`);
    return library;
  }

  /** For tests: a library from in-memory sets, all built in. */
  static fromSets(sets: QuestionSet[], importDir: string | null = null): QuestionLibrary {
    const library = new QuestionLibrary(importDir);
    for (const set of sets) library.entries.set(set.id, { set, builtIn: true });
    return library;
  }

  get(setId: string): QuestionSet | undefined {
    return this.entries.get(setId)?.set;
  }

  /** Whether a set exists and was imported or saved here, so it can be edited (C-13). */
  isImported(setId: string): boolean {
    return this.entries.get(setId)?.builtIn === false;
  }

  /**
   * What hosts see in setup: names and counts, never questions or answers (SPEC R-6).
   * `editing` marks sets locked in the editor (C-14).
   */
  catalog(editing: (setId: string) => boolean = () => false): CatalogSet[] {
    return [...this.entries.values()]
      .sort((a, b) => Number(b.builtIn) - Number(a.builtIn) || a.set.name.localeCompare(b.set.name))
      .map(({ set, builtIn }) => ({
        id: set.id,
        name: set.name,
        description: set.description ?? null,
        builtIn,
        editing: editing(set.id),
        questionCount: countQuestions(set),
        categories: set.categories.map((c) => ({
          key: columnKey(set.id, c.id),
          name: c.name,
          questionCount: allCategoryQuestions(c).length,
          subcategories: c.subcategories.map((s) => ({
            key: columnKey(set.id, c.id, s.id),
            name: s.name,
            questionCount: s.questions.length,
          })),
        })),
      }));
  }

  /** The default board for a new game: the starter set's categories (SPEC C-3). */
  defaultColumns(max: number, preferredSetId = 'starter'): string[] {
    const entries = [...this.entries.values()];
    const first =
      entries.find((e) => e.set.id === preferredSetId) ??
      entries.find((e) => e.builtIn) ??
      entries[0];
    return first
      ? first.set.categories.slice(0, max).map((c) => columnKey(first.set.id, c.id))
      : [];
  }

  /**
   * Turns column keys into their candidate questions (SPEC C-8, C-9). Question ids are
   * prefixed with the set id so they stay unique when sets are mixed.
   */
  resolve(keys: readonly string[]): Result<ColumnSource[]> {
    const sources: ColumnSource[] = [];
    for (const key of keys) {
      const parsed = parseColumnKey(key);
      const set = parsed ? this.get(parsed.setId) : undefined;
      const category = set?.categories.find((c) => c.id === parsed?.categoryId);
      if (!parsed || !set || !category) return fail('NOT_FOUND', `Unknown category "${key}".`);
      const namespaced = (q: QuestionSet['categories'][number]['questions'][number]) => ({
        ...q,
        id: `${set.id}/${q.id}`,
      });
      if (parsed.subcategoryId) {
        const sub = category.subcategories.find((s) => s.id === parsed.subcategoryId);
        if (!sub) return fail('NOT_FOUND', `Unknown sub-category "${key}".`);
        sources.push({
          key,
          name: sub.name,
          parentName: category.name,
          questions: sub.questions.map(namespaced),
        });
      } else {
        sources.push({
          key,
          name: category.name,
          parentName: null,
          questions: allCategoryQuestions(category).map(namespaced),
        });
      }
    }
    return ok(sources);
  }

  /** SPEC C-4, C-11: validates, saves to disk, and adds the set. */
  async importSet(json: string): Promise<Result<QuestionSet>> {
    if (!this.importDir) return fail('NOT_ALLOWED', 'Importing is turned off on this server.');
    if (Buffer.byteLength(json, 'utf8') > MAX_IMPORT_BYTES) {
      return fail('BAD_REQUEST', `That file is over ${MAX_IMPORT_BYTES / 1_000_000} MB.`);
    }
    let data: unknown;
    try {
      data = JSON.parse(json);
    } catch (err) {
      return fail('BAD_REQUEST', `That file is not valid JSON: ${(err as Error).message}`);
    }
    const checked = this.check(data, 'That file is not a valid question set:');
    if (!checked.ok) return checked;
    const set = checked.data;
    const existing = this.entries.get(set.id);
    if (existing?.builtIn) {
      return fail('NOT_ALLOWED', `"${set.id}" is a built-in set. Give your set a different id.`);
    }
    if (existing) {
      return fail('NOT_ALLOWED', `A set with id "${set.id}" is already imported. Delete it first.`);
    }
    return this.store(set);
  }

  /**
   * A set's revision: a hash of its stored form, so a save can tell whether the set changed
   * since the editor opened it (SPEC C-14, AD-26).
   */
  revision(setId: string): string | undefined {
    const set = this.get(setId);
    if (!set) return undefined;
    return createHash('sha256').update(JSON.stringify(set)).digest('base64url').slice(0, 16);
  }

  /**
   * SPEC C-13: saves a set written in the editor, with the same checks as an import (C-4,
   * C-11). `replace` saves over an imported set (its id can't change) and is refused unless the
   * set is still at the revision the editor opened (C-14); null creates a set.
   */
  async saveSet(
    data: unknown,
    replace: { id: string; revision: string } | null,
  ): Promise<Result<QuestionSet>> {
    if (!this.importDir) return fail('NOT_ALLOWED', 'Saving sets is turned off on this server.');
    if (Buffer.byteLength(JSON.stringify(data ?? null), 'utf8') > MAX_IMPORT_BYTES) {
      return fail('BAD_REQUEST', `That set is over ${MAX_IMPORT_BYTES / 1_000_000} MB.`);
    }
    const checked = this.check(data, 'The set has problems:');
    if (!checked.ok) return checked;
    const set = checked.data;
    const existing = this.entries.get(set.id);
    if (replace !== null) {
      const target = this.entries.get(replace.id);
      if (!target) return fail('NOT_FOUND', 'That set no longer exists.');
      if (target.builtIn) return fail('NOT_ALLOWED', 'Built-in sets are read-only. Copy it first.');
      if (set.id !== replace.id) return fail('BAD_REQUEST', "A saved set's id can't change.");
      if (this.revision(replace.id) !== replace.revision) {
        return fail(
          'NOT_ALLOWED',
          'This set was changed by someone else since you opened it, so your changes were not ' +
            'saved. Copy what you need, then close and open it again.',
        );
      }
      // In memory first, before awaiting the write, so a save arriving meanwhile sees the new
      // revision (AD-26). The file write failing puts the old set back.
      this.entries.set(set.id, { set, builtIn: false });
      try {
        await this.write(set);
      } catch (err) {
        this.entries.set(set.id, target);
        throw err;
      }
      return ok(set);
    }
    if (existing) return fail('NOT_ALLOWED', `A set with id "${set.id}" already exists.`);
    return this.store(set);
  }

  /** Schema check, with the first ten problems as `path: message` lines. */
  private check(data: unknown, heading: string): Result<QuestionSet> {
    const parsed = parseQuestionSet(data);
    if (parsed.ok) return ok(parsed.set);
    const shown = parsed.errors.slice(0, 10);
    const more = parsed.errors.length - shown.length;
    return fail(
      'BAD_REQUEST',
      [heading, ...shown, ...(more > 0 ? [`…and ${more} more`] : [])].join('\n'),
    );
  }

  /** Adds a new imported set, within the count limit. */
  private async store(set: QuestionSet): Promise<Result<QuestionSet>> {
    const imported = [...this.entries.values()].filter((e) => !e.builtIn).length;
    if (imported >= MAX_IMPORTED_SETS) {
      return fail('FULL', `This server already holds ${MAX_IMPORTED_SETS} imported sets.`);
    }
    await this.write(set);
    this.entries.set(set.id, { set, builtIn: false });
    return ok(set);
  }

  private async write(set: QuestionSet): Promise<void> {
    await mkdir(this.importDir!, { recursive: true });
    await writeFile(this.fileFor(set.id), `${JSON.stringify(set, null, 2)}\n`, 'utf8');
  }

  /** SPEC C-4: the set as a v2 JSON file. */
  exportSet(setId: string): Result<{ fileName: string; json: string }> {
    const set = this.get(setId);
    if (!set) return fail('NOT_FOUND', 'No such question set.');
    return ok({ fileName: `${set.id}.json`, json: `${JSON.stringify(set, null, 2)}\n` });
  }

  /** SPEC C-11: only imported sets can be deleted. */
  async deleteSet(setId: string): Promise<Result<null>> {
    const entry = this.entries.get(setId);
    if (!entry) return fail('NOT_FOUND', 'No such question set.');
    if (entry.builtIn || !this.importDir) {
      return fail('NOT_ALLOWED', 'Built-in sets cannot be deleted.');
    }
    await rm(this.fileFor(setId), { force: true });
    this.entries.delete(setId);
    return ok(null);
  }

  /** Every valid column key, for pruning setups after a delete. */
  allColumnKeys(): Set<string> {
    const keys = new Set<string>();
    for (const set of this.catalog()) {
      for (const c of set.categories) {
        keys.add(c.key);
        for (const s of c.subcategories) keys.add(s.key);
      }
    }
    return keys;
  }

  private fileFor(setId: string): string {
    // Set ids are limited to [A-Za-z0-9_-] by the schema, so this stays inside importDir.
    return path.join(this.importDir!, `${setId}.json`);
  }
}

async function jsonFiles(dir: string): Promise<string[]> {
  try {
    const names = await readdir(dir);
    return names
      .filter((n) => n.toLowerCase().endsWith('.json'))
      .sort()
      .map((n) => path.join(dir, n));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

async function readSetFile(file: string): Promise<QuestionSet> {
  const raw = await readFile(file, 'utf8');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`${path.basename(file)} is not valid JSON: ${(err as Error).message}`, {
      cause: err,
    });
  }
  const parsed = parseQuestionSet(data);
  if (!parsed.ok) {
    throw new Error(
      `${path.basename(file)} is not a valid question set:\n  ${parsed.errors.join('\n  ')}`,
    );
  }
  return parsed.set;
}
