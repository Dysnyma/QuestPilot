import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getTodayReview } from '../../../api';
import { queryKeys } from '../../../api/queryKeys';
import type { TodayReviewItem } from '../../../api/types';
import { ActionButton, SurfaceCard } from '../../../components/ui';
import { readPracticeDraft } from '../../practice/practiceDraft';

const previewLimit = 3;
const reviewLimit = 100;

function ReviewQuestions({ rows }: { rows: TodayReviewItem[] }) {
  return (
    <ul className="dashboard-review-list">
      {rows.map((row) => (
        <li
          key={row.questionId}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"
        >
          <div className="min-w-0 flex-1 basis-56">
            <p className="line-clamp-2 break-words text-sm font-medium">
              {row.content.replace(/\s+/g, ' ').trim() || '题目 ' + row.questionId}
            </p>
            <p className="dashboard-muted mt-0.5 break-words text-[0.8125rem]">{row.bankName}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {row.wrongSinceCorrect >= 2 && (
              <span className="dashboard-review-reason" data-reason="wrong">
                反复答错 {row.wrongSinceCorrect} 次
              </span>
            )}
            {row.unanswered && (
              <span className="dashboard-review-reason" data-reason="unanswered">
                上次漏答
              </span>
            )}
            {row.flagged && (
              <span className="dashboard-review-reason" data-reason="flagged">
                待回看
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function TodayReview() {
  const review = useQuery({
    queryKey: queryKeys.dashboard.todayReview(),
    queryFn: getTodayReview,
    staleTime: 0,
  });
  const rows = review.data ?? [];
  const groups = new Map<string, TodayReviewItem[]>();
  for (const row of rows) {
    const subject = row.subject?.trim() || '未分类';
    const group = groups.get(subject);
    if (group) group.push(row);
    else groups.set(subject, [row]);
  }
  const subjects = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const activeDraft = readPracticeDraft();

  return (
    <SurfaceCard
      padding="p-4 sm:p-5"
      className="dashboard-review"
      aria-labelledby="today-review-heading"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck aria-hidden="true" size={18} className="dashboard-accent" />
          <h2 id="today-review-heading" className="text-base font-semibold">
            今日待复习
          </h2>
        </div>
        {!review.isFetching && !review.isError && rows.length > 0 && (
          <span className="dashboard-muted text-sm tabular-nums">共 {rows.length} 题</span>
        )}
      </header>

      {review.isFetching ? (
        <p role="status" className="dashboard-muted mt-3 text-sm">
          正在读取待复习题目…
        </p>
      ) : review.isError ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm">
            读取待复习题目失败。
          </p>
          <ActionButton variant="secondary" size="sm" onClick={() => void review.refetch()}>
            重试
          </ActionButton>
        </div>
      ) : subjects.length === 0 ? (
        <p className="dashboard-muted mt-3 text-sm" role="status">
          当前没有待复习题。提交练习后，首页会根据答题记录更新。
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {activeDraft && (
            <p className="dashboard-muted text-sm">
              {activeDraft.config
                ? '先交卷，再开始今日复习。'
                : '先暂存或结束当前练习，再开始今日复习。'}
            </p>
          )}
          {subjects.map((subject) => {
            const questions = groups.get(subject)!;
            const firstBatch = questions.slice(0, reviewLimit);
            return (
              <section
                key={subject}
                aria-label={subject}
                className="dashboard-review-group rounded-lg px-3 sm:px-4"
              >
                <header className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                    <h3 className="min-w-0 break-words text-sm font-semibold">{subject}</h3>
                    <span className="dashboard-muted text-[0.8125rem] tabular-nums">
                      {questions.length} 题
                    </span>
                  </div>
                  {!activeDraft && (
                    <Link
                      to="/practice"
                      state={{
                        reviewIds: firstBatch.map((row) => row.questionId),
                        fromTodayReview: true,
                      }}
                      aria-label={'开始复习 ' + subject + '（' + firstBatch.length + ' 题）'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
                    >
                      {questions.length > reviewLimit
                        ? '复习前 ' + reviewLimit + ' 题'
                        : '开始复习'}
                      <ArrowRight aria-hidden="true" size={15} />
                    </Link>
                  )}
                </header>
                <ReviewQuestions rows={questions.slice(0, previewLimit)} />
                {questions.length > previewLimit && (
                  <details className="dashboard-review-more pb-2">
                    <summary className="dashboard-accent cursor-pointer py-2 text-sm font-semibold">
                      其余 {questions.length - previewLimit} 题
                    </summary>
                    <ReviewQuestions rows={questions.slice(previewLimit)} />
                  </details>
                )}
              </section>
            );
          })}
        </div>
      )}
    </SurfaceCard>
  );
}
