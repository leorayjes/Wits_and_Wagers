// Loads question sets from the content/ folder (SPEC C-3; ARCHITECTURE AD-9).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { type QuestionSet, parseQuestionSet } from '@wits/shared';

export async function loadQuestionSet(file: string): Promise<QuestionSet> {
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
