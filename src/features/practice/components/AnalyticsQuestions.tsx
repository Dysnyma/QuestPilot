import { imageSummary } from '../../../lib/questionImages';
import { Fragment, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AnalyticsQuestion } from '../../../api/types';
import CodeAwareText from '../../../components/CodeAwareText';
import { Pagination, SurfaceCard } from '../../../components/ui';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { cn } from '../../../lib/utils';
import { accuracy, localTime } from '../analytics';
import { readPracticeDraft } from '../practiceDraft';

const filters = [
  {
    key: 'weak',
    label: '答错／失分',
    count: (q: AnalyticsQuestion) => q.answers.incorrect + q.answers.partialSelf,
  },
  {
    key: 'repeat',
    label: '反复答错',
    count: (q: AnalyticsQuestion) => (q.answers.incorrect >= 2 ? q.answers.incorrect : 0),
  },
  { key: 'unanswered', label: '漏答', count: (q: AnalyticsQuestion) => q.answers.unanswered },
  { key: 'flagged', label: '待回看', count: (q: AnalyticsQuestion) => q.answers.flagged },
  { key: 'pending_self', label: '待自评', count: (q: AnalyticsQuestion) => q.answers.pendingSelf },
  { key: 'recovered', label: '隔日答对', count: (q: AnalyticsQuestion) => q.recovered },
] as const;

const results: Record<AnalyticsQuestion['lastResult'], string> = {
  correct: '答对',
  incorrect: '答错',
  unanswered: '漏答',
  pending_self: '待自评',
  missing_reference: '缺参考答案',
  self_graded: '自评满分',
  partial: '自评失分',
};

const resultTones: Record<AnalyticsQuestion['lastResult'], string> = {
  correct: 'positive',
  incorrect: 'negative',
  unanswered: 'neutral',
  pending_self: 'pending',
  missing_reference: 'pending',
  self_graded: 'positive',
  partial: 'negative',
};

const pageSize = 10;

