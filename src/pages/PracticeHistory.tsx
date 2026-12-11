import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Link, useParams } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, History } from 'lucide-react';
import api, { deletePracticeAttempt } from '../api';
import type { PracticeAttemptSummary } from '../api/types';
import {
  ActionButton,
  AlertBanner,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  ChartCard,
  EmptyState,
  PageHeader,
  SurfaceCard,
} from '../components/ui';
import { useQuestionBanks } from '../contexts/QuestionBankContext';
import { TYPE_LABELS } from '../lib/questionLabels';
import AttemptDetails from '../features/practice/components/AttemptDetails';
import { formatAttemptTime as formatDate } from '../features/practice/analytics';
import { cn } from '../lib/utils';

const MODES = {
  ordered: '顺序练习',
  random: '随机练习',
  exam: '模拟机考',
  wrong: '错题重练',
  review: '复习卷',
};
const STATUS = { submitted: '已提交', timed_out: '到时交卷', abandoned: '主动退出' };
const STATUS_TONES = {
  submitted: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  timed_out: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  abandoned: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};
const percent = (correct: number, graded: number) =>
  graded ? Math.round((100 * correct) / graded) + '%' : '—';

function duration(ms: number) {
  if (ms < 1000) return '<1 秒';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  return [h ? h + ' 小时' : '', m ? m + ' 分' : '', s ? s + ' 秒' : ''].filter(Boolean).join(' ');
}

function BankAttemptDetails({
  bankId,
  session,
}: {
  bankId: number;
  session: PracticeAttemptSummary;
}) {
  const query = useQuery({
    queryKey: ['practice-history', bankId, 'attempt', session.id],
    queryFn: () => api.practice.getAttemptDetail(bankId, session.id),
  });
  return (
    <AttemptDetails
      session={session}
      questions={query.data ?? []}
      loading={query.isPending}
      failed={query.isError}
    />
  );
}

