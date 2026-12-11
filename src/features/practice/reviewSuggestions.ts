import { z } from 'zod';

const maxSuggestions = 100;
const suggestionIds = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number),
  ])
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

const draftKey = 'questpilot.ai-review-suggestions';
const draftSchema = z.object({
  input: z.string(),
  selected: z.array(suggestionIds).max(maxSuggestions).nullable(),
  showPreview: z.boolean(),
});

export type ReviewSuggestionsDraft = z.infer<typeof draftSchema>;

export function readReviewSuggestionsDraft(): ReviewSuggestionsDraft {
  try {
    const result = draftSchema.safeParse(JSON.parse(localStorage.getItem(draftKey) ?? 'null'));
    if (result.success) return result.data;
  } catch {
    // A missing or damaged draft starts with an empty editor.
  }
  return { input: '', selected: null, showPreview: false };
}

export function writeReviewSuggestionsDraft(draft: ReviewSuggestionsDraft) {
  try {
    if (draft.input.trim()) localStorage.setItem(draftKey, JSON.stringify(draft));
    else localStorage.removeItem(draftKey);
    return true;
  } catch {
    return false;
  }
}

const suggestionList = z.object({
  subject: z.string().trim().min(1),
  questions: z
    .array(
      z.object({
        questionId: suggestionIds,
        reason: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(maxSuggestions),
});

export function parseReviewSuggestions(text: string) {
  const input = text.trim();
  if (!input) throw new Error('请粘贴 AI 返回的复习建议。');
  if (input.length > 100_000) throw new Error('内容过长，请只粘贴复习建议的 JSON 区块。');
  const blocks = Array.from(
    input.matchAll(/^[ \t]*(\x60{3,}|~{3,})(?:json)?[ \t]*\r?\n([\s\S]*?)^[ \t]*\1[ \t]*\r?$/gim),
  );
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    if (blocks.length !== 1) throw new Error('请粘贴一份 JSON 或一个 JSON 代码块。');
    try {
      value = JSON.parse(blocks[0][2]);
    } catch {
      throw new Error('JSON 格式有误，请重新复制 AI 返回的完整代码块。');
    }
  }
  const result = suggestionList.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const index = issue.path[1];
    if (typeof index === 'number') {
      throw new Error(`第 ${index + 1} 条建议需要有效的题目 ID 和 1 到 500 字的理由。`);
    }
    throw new Error(`请提供科目（subject）和 1 到 ${maxSuggestions} 条建议（questions）。`);
  }

  const { subject, questions } = result.data;
  const seen = new Set<number>();
  const suggestions = questions.filter(({ questionId }) => {
    if (seen.has(questionId)) return false;
    seen.add(questionId);
    return true;
  });
  return { subject, suggestions, duplicates: questions.length - suggestions.length };
}