export default function AnalyticsQuestions({
  questions,
  bankNames,
}: {
  questions: AnalyticsQuestion[];
  bankNames: Map<number, string>;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]['key']>('weak');
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<number[]>([]);
  const draft = readPracticeDraft();
  const active = filters.find((item) => item.key === filter) ?? filters[0];
  const eligible = questions
    .filter((question) => active.count(question) > 0)
    .sort(
      (a, b) =>
        active.count(b) - active.count(a) ||
        b.lastAt.localeCompare(a.lastAt) ||
        a.questionId - b.questionId,
    );
  const practiceIds = eligible
    .filter((question) => question.available)
    .map((question) => question.questionId);
  const totalPages = Math.ceil(eligible.length / pageSize);
  const currentPage = Math.min(page, Math.max(1, totalPages));

  return (
    <SurfaceCard padding="p-4 sm:p-5" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="analytics-section-title">逐题表现</h2>
        {draft && practiceIds.length > 0 ? (
          <Link to="/practice" className="text-sm font-semibold text-primary hover:underline">
            继续未交卷练习
          </Link>
        ) : (
          practiceIds.length > 0 && (
            <Link
              to="/practice"
              state={{ reviewIds: practiceIds.slice(0, 100) }}
              className="inline-flex items-center rounded-control bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              专项练习（{Math.min(practiceIds.length, 100)} 题）
            </Link>
          )
        )}
      </header>
      <div role="group" aria-label="逐题统计筛选" className="flex flex-wrap gap-2">
        {filters.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.key === filter}
            onClick={() => {
              setFilter(item.key);
              setPage(1);
              setExpandedIds([]);
            }}
            className="analytics-filter rounded-lg px-3 py-2 text-sm font-medium"
          >
            {item.label}{' '}
            <span className="tabular-nums">
              {questions.filter((row) => item.count(row) > 0).length}
            </span>
          </button>
        ))}
      </div>
      {filter === 'pending_self' && (
        <p className="text-sm text-slate-500 dark:text-slate-300">
          通过对应题库的答题日志可以给历史作答补录自评。
        </p>
      )}
      {filter === 'recovered' && (
        <p className="text-sm text-slate-500 dark:text-slate-300">
          统计同一道客观题答错后，在之后的日期重新答对的次数。
        </p>
      )}
      {eligible.length === 0 ? (
        <p className="analytics-muted rounded-lg p-4 text-sm">所选范围内没有符合条件的题目。</p>
      ) : (
        <div className="space-y-3">
          <div
            className="analytics-table-viewport max-h-[36rem]"
            tabIndex={0}
            aria-label="逐题统计滚动区"
            role="region"
          >
            <table className="analytics-table analytics-question-table text-left tabular-nums">
              <caption className="sr-only">逐题统计</caption>
              <colgroup>
                <col className="w-[40%]" />
                <col className="w-[13%]" />
                <col className="w-[18%]" />
                <col className="w-[14%]" />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">题目</th>
                  <th scope="col" className="text-right">
                    出现题次
                  </th>
                  <th scope="col" className="text-right">
                    客观正确率
                  </th>
                  <th scope="col" className="text-right">
                    {active.label}
                  </th>
                  <th scope="col">最近结果</th>
                </tr>
              </thead>
              <tbody>
                {eligible
                  .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                  .map((question) => {
                    const id = question.questionId;
                    const expanded = expandedIds.includes(id);
                    const detailId = 'analytics-question-' + id;
                    return (
                      <Fragment key={id}>
                        <tr className="analytics-question-row">
                          <th scope="row" className="text-left font-normal">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              aria-controls={expanded ? detailId : undefined}
                              onClick={() =>
                                setExpandedIds((previous) =>
                                  expanded
                                    ? previous.filter((value) => value !== id)
                                    : [...previous, id],
                                )
                              }
                              className="analytics-question-toggle flex w-full min-w-0 items-start gap-2 rounded-md text-left"
                            >
                              <ChevronDown
                                size={16}
                                aria-hidden="true"
                                className={cn(
                                  'analytics-muted mt-0.5 shrink-0',
                                  expanded && 'rotate-180',
                                )}
                              />
                              <span className="min-w-0">
                                <span className="line-clamp-2 break-words font-semibold">
                                  {imageSummary(question.content)
                                    .replace(/\s+/g, ' ')
                                    .slice(0, 120) || '题目快照'}
                                </span>
                                <span className="analytics-muted mt-0.5 block break-words text-[0.8125rem]">
                                  {bankNames.get(question.bankId) ?? '题库 ' + question.bankId} ·{' '}
                                  {TYPE_LABELS[question.questionType] ?? question.questionType}
                                </span>
                              </span>
                            </button>
                          </th>
                          <td className="text-right">{question.answers.seen}</td>
                          <td className="text-right">{accuracy(question.answers)}</td>
                          <td className="text-right font-semibold">{active.count(question)}</td>
                          <td>
                            <span
                              className="analytics-result inline-flex whitespace-nowrap rounded-md px-2 py-1 text-[0.8125rem] font-semibold"
                              data-tone={resultTones[question.lastResult]}
                            >
                              {results[question.lastResult]}
                            </span>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="analytics-question-detail" id={detailId}>
                            <td colSpan={5}>
                              <div className="space-y-3 py-1 leading-6">
                                <CodeAwareText
                                  text={question.content}
                                  className="block max-w-full overflow-x-auto"
                                />
                                <dl className="flex flex-wrap gap-x-5 gap-y-1">
                                  {[
                                    ['出现', question.answers.seen],
                                    ['客观正确率', accuracy(question.answers)],
                                    ['答错', question.answers.incorrect],
                                    ['自评失分', question.answers.partialSelf],
                                    ['漏答', question.answers.unanswered],
                                    ['待回看', question.answers.flagged],
                                    ['待自评', question.answers.pendingSelf],
                                    ['隔日答对', question.recovered],
                                  ].map(([label, value]) => (
                                    <div key={label} className="flex gap-1">
                                      <dt className="analytics-muted">{label}</dt>
                                      <dd className="font-medium">{value}</dd>
                                    </div>
                                  ))}
                                </dl>
                                <div className="analytics-muted flex flex-wrap gap-x-4 gap-y-2 text-[0.8125rem]">
                                  <span>最近作答 {localTime(question.lastAt)}</span>
                                  <Link
                                    to={'/practice-history/' + question.bankId}
                                    className="analytics-link font-semibold hover:underline"
                                  >
                                    题库日志
                                  </Link>
                                  {!draft && question.available && (
                                    <Link
                                      to="/practice"
                                      state={{ reviewIds: [id] }}
                                      className="analytics-link font-semibold hover:underline"
                                    >
                                      再练这题
                                    </Link>
                                  )}
                                  {!question.available && <span>原题已删除，保留历史题面</span>}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <Pagination page={currentPage} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}
    </SurfaceCard>
  );
}
