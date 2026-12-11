import { ArrowRight, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { QuestionBank } from '../../../api';
import { SurfaceCard } from '../../../components/ui';
import { hasExamAnswer } from '../../../lib/practiceHelpers';
import {
  describePracticeTypes,
  getResumeQuestion,
  PRACTICE_MODE_LABELS,
  readPracticeDrafts,
} from '../../practice/practiceDraft';

export default function ContinuePractice({ banks }: { banks: QuestionBank[] }) {
  const { active, parked } = readPracticeDrafts();
  const draft = active ?? parked[0];
  if (!draft) return null;

  const position =
    draft.questions.findIndex((question) => question.id === getResumeQuestion(draft)) + 1;
  const answered = draft.questions.filter((question) =>
    hasExamAnswer(draft.userAnswers[question.id]),
  ).length;
  const bank = draft.scope?.merge
    ? draft.scope.merge.subject + '合练'
    : banks.find((entry) => entry.id === draft.bankId)?.name;
  const types = describePracticeTypes(draft.scope?.questionTypes);
  const mode = draft.config ? '模拟机考' : PRACTICE_MODE_LABELS[draft.mode];
  const expired = draft.deadline !== null && Date.now() >= draft.deadline;
  return (
    <SurfaceCard
      className="flex flex-wrap items-center justify-between gap-x-5 gap-y-4 border-blue-200 bg-primary-soft/45 dark:border-blue-900 dark:bg-blue-950/40"
      padding="p-4 sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-primary dark:bg-blue-900 dark:text-blue-200">
          <Play size={19} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="break-words text-sm font-bold text-slate-900 dark:text-slate-100">
            {bank ? bank + ' · ' + mode : mode}
          </h2>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-slate-600 dark:text-slate-300">
            <span>
              已答 {answered} / {draft.questions.length} 题
            </span>
            <span>{expired ? '考试时间已到' : '上次停在第 ' + position + ' 题'}</span>
            {types && <span>{types}</span>}
          </p>
        </div>
      </div>
      <Link
        to="/practice"
        state={active ? undefined : { resumeAttemptKey: draft.clock.attemptKey }}
        className="inline-flex items-center gap-2 rounded-control bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {expired ? '查看到时交卷' : '继续上次练习'}
        <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </SurfaceCard>
  );
}
