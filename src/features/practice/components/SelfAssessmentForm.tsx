import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { saveSelfAssessment } from '../../../api';
import type { QuestionType, SelfAssessment } from '../../../api/types';
import { ActionButton, AlertBanner } from '../../../components/ui';
import { assessmentDraft, assessmentRecord, validAssessmentScore } from '../selfAssessment';
import SelfAssessmentFields from './SelfAssessmentFields';

export default function SelfAssessmentForm({
  attemptKey,
  questionId,
  points,
  type,
  rubric,
  saved,
  readOnly = false,
}: {
  attemptKey: string;
  questionId: number;
  points: number;
  type: QuestionType;
  readOnly?: boolean;
  rubric?: string | null;
  saved?: SelfAssessment;
}) {
  const [draft, setDraft] = useState(() => assessmentDraft(saved));
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: SelfAssessment) => saveSelfAssessment(attemptKey, input),
    onSuccess: (_, value) => {
      void client.invalidateQueries({ queryKey: ['practice-analytics'] });
      client.setQueryData<SelfAssessment[]>(['self-assessments', attemptKey], (rows) => [
        ...(rows ?? []).filter((row) => row.questionId !== questionId),
        ...(value.score != null || value.note || value.checkedPoints?.length ? [value] : []),
      ]);
    },
  });
  const value = assessmentRecord(questionId, draft, points);
  const valid =
    validAssessmentScore(draft.score, points) &&
    (saved || value.score != null || value.note || value.checkedPoints?.length);
  return (
    <form
      className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !readOnly) mutation.mutate(value);
      }}
    >
      <SelfAssessmentFields
        type={type}
        rubric={rubric}
        points={points}
        value={draft}
        onChange={
          readOnly || mutation.isPending
            ? undefined
            : (next) => {
                setDraft(next);
                mutation.reset();
              }
        }
      />
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton type="submit" size="sm" disabled={!valid || mutation.isPending}>
            保存自评
          </ActionButton>
          {mutation.isSuccess && <span role="status">已保存</span>}
        </div>
      )}
      {mutation.isError && (
        <AlertBanner type="danger">
          {mutation.error instanceof Error ? mutation.error.message : String(mutation.error)}
        </AlertBanner>
      )}
    </form>
  );
}
