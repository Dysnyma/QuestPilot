import { imageSummary } from '../../../lib/questionImages';
import { useLayoutEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import type { SelfAssessment } from '../../../api/types';
import { SurfaceCard } from '../../../components/ui';
import { hasExamAnswer, questionPoints } from '../../../lib/practiceHelpers';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { cn } from '../../../lib/utils';
import { needsExamReview, type PracticeState } from '../hooks/usePractice';

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'wrong', label: '错题' },
  { key: 'flagged', label: '待回看' },
  { key: 'pending', label: '待自评' },
  { key: 'unanswered', label: '漏答' },
] as const;

export type ReviewFilter = (typeof FILTERS)[number]['key'];

export default function PracticeReviewList({
  state,
  assessments,
  filter,
  onFilter,
  lastQuestionId,
  onJump,
}: {
  state: Pick<
    PracticeState,
    'questions' | 'userAnswers' | 'flagged' | 'isCorrect' | 'banks' | 'practiceScope'
  >;
  assessments: SelfAssessment[] | undefined;
  filter: ReviewFilter;
  onFilter: (filter: ReviewFilter) => void;
  lastQuestionId?: number;
  onJump: (questionId: number) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const activeFilter = useRef<HTMLButtonElement>(null);
  const returnTo = useRef(lastQuestionId);
  useLayoutEffect(() => {
    if (returnTo.current === undefined) return;
    const row = list.current?.querySelector<HTMLButtonElement>(
      '[data-review-question="' + returnTo.current + '"]',
    );
    (row ?? activeFilter.current)?.focus();
  }, []);

  const marked = new Set(state.flagged);
  const bankNames = new Map(state.banks.map(({ id, name }) => [id, name]));
  const scores = new Map(assessments?.map((row) => [row.questionId, row.score]));
  const rows = state.questions.map((question, index) => {
    const answered = hasExamAnswer(state.userAnswers[question.id]);
    const score = scores.get(question.id);
    const manual = question.type === 'short' || question.type === 'coding';
    const flags = {
      all: true,
      wrong:
        answered &&
        (score != null
          ? score < questionPoints(question.points)
          : !needsExamReview(question) && !state.isCorrect(question)),
      flagged: marked.has(question.id),
      pending: answered && manual && score == null && !scores.has(question.id),
      unanswered: !answered,
    };
    return { question, number: index + 1, flags, manual };
  });
  const filtered = rows.filter((row) => row.flags[filter]);

  return (
    <SurfaceCard className="space-y-4" padding="p-4 sm:p-5">
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">逐题复盘</h2>
      <div role="group" aria-label="筛选复盘题目" className="flex flex-wrap gap-2">
        {FILTERS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            ref={key === filter ? activeFilter : undefined}
            id={key === filter ? 'practice-review-active-filter' : undefined}
            aria-pressed={key === filter}
            onClick={() => onFilter(key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
              key === filter
                ? 'border-blue-200 bg-primary-soft text-primary dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            {label}
            <span className="text-xs tabular-nums">
              {rows.filter((row) => row.flags[key]).length}
            </span>
          </button>
        ))}
      </div>
      {filtered.length ? (
        <ul
          ref={list}
          aria-label="复盘题目"
          className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700"
        >
          {filtered.map(({ question, number, flags, manual }) => (
            <li key={question.id}>
              <button
                type="button"
                data-review-question={question.id}
                aria-label={'查看第 ' + number + ' 题'}
                onClick={() => onJump(question.id)}
                className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary dark:hover:bg-slate-800"
              >
                <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500">
                  第 {number} 题
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {imageSummary(question.content)}
                  </span>
                  <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500 dark:text-slate-300">
                    <span>{TYPE_LABELS[question.type]}</span>
                    {state.practiceScope?.merge && (
                      <span className="break-words">
                        来源题库 · {bankNames.get(question.bankId) ?? '题库 #' + question.bankId}
                      </span>
                    )}
                    {flags.wrong && <span className="text-red-700 dark:text-red-300">错题</span>}
                    {flags.flagged && (
                      <span className="text-amber-700 dark:text-amber-300">待回看</span>
                    )}
                    {flags.pending && <span>待自评</span>}
                    {flags.unanswered && <span>漏答</span>}
                    {!manual && !flags.unanswered && !question.answer.trim() && (
                      <span>待补答案</span>
                    )}
                    {scores.has(question.id) && <span>已自评</span>}
                  </span>
                </span>
                <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p
          role="status"
          className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          当前没有符合这个筛选条件的题目。
        </p>
      )}
    </SurfaceCard>
  );
}
