import { imageSummary } from '../../../lib/questionImages';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getSelfAssessments } from '../../../api';
import type { PracticeAttemptQuestion, PracticeAttemptReview } from '../../../api/types';
import CodeAwareText from '../../../components/CodeAwareText';
import { AlertBanner, SelectInput, SurfaceCard } from '../../../components/ui';
import { formatPoints, questionPoints } from '../../../lib/practiceHelpers';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { cn } from '../../../lib/utils';
import { formatAttemptTime as formatDate } from '../analytics';
import SelfAssessmentForm from './SelfAssessmentForm';

const OUTCOMES = { correct: '正确', incorrect: '错误', unanswered: '未答', review: '待自评' };

function answerText(question: PracticeAttemptQuestion, correct: boolean) {
  const answer = correct ? question.snapshot.answer : question.answer;
  if (answer === null || answer === '') return '—';
  const choices = question.snapshot.options;
  if ((question.snapshot.type === 'single' || question.snapshot.type === 'multiple') && choices) {
    const values = Array.isArray(answer) ? answer : answer.split('|');
    return values
      .map((value) => {
        const option = choices.find((item) => item.id === value);
        return option ? option.id + ' · ' + option.text : value;
      })
      .join('\n');
  }
  if (question.snapshot.type === 'fill') {
    const values =
      correct && question.snapshot.fillAnswers
        ? question.snapshot.fillAnswers.map((variants) => variants.join(' 或 '))
        : Array.isArray(answer)
          ? answer
          : answer.split('|');
    return values.map((value, index) => '第 ' + (index + 1) + ' 空 ' + value).join('\n');
  }
  return Array.isArray(answer) ? answer.join('\n') : answer;
}

type AttemptDetailsProps = {
  session: Pick<PracticeAttemptReview, 'attemptKey' | 'mode' | 'status' | 'finishedAt'>;
  questions: PracticeAttemptQuestion[];
  loading?: boolean;
  failed?: boolean;
  bankNames?: Map<number, string>;
};

