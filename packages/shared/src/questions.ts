// Question-set format (SPEC C-1, C-2, C-8; ARCHITECTURE AD-9).
// v1: categories hold questions. v2 adds optional sub-categories. v1 files are migrated
// to v2 on load, and exports are always written as v2.
import { z } from 'zod';

export const QUESTION_SET_SCHEMA_VERSION = 2;

/** Ids become parts of column keys and file names, so keep them simple. */
const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'use only letters, digits, "-" and "_"');

export const questionSchema = z.object({
  id: idSchema,
  prompt: z.string().min(1),
  answer: z.string().min(1),
  value: z.number().int().positive(),
});

export const subcategorySchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  questions: z.array(questionSchema).min(1),
});

const categoryV1Schema = z.object({
  id: idSchema,
  name: z.string().min(1),
  questions: z.array(questionSchema).min(1),
});

export const categorySchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    questions: z.array(questionSchema).default([]),
    subcategories: z.array(subcategorySchema).default([]),
  })
  .refine((c) => c.questions.length > 0 || c.subcategories.length > 0, {
    message: 'a category needs questions or sub-categories',
  });

const setFields = {
  id: idSchema,
  name: z.string().min(1),
  description: z.string().optional(),
};

const questionSetV1Schema = z.object({
  schemaVersion: z.literal(1),
  ...setFields,
  categories: z.array(categoryV1Schema).min(1),
});

const questionSetV2Schema = z.object({
  schemaVersion: z.literal(2),
  ...setFields,
  categories: z.array(categorySchema).min(1),
});

export type Question = z.infer<typeof questionSchema>;
export type Subcategory = z.infer<typeof subcategorySchema>;
export type Category = z.infer<typeof categorySchema>;
export type QuestionSet = z.infer<typeof questionSetV2Schema>;

export type ParseResult = { ok: true; set: QuestionSet } | { ok: false; errors: string[] };

/**
 * Validates unknown data (e.g. parsed JSON) as a question set of any supported version and
 * returns it as the current version, with readable errors.
 */
export function parseQuestionSet(data: unknown): ParseResult {
  const version = (data as { schemaVersion?: unknown } | null)?.schemaVersion;
  let set: QuestionSet;
  if (version === 1) {
    const r = questionSetV1Schema.safeParse(data);
    if (!r.success) return { ok: false, errors: formatIssues(r.error.issues) };
    set = {
      ...r.data,
      schemaVersion: 2,
      categories: r.data.categories.map((c) => ({ ...c, subcategories: [] })),
    };
  } else if (version === 2) {
    const r = questionSetV2Schema.safeParse(data);
    if (!r.success) return { ok: false, errors: formatIssues(r.error.issues) };
    set = r.data;
  } else {
    return {
      ok: false,
      errors: [`schemaVersion: expected 1 or ${QUESTION_SET_SCHEMA_VERSION}`],
    };
  }
  const duplicates = findDuplicateIds(set);
  return duplicates.length > 0 ? { ok: false, errors: duplicates } : { ok: true, set };
}

function formatIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((issue) => {
    const where = issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)';
    return `${where}: ${issue.message}`;
  });
}

function findDuplicateIds(set: QuestionSet): string[] {
  const errors: string[] = [];
  const categoryIds = new Set<string>();
  const questionIds = new Set<string>();
  const checkQuestion = (q: Question, where: string) => {
    if (questionIds.has(q.id)) errors.push(`${where}: Duplicate question id "${q.id}"`);
    questionIds.add(q.id);
  };
  set.categories.forEach((c, ci) => {
    if (categoryIds.has(c.id)) errors.push(`categories.${ci}.id: Duplicate category id "${c.id}"`);
    categoryIds.add(c.id);
    c.questions.forEach((q, qi) => checkQuestion(q, `categories.${ci}.questions.${qi}.id`));
    const subIds = new Set<string>();
    c.subcategories.forEach((sub, si) => {
      if (subIds.has(sub.id)) {
        errors.push(
          `categories.${ci}.subcategories.${si}.id: Duplicate sub-category id "${sub.id}"`,
        );
      }
      subIds.add(sub.id);
      sub.questions.forEach((q, qi) =>
        checkQuestion(q, `categories.${ci}.subcategories.${si}.questions.${qi}.id`),
      );
    });
  });
  return errors;
}

/** Every question in a category, its sub-categories included (SPEC C-9). */
export function allCategoryQuestions(category: Category): Question[] {
  return [...category.questions, ...category.subcategories.flatMap((s) => s.questions)];
}

export function countQuestions(set: QuestionSet): number {
  return set.categories.reduce((sum, c) => sum + allCategoryQuestions(c).length, 0);
}

// ---- Column keys: what the host picks in setup (SPEC C-5, C-8, C-9) ----

/** `setId/categoryId` for a whole category, `setId/categoryId/subcategoryId` for one sub-category. */
export function columnKey(setId: string, categoryId: string, subcategoryId?: string): string {
  return subcategoryId ? `${setId}/${categoryId}/${subcategoryId}` : `${setId}/${categoryId}`;
}

export function parseColumnKey(
  key: string,
): { setId: string; categoryId: string; subcategoryId: string | null } | null {
  const parts = key.split('/');
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => p.length === 0)) return null;
  return { setId: parts[0]!, categoryId: parts[1]!, subcategoryId: parts[2] ?? null };
}

/** The whole-category key a sub-category key belongs to, or null for a whole category. */
export function parentColumnKey(key: string): string | null {
  const parsed = parseColumnKey(key);
  return parsed?.subcategoryId ? columnKey(parsed.setId, parsed.categoryId) : null;
}
