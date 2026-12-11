export const BLANK_PATTERN = /_{1,}|＿+|（\s*）|\(\s*\)/g;

export function countFillBlanks(
  content: unknown,
  metadata?: Record<string, unknown> | null,
): number {
  const importedCount = metadata?.blank_count;
  if (
    typeof importedCount === 'number' &&
    Number.isSafeInteger(importedCount) &&
    importedCount > 0
  ) {
    return importedCount;
  }
  return (String(content || '').match(BLANK_PATTERN) || []).length;
}

export function parseFillVariants(lines: string): string[] {
  return [
    ...new Set(
      lines
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
}

export function fillAnswerVariants(question: {
  content: string;
  answer: string;
  sourceMeta?: Record<string, unknown> | null;
}): string[][] {
  const count = countFillBlanks(question.content, question.sourceMeta);
  const stored = question.sourceMeta?.fill_answers;
  if (
    Array.isArray(stored) &&
    stored.length === count &&
    stored.every(
      (row) =>
        Array.isArray(row) &&
        row.length > 0 &&
        row.every((value) => typeof value === 'string' && value.trim()),
    )
  ) {
    return stored as string[][];
  }
  const legacy = question.answer.split('|');
  return Array.from({ length: count }, (_, i) => (legacy[i]?.trim() ? [legacy[i]] : []));
}
