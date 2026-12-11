import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Activity, ArrowRight, BarChart3, Clock, ListChecks, Target } from 'lucide-react';
import { getPracticeAnalytics } from '../api';
import type {
  AnalyticsFilter,
  PracticeAnalytics as AnalyticsData,
  PracticeAttemptMode,
} from '../api/types';
import {
  ActionButton,
  AlertBanner,
  EmptyState,
  PageHeader,
  SelectInput,
  SurfaceCard,
  TextInput,
} from '../components/ui';
import { useQuestionBanks } from '../contexts/QuestionBankContext';
import {
  accuracy,
  analyticsPeriod,
  duration,
  localTime,
  MODE_LABELS,
  rate,
  STATUS_LABELS,
} from '../features/practice/analytics';
import AnalyticsBreakdown from '../features/practice/components/AnalyticsBreakdown';
import AnalyticsQuestions from '../features/practice/components/AnalyticsQuestions';
import AnalyticsTrends from '../features/practice/components/AnalyticsTrends';
import ClearLearningHistory from '../features/practice/components/ClearLearningHistory';
import LearningReportExport from '../features/practice/components/LearningReportExport';
import ReviewSuggestionsImport from '../features/practice/components/ReviewSuggestionsImport';
import {
  matchesPracticeSubject,
  practiceSubjectOptions,
  subjectFromSelect,
  subjectSelectValue,
} from '../features/practice/bankGroups';
import { useSubjects } from '../features/question-preview/hooks/useSubjects';
import '../features/practice/analytics.css';

const periods = {
  '7': '近 7 天',
  '30': '近 30 天',
  '90': '近 90 天',
  all: '全部时间',
  custom: '自定义日期',
};
const number = new Intl.NumberFormat('zh-CN');
function Overview({ stats }: { stats: AnalyticsData }) {
  const { activity, answers } = stats;
  const activeDays = stats.days.filter((day) => day.activity.completed > 0).length;
  const cards = [
    {
      label: '完成场次',
      value: number.format(activity.completed),
      detail: '到时交卷 ' + activity.timedOut + ' · 主动退出 ' + activity.abandoned,
      Icon: Activity,
    },
    {
      label: '客观题正确率',
      value: accuracy(answers),
      detail: '答对 ' + answers.correct + ' / 可判 ' + answers.graded + ' 题次',
      Icon: Target,
    },
    {
      label: '作答率',
      value: rate(answers.answered, answers.seen),
      detail: '已答 ' + answers.answered + ' / 出现 ' + answers.seen + ' 题次',
      Icon: ListChecks,
    },
    {
      label: '累计用时',
      value: duration(activity.durationMs),
      detail: '完成练习 ' + activeDays + ' 天 · 场均 ' + duration(activity.averageMs),
      Icon: Clock,
    },
  ];
  return (
    <div className="analytics-metrics">
      {cards.map(({ label, value, detail, Icon }) => (
        <SurfaceCard key={label} padding="p-4">
          <div className="analytics-muted flex min-h-8 items-center gap-2 text-sm font-semibold">
            <span className="analytics-icon grid size-8 shrink-0 place-items-center rounded-lg">
              <Icon size={16} aria-hidden="true" />
            </span>
            {label}
          </div>
          <p className="mt-2 text-[1.75rem] font-bold leading-tight tabular-nums">{value}</p>
          <p className="analytics-muted mt-1 text-[0.8125rem] leading-5">{detail}</p>
        </SurfaceCard>
      ))}
    </div>
  );
}

function AnswerDetails({ stats }: { stats: AnalyticsData }) {
  const { activity, answers } = stats;
  const details = [
    ['练到的不同题目', stats.uniqueQuestions],
    ['客观题答错', answers.incorrect],
    ['漏答', answers.unanswered],
    ['标记待回看', answers.flagged],
    ['缺参考答案', answers.missingReference],
    ['待自评', answers.pendingSelf],
    ['已自评', answers.selfGraded],
    ['自评有失分', answers.partialSelf],
    ['已评得分率', rate(answers.earnedPoints, answers.gradedPoints)],
    ['用时中位数', duration(activity.medianMs)],
    ['最短一场', duration(activity.shortestMs)],
    ['最长一场', duration(activity.longestMs)],
  ];
  return (
    <SurfaceCard padding="p-4 sm:p-5" className="space-y-3">
      <details>
        <summary className="analytics-section-title cursor-pointer">答题与用时明细</summary>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
              <dt className="analytics-muted text-[0.8125rem]">{label}</dt>
              <dd className="mt-1 text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <details className="analytics-muted mt-3 text-sm">
          <summary className="cursor-pointer">统计口径</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5">
            <li>
              按交卷日期统计。混合题库的同一场考试只计一次，累计用时取整场经过时间，可能包含中途离开的时间。
            </li>
            <li>
              客观题正确率按可自动判分的题次加权计算。可判分的漏答计零分，缺参考答案的客观题从正确率分母排除。
            </li>
            <li>
              已评得分率以已产生分数的题目为分母，包含客观题和已自评题。待自评的题次为仍缺少评分的历史作答。
            </li>
            <li>
              主动退出单独计数。详细统计从有逐题日志的场次开始，早期仅含汇总的记录仍可在原有趋势图查看。
            </li>
          </ul>
        </details>
      </details>
    </SurfaceCard>
  );
}