export default function AttemptDetails({
  session,
  questions,
  loading,
  failed,
  bankNames,
}: AttemptDetailsProps) {
  const [filter, setFilter] = useState('all');
  const visible = questions.filter((row) => {
    if (filter === 'flagged') return row.snapshot.flagged;
    return filter === 'all' || row.outcome === filter;
  });
  const selfQuery = useQuery({
    queryKey: ['self-assessments', session.attemptKey],
    queryFn: () => getSelfAssessments(session.attemptKey),
    enabled: !!session.attemptKey,
  });
  const assessments = selfQuery.data ?? [];
  const byQuestion = new Map(assessments.map((row) => [row.questionId, row]));
  const reviewIds = questions
    .filter(
      (row) =>
        row.snapshot.flagged ||
        (byQuestion.get(row.questionId)?.score != null &&
          byQuestion.get(row.questionId)!.score! < questionPoints(row.snapshot.points)) ||
        row.outcome === 'incorrect' ||
        (row.outcome === 'unanswered' && row.isCorrect === false),
    )
    .map((row) => row.questionId);
  const points = questions.reduce(
    (total, row) => {
      const maximum = questionPoints(row.snapshot.points);
      const self = byQuestion.get(row.questionId);
      total.available += maximum;
      total.earned += self?.score ?? (row.isCorrect ? maximum : 0);
      if (row.outcome === 'review' && self?.score == null) total.pending++;
      return total;
    },
    { available: 0, earned: 0, pending: 0 },
  );
  return (
    <SurfaceCard padding="p-5" className="space-y-4">
      <h2 className="font-semibold">
        逐题明细{' '}
        <span className="ml-2 text-sm font-normal text-slate-500">
          {formatDate(session.finishedAt)}
        </span>
      </h2>
      {session.mode === 'exam' &&
        session.status !== 'abandoned' &&
        selfQuery.isSuccess &&
        questions.some((row) => row.snapshot.points !== undefined) && (
          <p className="text-sm">
            {bankNames ? '整场' : '本题库'}
            {points.pending ? '目前得分' : '得分'} {formatPoints(points.earned)} /{' '}
            {formatPoints(points.available)}
            {points.pending > 0 && ' · 待评 ' + points.pending + ' 题'}
          </p>
        )}
      {session.status !== 'abandoned' && reviewIds.length > 0 && (
        <Link
          className="inline-flex text-sm font-semibold text-primary"
          to="/practice"
          state={{ reviewIds }}
        >
          生成复习卷（{reviewIds.length} 题）
        </Link>
      )}
      {loading && (
        <p role="status" className="text-sm text-slate-500">
          正在读取记录…
        </p>
      )}
      {selfQuery.isError && <AlertBanner type="danger">读取自评失败。</AlertBanner>}
      {failed && <AlertBanner type="danger">读取作答明细失败。</AlertBanner>}
      {bankNames && questions.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="attempt-outcome" className="text-sm font-semibold">
            答题结果
          </label>
          <SelectInput
            id="attempt-outcome"
            className="w-auto min-w-36"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="all">全部题目</option>
            <option value="incorrect">答错</option>
            <option value="unanswered">未答</option>
            <option value="flagged">待回看</option>
          </SelectInput>
          <p role="status" className="text-sm tabular-nums text-slate-500 dark:text-slate-400">
            显示 {visible.length} / {questions.length} 题
          </p>
        </div>
      )}
      {!loading && !failed && !visible.length && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {questions.length ? '没有符合筛选条件的题目。' : '这场练习没有逐题明细。'}
        </p>
      )}
      {visible.map((row) => (
        <details
          key={row.position}
          className="group rounded-xl border border-slate-200 dark:border-slate-700"
        >
          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
            <ChevronDown size={15} className="shrink-0 text-slate-400 group-open:rotate-180" />
            <span className="shrink-0 font-semibold">第 {row.position} 题</span>
            <span className="shrink-0 text-slate-500">{TYPE_LABELS[row.snapshot.type]}</span>
            <span className="min-w-0 flex-1 space-y-0.5">
              {bankNames && (
                <span className="block truncate text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {bankNames.get(row.bankId) ?? '题库 #' + row.bankId}
                </span>
              )}
              <span className="block truncate text-slate-500 dark:text-slate-400">
                {imageSummary(row.snapshot.content)}
              </span>
            </span>
            <span
              className={cn(
                'shrink-0 rounded-md bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800',
                row.outcome === 'correct' && 'text-emerald-700 dark:text-emerald-300',
                row.outcome === 'incorrect' && 'text-red-700 dark:text-red-300',
              )}
            >
              {row.snapshot.flagged && '待回看 · '}
              {byQuestion.has(row.questionId)
                ? byQuestion.get(row.questionId)?.score == null
                  ? '已记录自评'
                  : '自评 ' + formatPoints(byQuestion.get(row.questionId)!.score!) + ' 分'
                : OUTCOMES[row.outcome]}
            </span>
          </summary>
          <div className="space-y-3 border-t border-slate-100 p-4 dark:border-slate-800">
            <CodeAwareText text={row.snapshot.content} />
            {row.snapshot.code && (
              <pre className="overflow-auto whitespace-pre rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
                <code>{row.snapshot.code}</code>
              </pre>
            )}
            {bankNames && row.snapshot.options?.length ? (
              <ul aria-label="原题选项" className="space-y-1.5 text-sm">
                {row.snapshot.options.map((option) => (
                  <li key={option.id} className="flex gap-2">
                    <span className="font-semibold">{option.id}</span>
                    <CodeAwareText text={option.text} />
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="grid gap-2 text-xs text-slate-500 sm:grid-cols-2">
              <span>首次作答 {formatDate(row.firstAnswerAt)}</span>
              <span>最后修改 {formatDate(row.lastAnswerAt)}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <h3 className="mb-1 text-xs font-semibold text-slate-500">当时的作答</h3>
                <pre className="whitespace-pre-wrap break-words font-mono text-sm">
                  {answerText(row, false)}
                </pre>
              </div>
              <div className="min-w-0 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <h3 className="mb-1 text-xs font-semibold text-slate-500">当时的参考答案</h3>
                {row.snapshot.type === 'coding' || row.snapshot.type === 'short' ? (
                  <CodeAwareText text={answerText(row, true)} />
                ) : (
                  <p className="whitespace-pre-wrap break-words text-sm">{answerText(row, true)}</p>
                )}
              </div>
            </div>
            {row.snapshot.analysis && <CodeAwareText text={row.snapshot.analysis} />}
            {selfQuery.isSuccess &&
              row.outcome === 'review' &&
              (session.status !== 'abandoned' || byQuestion.has(row.questionId)) &&
              (row.snapshot.type === 'short' || row.snapshot.type === 'coding') && (
                <SelfAssessmentForm
                  key={session.attemptKey + ':' + row.questionId}
                  attemptKey={session.attemptKey}
                  questionId={row.questionId}
                  points={questionPoints(row.snapshot.points)}
                  type={row.snapshot.type}
                  readOnly={session.status === 'abandoned'}
                  rubric={row.snapshot.rubric}
                  saved={byQuestion.get(row.questionId)}
                />
              )}
          </div>
        </details>
      ))}
    </SurfaceCard>
  );
}