function BankHistory({ bankId }: { bankId: number }) {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [deleteSession, setDeleteSession] = useState<PracticeAttemptSummary | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const [session, setSession] = useState<PracticeAttemptSummary | null>(null);
  const { banks } = useQuestionBanks();
  const name = banks.find((bank) => bank.id === bankId)?.name;
  const history = useQuery({
    queryKey: ['practice-history', bankId, page],
    queryFn: () => api.practice.getHistory(bankId, page),
  });
  const data = history.data;
  const remove = useMutation({
    mutationFn: (sessionId: number) => deletePracticeAttempt(bankId, sessionId),
    onSuccess: async (_, sessionId) => {
      setSession((current) => (current?.id === sessionId ? null : current));
      if (page > 1 && data?.sessions.length === 1) setPage(page - 1);
      await Promise.all(
        ['practice-history', 'practice-analytics', 'dashboard', 'self-assessments'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setDeleteSession(null);
      toast.success('已删除本次答题记录');
    },
  });
  const graded = data?.byType.reduce((sum, row) => sum + row.graded, 0) ?? 0;
  const correct = data?.byType.reduce((sum, row) => sum + row.correct, 0) ?? 0;
  const trend = [...(data?.sessions ?? [])]
    .reverse()
    .filter((row) => row.status !== 'abandoned' && row.graded)
    .map((row) => ({
      date: formatDate(row.finishedAt),
      accuracy: Math.round((100 * row.correct) / row.graded),
    }));

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="答题日志"
        subtitle={name}
        actions={
          <Link
            to={'/question-preview?bankId=' + bankId}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
          >
            <ArrowLeft size={16} />
            返回题库
          </Link>
        }
      />
      {history.isPending && (
        <p role="status" className="text-sm text-slate-500">
          正在读取答题日志…
        </p>
      )}
      {history.isError && <AlertBanner type="danger">读取答题日志失败。</AlertBanner>}
      {data && !data.totalSessions && (
        <SurfaceCard>
          <EmptyState
            icon={History}
            title="暂无详细答题日志"
            description="本题库的新练习、模考和错题重练将记录在这里。旧记录可在数据看板查看。"
          />
        </SurfaceCard>
      )}
      {data && data.totalSessions > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ['完成 / 全部', data.completedSessions + ' / ' + data.totalSessions],
              ['平均整场用时', data.completedSessions ? duration(data.averageDurationMs) : '—'],
              ['客观题正确率', percent(correct, graded)],
            ].map(([label, value]) => (
              <SurfaceCard key={label} padding="p-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
              </SurfaceCard>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="本页客观题正确率">
              {trend.length ? (
                <div className="h-40 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b840" />
                      <XAxis dataKey="date" hide />
                      <YAxis
                        domain={[0, 100]}
                        ticks={[0, 25, 50, 75, 100]}
                        tickFormatter={(value) => value + '%'}
                        width={43}
                        tick={{ fontSize: 11 }}
                      />
                      <Tooltip formatter={(value) => [value + '%', '正确率']} />
                      <Line
                        dataKey="accuracy"
                        type="linear"
                        stroke="#2563eb"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-sm text-slate-500">本页暂无可自动判分的已完成记录。</p>
              )}
            </ChartCard>
            <ChartCard title="按题型统计">
              <dl className="space-y-2">
                {data.byType.map((row) => (
                  <div
                    key={row.questionType}
                    className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 text-sm last:border-0 dark:border-slate-800"
                  >
                    <dt>{TYPE_LABELS[row.questionType]}</dt>
                    <dd className="text-right tabular-nums text-slate-600 dark:text-slate-300">
                      已答 {row.answered}/{row.seen}
                      {row.graded ? ' · 正确率 ' + percent(row.correct, row.graded) : ' · 自评'}
                    </dd>
                  </div>
                ))}
              </dl>
            </ChartCard>
          </div>
          <SurfaceCard padding="p-4" className="space-y-3">
            <h2 ref={historyHeading} tabIndex={-1} className="font-semibold">
              历史场次
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-700">
                  <tr>
                    {['模式', '起止时间', '整场用时', '已答', '正确率', '操作'].map((label) => (
                      <th key={label} scope="col" className="p-2 font-semibold">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.sessions.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60">
                      <td className="whitespace-nowrap p-2">
                        {MODES[row.mode]}{' '}
                        <span
                          className={cn(
                            'ml-1 rounded-md px-1.5 py-0.5 text-xs',
                            STATUS_TONES[row.status],
                          )}
                        >
                          {STATUS[row.status]}
                        </span>
                      </td>
                      <td className="whitespace-nowrap p-2 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        <p>{formatDate(row.startedAt)}</p>
                        <p>{formatDate(row.finishedAt)}</p>
                      </td>
                      <td className="whitespace-nowrap p-2 tabular-nums">
                        {duration(row.durationMs)}
                      </td>
                      <td className="whitespace-nowrap p-2 tabular-nums">
                        {row.answered}/{row.total}
                      </td>
                      <td className="p-2 tabular-nums">
                        {row.status === 'abandoned' ? '—' : percent(row.correct, row.graded)}
                      </td>
                      <td className="p-2 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            onClick={() => setSession(row)}
                            aria-expanded={session?.id === row.id}
                          >
                            查看明细
                          </ActionButton>
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            aria-label={'删除' + MODES[row.mode] + ' ' + formatDate(row.finishedAt)}
                            onClick={(event) => {
                              deleteTrigger.current = event.currentTarget;
                              remove.reset();
                              setDeleteSession(row);
                            }}
                          >
                            删除
                          </ActionButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.totalSessions > 20 && (
              <div className="flex items-center justify-end gap-2">
                <ActionButton
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => {
                    setSession(null);
                    setPage(page - 1);
                  }}
                >
                  上一页
                </ActionButton>
                <span className="text-xs tabular-nums text-slate-500">第 {page} 页</span>
                <ActionButton
                  size="sm"
                  variant="secondary"
                  disabled={page * 20 >= data.totalSessions}
                  onClick={() => {
                    setSession(null);
                    setPage(page + 1);
                  }}
                >
                  下一页
                </ActionButton>
              </div>
            )}
          </SurfaceCard>
          {session && <BankAttemptDetails key={session.id} bankId={bankId} session={session} />}
        </>
      )}
      <AlertDialog
        open={!!deleteSession}
        onOpenChange={(next) => {
          if (!next && !remove.isPending) setDeleteSession(null);
        }}
      >
        <AlertDialogContent
          className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (deleteTrigger.current?.isConnected) deleteTrigger.current.focus();
            else historyHeading.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>删除本次答题记录？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteSession && (
                <>
                  {MODES[deleteSession.mode]} · {formatDate(deleteSession.finishedAt)}。
                  {deleteSession.bankCount > 1 &&
                    '这场涉及 ' + deleteSession.bankCount + ' 个题库，删除会移除整场记录。'}
                  这次作答、自评和对应的学习统计都会移除。此操作无法撤销。
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && (
            <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
              {remove.error instanceof Error ? remove.error.message : '删除失败，请重试。'}
            </p>
          )}
          <AlertDialogFooter className="flex-wrap">
            <AlertDialogCancel disabled={remove.isPending}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="danger"
              disabled={remove.isPending || !deleteSession}
              loading={remove.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (deleteSession) remove.mutate(deleteSession.id);
              }}
            >
              删除这次记录
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export default function PracticeHistory() {
  const bankId = Number(useParams().bankId);
  if (!Number.isSafeInteger(bankId) || bankId <= 0)
    return <AlertBanner type="warning">请选择一个题库。</AlertBanner>;
  return <BankHistory key={bankId} bankId={bankId} />;
}
