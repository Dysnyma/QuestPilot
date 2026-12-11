import { TextInput, TextareaInput } from '../../../components/ui';
import type { QuestionType } from '../../../api/types';
import { cn } from '../../../lib/utils';
import {
  assessmentChecklist,
  validAssessmentScore,
  type SelfAssessmentDraft,
} from '../selfAssessment';

export default function SelfAssessmentFields({
  type,
  points,
  rubric,
  value,
  onChange,
  draft = false,
}: {
  type: QuestionType;
  points: number;
  rubric?: string | null;
  value: SelfAssessmentDraft;
  onChange?: (value: SelfAssessmentDraft) => void;
  draft?: boolean;
}) {
  const checklist = assessmentChecklist(type, rubric);
  const valid = validAssessmentScore(value.score, points);
  return (
    <fieldset className="min-w-0 space-y-3" disabled={!onChange}>
      <legend className="mb-2 px-0.5 text-base font-semibold">离线自评</legend>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{rubric?.trim() ? '得分点' : '参考对照项'}</span>
          <span className="practice-meta text-xs tabular-nums">
            已勾选 {checklist.filter((point) => value.checkedPoints.includes(point)).length} /{' '}
            {checklist.length}
          </span>
        </div>
        {checklist.map((point) => {
          const checked = value.checkedPoints.includes(point);
          return (
            <label
              key={point}
              className={cn(
                'flex min-w-0 items-start gap-2.5 rounded-lg border px-3 py-2.5',
                checked
                  ? 'border-blue-300 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-700',
                onChange && 'cursor-pointer',
              )}
            >
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-blue-600"
                checked={checked}
                onChange={(event) =>
                  onChange?.({
                    ...value,
                    checkedPoints: event.target.checked
                      ? [...value.checkedPoints, point]
                      : value.checkedPoints.filter((item) => item !== point),
                  })
                }
              />
              <span className="min-w-0 whitespace-pre-wrap break-words">{point}</span>
            </label>
          );
        })}
      </div>
      <div className="grid min-w-0 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <label className="grid gap-1.5 font-medium">
          <span>自评得分（满分 {points}）</span>
          <TextInput
            type="number"
            min={0}
            max={points}
            step="any"
            placeholder="选填"
            value={value.score}
            aria-invalid={!valid || undefined}
            onChange={(event) => onChange?.({ ...value, score: event.target.value })}
          />
          {!valid && (
            <span className="text-xs text-red-700 dark:text-red-300">请填 0 到 {points} 分。</span>
          )}
        </label>
        <label className="grid gap-1.5 font-medium">
          <span>失分点</span>
          <TextareaInput
            placeholder="记下漏掉的步骤、理由或输出"
            rows={2}
            maxLength={4000}
            value={value.note}
            onChange={(event) => onChange?.({ ...value, note: event.target.value })}
          />
        </label>
      </div>
      {draft && <p className="practice-meta text-xs">勾选和笔记随本次练习保存。分数可单独填写。</p>}
    </fieldset>
  );
}