function Recent({ stats, bankNames }: { stats: AnalyticsData; bankNames: Map<number, string> }) {
  const { search } = useLocation();
  return (
    <SurfaceCard padding="p-4 sm:p-5" className="space-y-3">
      <h2 className="analytics-section-title">最近场次</h2>
      <div className="analytics-table-viewport">
        <table className="analytics-table whitespace-nowrap text-left tabular-nums">
          <thead>
            <tr>
              {[
                '交卷时间',
                '模式',
                '状态',
                '整场用时',
                '已答',
                '客观正确率',
                '整场回看',
                '相关题库日志',
              ].map((label) => (
                <th scope="col" key={label} className="px-3 py-2">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stats.recent.map((session) => (
              <tr key={session.sessionId}>
                <td className="px-3 py-2">{localTime(session.finishedAt)}</td>
                <td className="px-3 py-2">{MODE_LABELS[session.mode]}</td>
                <td className="px-3 py-2">{STATUS_LABELS[session.status]}</td>
                <td className="px-3 py-2">{duration(session.durationMs)}</td>
                <td className="px-3 py-2">
                  {session.status === 'abandoned'
                    ? '—'
                    : session.answers.answered + ' / ' + session.answers.seen}
                </td>
                <td className="px-3 py-2">{accuracy(session.answers)}</td>
                <td className="px-3 py-2">
                  <Link
                    className="inline-flex min-h-8 items-center rounded-lg border border-slate-200 px-2.5 font-semibold text-primary hover:bg-blue-50 focus-visible:outline-primary dark:border-slate-700 dark:hover:bg-slate-800"
                    to={{ pathname: '/practice-stats/attempt/' + session.sessionId, search }}
                  >
                    查看整场
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-x-2">
                    {session.banks.map((id) => (
                      <Link
                        key={id}
                        className="text-primary hover:underline"
                        to={'/practice-history/' + id}
                      >
                        {bankNames.get(id) ?? '题库 ' + id}
                      </Link>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SurfaceCard>
  );
}

export default function PracticeAnalytics() {
  const { banks } = useQuestionBanks();
  const [params, setParams] = useSearchParams();
  const { data: catalog } = useSubjects();
  const subject = params.get('subject');
  const chapter = params.get('chapter') ?? '';
  const bankId = params.get('bankId') ?? '';
  const mode = params.get('mode') ?? '';
  const requestedPeriod = params.get('period') ?? '30';
  const period = Object.prototype.hasOwnProperty.call(periods, requestedPeriod)
    ? requestedPeriod
    : '30';
  const start = params.get('start') ?? '';
  const end = params.get('end') ?? '';
  const dates = analyticsPeriod(period, start, end);
  const filter: AnalyticsFilter = {
    ...dates,
    subject: subject ?? undefined,
    chapter: chapter || undefined,
    bankId: Number(bankId) || undefined,
    mode: (mode || undefined) as PracticeAttemptMode | undefined,
  };
  const stats = useQuery({
    queryKey: ['practice-analytics', filter],
    queryFn: () => getPracticeAnalytics(filter),
    enabled: dates !== null,
  });
  const subjects = practiceSubjectOptions(banks, catalog);
  const canExport =
    !!subject && subjects.some((option) => option.value === subjectSelectValue(subject));
  const subjectBanks = banks.filter((bank) => matchesPracticeSubject(bank, subject));
  const chapters = [
    ...new Set(subjectBanks.flatMap((bank) => (bank.chapter ? [bank.chapter] : []))),
  ].sort();
  const matchingBanks = subjectBanks.filter((bank) => !chapter || bank.chapter === chapter);
  const names = useMemo(() => new Map(banks.map((bank) => [bank.id, bank.name])), [banks]);
  const update = (key: string, value: string | null, dependents: string[] = []) => {
    const next = new URLSearchParams(params);
    if (value !== null && (key === 'subject' || value)) next.set(key, value);
    else next.delete(key);
    dependents.forEach((item) => next.delete(item));
    setParams(next, { replace: true });
  };

  return (
    <div className="analytics-page mx-auto max-w-[1440px] space-y-4">
      <PageHeader
        title="学习统计"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="inline-flex items-center gap-2 rounded-control px-3 py-2 text-sm font-semibold text-primary hover:bg-primary-soft"
              to={{
                pathname: '/practice',
                search:
                  subject === null
                    ? '?allSubjects=1'
                    : '?' + new URLSearchParams({ subject }).toString(),
              }}
            >
              开始练习 <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <LearningReportExport
              key={subject ?? 'all'}
              subject={canExport ? subject : undefined}
            />
            <ReviewSuggestionsImport bankNames={names} />
            <ClearLearningHistory subject={subject} subjects={subjects} />
          </div>
        }
      />
      <SurfaceCard padding="p-4 sm:p-5" className="space-y-3">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,138px),1fr))] gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            科目
            <SelectInput
              value={subjectSelectValue(subject)}
              onChange={(event) =>
                update('subject', subjectFromSelect(event.target.value), ['chapter', 'bankId'])
              }
            >
              {subjects.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            时间范围
            <SelectInput value={period} onChange={(event) => update('period', event.target.value)}>
              {['7', '30', '90', 'all', 'custom'].map((value) => (
                <option key={value} value={value}>
                  {periods[value as keyof typeof periods]}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            章节
            <SelectInput
              value={chapter}
              onChange={(event) => update('chapter', event.target.value, ['bankId'])}
            >
              <option value="">全部章节</option>
              {chapters.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </SelectInput>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            题库
            <SelectInput value={bankId} onChange={(event) => update('bankId', event.target.value)}>
              <option value="">全部题库</option>
              {matchingBanks.map((bank) => (
                <option value={bank.id} key={bank.id}>
                  {bank.name}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            模式
            <SelectInput value={mode} onChange={(event) => update('mode', event.target.value)}>
              <option value="">全部模式</option>
              {Object.entries(MODE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </SelectInput>
          </label>
        </div>
        {period === 'custom' && (
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1 text-sm">
              开始日期
              <TextInput
                type="date"
                value={start}
                max={end || undefined}
                onChange={(event) => update('start', event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              结束日期
              <TextInput
                type="date"
                value={end}
                min={start || undefined}
                onChange={(event) => update('end', event.target.value)}
              />
            </label>
          </div>
        )}
      </SurfaceCard>
      {!dates ? (
        <AlertBanner>请选择有效的开始和结束日期。</AlertBanner>
      ) : stats.isPending ? (
        <p role="status" className="text-sm text-slate-500">
          正在计算统计…
        </p>
      ) : stats.isError ? (
        <AlertBanner type="danger">
          <div className="flex flex-wrap items-center gap-3">
            {stats.error instanceof Error ? stats.error.message : '读取学习统计失败。'}
            <ActionButton size="sm" variant="secondary" onClick={() => void stats.refetch()}>
              重试
            </ActionButton>
          </div>
        </AlertBanner>
      ) : !stats.data || !stats.data.recent.length ? (
        <EmptyState
          icon={BarChart3}
          title="所选范围暂无答题明细"
          description="可以切换统计范围，或完成一次练习后再查看。"
          action={
            <ActionButton
              variant="secondary"
              onClick={() => {
                const next = new URLSearchParams({ period: 'all' });
                if (subject !== null) next.set('subject', subject);
                setParams(next, { replace: true });
              }}
            >
              清除其他筛选
            </ActionButton>
          }
        />
      ) : (
        <>
          <Overview stats={stats.data} />
          <AnalyticsTrends stats={stats.data} />
          {stats.data.questions.length > 0 && (
            <AnalyticsQuestions questions={stats.data.questions} bankNames={names} />
          )}
          <AnswerDetails stats={stats.data} />
          {stats.data.activity.completed > 0 && <AnalyticsBreakdown stats={stats.data} />}
          <Recent stats={stats.data} bankNames={names} />
        </>
      )}
    </div>
  );
}
