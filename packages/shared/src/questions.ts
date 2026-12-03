// Question-set format (SPEC C-1, C-2; ARCHITECTURE AD-9).
// Sub-categories (C-8) arrive in Phase 2 as a schemaVersion bump.
import { z } from 'zod';

export const QUESTION_SET_SCHEMA_VERSION = 1;

export const questionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  answer: z.string().min(1),
  value: z.number().int().positive(),
});

export const categorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  questions: z.array(questionSchema).min(1),
});

export const questionSetSchema = z
  .object({
    schemaVersion: z.literal(QUESTION_SET_SCHEMA_VERSION),
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().optional(),
    categories: z.array(categorySchema).min(1),
  })
  .superRefine((set, ctx) => {
    const categoryIds = new Set<string>();
    const questionIds = new Set<string>();
    set.categories.forEach((category, ci) => {
      if (categoryIds.has(category.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate category id "${category.id}"`,
          path: ['categories', ci, 'id'],
        });
      }
      categoryIds.add(category.id);
      category.questions.forEach((question, qi) => {
        if (questionIds.has(question.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate question id "${question.id}"`,
            path: ['categories', ci, 'questions', qi, 'id'],
          });
        }
        questionIds.add(question.id);
      });
    });
  });

export type Question = z.infer<typeof questionSchema>;
export type Category = z.infer<typeof categorySchema>;
export type QuestionSet = z.infer<typeof questionSetSchema>;

export type ParseResult = { ok: true; set: QuestionSet } | { ok: false; errors: string[] };

/** Validates unknown data (e.g. parsed JSON) as a question set, with readable errors. */
export function parseQuestionSet(data: unknown): ParseResult {
  const result = questionSetSchema.safeParse(data);
  if (result.success) return { ok: true, set: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => {
      const where = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${where}: ${issue.message}`;
    }),
  };
}

/** Finds a question and its category by question id. */
export function findQuestion(
  set: QuestionSet,
  questionId: string,
): { category: Category; question: Question } | null {
  for (const category of set.categories) {
    const question = category.questions.find((q) => q.id === questionId);
    if (question) return { category, question };
  }
  return null;
}

export function countQuestions(set: QuestionSet): number {
  return set.categories.reduce((sum, c) => sum + c.questions.length, 0);
}
