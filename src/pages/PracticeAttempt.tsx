import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getPracticeAttemptReview } from '../api';
import { AlertBanner, PageHeader, SurfaceCard } from '../components/ui';
import { useQuestionBanks } from '../contexts/QuestionBankContext';
import {
  duration,
  formatAttemptTime,
  MODE_LABELS,
  rate,
  STATUS_LABELS,
} from '../features/practice/analytics';
import AttemptDetails from '../features/practice/components/AttemptDetails';

export default function PracticeAttempt() {
  const sessionId = Number(useParams().sessionId);
  const { search } = useLocation();
  const { banks } = useQuestionBanks();
  const valid = Number.isSafeInteger(sessionId) && sessionId > 0;
  const query = useQuery({
    queryKey: ['practice-history', 'whole-attempt', sessionId],
    queryFn: () => getPracticeAttemptReview(sessionId),
    enabled: valid,
  });
  const attempt = query.data;
  const bankNames = new Map(banks.map((bank) => [bank.id, bank.name]));
  const total = attempt?.questions.length ?? 0;
  const answered = attempt?.questions.filter((question) => question.answer !== null).length ?? 0;
  const graded = attempt?.questions.filter((question) => question.isCorrect !== null).length ?? 0;
  const correct = attempt?.questions.filter((question) => question.isCorrect === true).length ?? 0;
  const bankCount = new Set(attempt?.questions.map((question) => question.bankId)).size;

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="整场回看"
        subtitle={
          attempt ? MODE_LABELS[attempt.mode] + ' · ' + STATUS_LABELS[attempt.status] : undefined
        }
        actions={
          <Link
            to={{ pathname: '/practice-stats', search }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
          >
            <ArrowLeft size={16} />
            返回学习统计
          </Link>
        }
      />
      {valid && query.isPending && <p role="status">正在读取整场记录…</p>}
      {query.isError && <AlertBanner type="danger">读取整场记录失败。</AlertBanner>}
      {(!valid || attempt === null) && (
        <AlertBanner type="warning">这场练习已删除或没有可回看的记录。</AlertBanner>
      )}
      {attempt && (
        <>
          <SurfaceCard padding="p-4">
            <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
              {[
                ['开始时间', formatAttemptTime(attempt.startedAt)],
                ['结束时间', formatAttemptTime(attempt.finishedAt)],
                ['整场用时', duration(attempt.durationMs)],
                ['已答题数', answered + ' / ' + total + ' 题 · ' + bankCount + ' 个题库'],
                ['客观正确率', attempt.status === 'abandoned' ? '—' : rate(correct, graded)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </SurfaceCard>
          <AttemptDetails
            key={sessionId}
            session={attempt}
            questions={attempt.questions}
            bankNames={bankNames}
          />
        </>
      )}
    </section>
  );
}
