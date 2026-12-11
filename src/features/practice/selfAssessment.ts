import type { QuestionType, SelfAssessment } from '../../api/types';

export type SelfAssessmentDraft = {
  score: string;
  note: string;
  checkedPoints: string[];
};

export const emptySelfAssessment: SelfAssessmentDraft = { score: '', note: '', checkedPoints: [] };

export function assessmentDraft(saved?: SelfAssessment): SelfAssessmentDraft {
  return saved
    ? {
        score: saved.score == null ? '' : String(saved.score),
        note: saved.note,
        checkedPoints: saved.checkedPoints ?? [],
      }
    : emptySelfAssessment;
}

export function validAssessmentScore(value: string, maximum: number) {
  return (
    !value.trim() ||
    (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= maximum)
  );
}

export function assessmentRecord(
  questionId: number,
  draft: SelfAssessmentDraft,
  maximum: number,
): SelfAssessment {
  return {
    questionId,
    score:
      draft.score.trim() && validAssessmentScore(draft.score, maximum) ? Number(draft.score) : null,
    note: draft.note.trim(),
    checkedPoints: draft.checkedPoints,
  };
}

export function assessmentChecklist(type: QuestionType, rubric?: string | null) {
  const fromRubric = [
    ...new Set(
      (rubric ?? '')
        .split(/\r?\n/)
        .map((line) =>
          line
            .trim()
            .replace(/^(?:[-*•]\s+|\d+[.、)）]\s*)/, '')
            .trim()
            .slice(0, 1000),
        )
        .filter(Boolean),
    ),
  ].slice(0, 24);
  return fromRubric.length
    ? fromRubric
    : type === 'coding'
      ? ['代码逻辑符合题目要求', '写全关键步骤和需要处理的情况', '手推输出与参考结果一致']
      : ['关键结论与参考答案一致', '写全必要的步骤或理由'];
}
