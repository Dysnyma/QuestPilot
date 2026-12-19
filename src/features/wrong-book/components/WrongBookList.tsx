import { imageSummary } from '../../../lib/questionImages';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Play, Trash2 } from 'lucide-react';
import ConfirmDialog from '../../../components/ConfirmDialog';
import {
  ActionButton,
  AlertBanner,
  EmptyState,
  IconButton,
  PageHeader,
  Pagination,
  QuestionDetailSheet,
  SurfaceCard,
  TextInput,
  TypeBadge,
} from '../../../components/ui';
import type { Question } from '../../../api';
import NotebookFilters from '../../notebooks/NotebookFilters';
import { localTime } from '../../practice/analytics';
import type { WrongBookState } from '../hooks/useWrongBook';
import { TYPE_LABELS } from '../utils/labels';
import CuotiIcon from './CuotiIcon';

export default function WrongBookList({
  list,
  loading,
  loadError,
  practiceCount,
  setPracticeCount,
  count,
  canStart,
  busy,
  exam,
  startPractice,
  clearIds,
  setClearIds,
  removal,
}: WrongBookState) {
  const top = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Question | null>(null);
  return (
    <div ref={top} className="mx-auto max-w-6xl space-y-5 text-slate-900 dark:text-slate-100">
      <PageHeader title="错题本" subtitle="从筛选结果中随机抽题。答错 2 次及以上算反复答错。" />
      {busy && (
        <div className="rounded-lg bg-blue-50 p-4 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
          {exam
            ? '模拟机考进行中，交卷后可查看错题本。'
            : '请先暂存或提交当前练习，再开始错题重练。'}{' '}
          <Link to="/practice" className="font-semibold underline">
            返回练习
          </Link>
        </div>
      )}
      {exam ? null : loadError ? (
        <AlertBanner type="danger">{loadError}</AlertBanner>
      ) : loading ? (
        <SurfaceCard className="flex min-h-[260px] items-center justify-center gap-3">
          <Loader2 className="size-7 animate-spin text-primary" />
          错题加载中…
        </SurfaceCard>
      ) : !list.total ? (
        <SurfaceCard padding="p-8">
          <EmptyState
            icon={CuotiIcon}
            title="错题本暂无题目"
            description="继续练习，系统会自动收集你的错题。"
            className="min-h-[300px]"
            bareIcon
          />
        </SurfaceCard>
      ) : (
        <SurfaceCard padding="p-0" className="overflow-hidden">
          <NotebookFilters list={list}>
            <div className="flex flex-wrap items-center gap-3">
              {!busy && (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    练习题数
                    <TextInput
                      type="number"
                      className="w-24"
                      min={1}
                      max={200}
                      value={practiceCount}
                      onChange={(e) => setPracticeCount(e.target.value)}
                    />
                  </label>
                  {(!Number.isInteger(Number(practiceCount)) ||
                    Number(practiceCount) < 1 ||
                    Number(practiceCount) > 200) && (
                    <span className="text-xs text-red-600">请输入 1～200 的整数</span>
                  )}
                  <ActionButton icon={Play} onClick={startPractice} disabled={!canStart}>
                    随机练错题{canStart ? '（' + count + ' 题）' : ''}
                  </ActionButton>
                </>
              )}
              <ActionButton
                variant="secondary"
                icon={Trash2}
                onClick={() => setClearIds(list.results.map((q) => q.questionId))}
                disabled={removal.isPending || !list.results.length}
              >
                移除筛选结果
              </ActionButton>
            </div>
          </NotebookFilters>
          {removal.isError && !clearIds && (
            <AlertBanner type="danger">移除失败，请重试。</AlertBanner>
          )}
          <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {list.visible.map((item) => (
              <li
                key={item.questionId}
                className="flex items-center gap-3 px-4 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 space-y-2 rounded-lg text-left"
                  aria-label={'查看题目 ' + item.questionId + ' ' + item.bankName}
                  onClick={() => setPreview(item.question)}
                >
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                    <span className="rounded-md bg-red-50 px-2 py-1 font-semibold text-red-700 dark:bg-red-950 dark:text-red-200">
                      错 {item.wrongCount} 次 / 对 {item.correctCount} 次
                    </span>
                    <span>
                      {item.subject || '未归类'} · {item.bankName}
                    </span>
                    <TypeBadge type={item.questionType} label={TYPE_LABELS[item.questionType]} />
                    <span>ID {item.questionId}</span>
                  </span>
                  <span className="line-clamp-2 break-words text-[15px] font-medium leading-6">
                    {imageSummary(item.content)}
                  </span>
                  <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-300">
                    <span className="font-semibold text-primary">查看题目与解析</span>
                    {item.date && <span>最近答错 · {localTime(item.date)}</span>}
                  </span>
                </button>
                <IconButton
                  label="移除错题"
                  icon={Trash2}
                  onClick={() => setClearIds([item.questionId])}
                  disabled={removal.isPending}
                  className="hover:bg-red-50 hover:text-danger dark:hover:bg-red-900/20"
                />
              </li>
            ))}
          </ul>
          {list.pages > 1 && (
            <div className="p-4">
              <Pagination
                page={list.page}
                totalPages={list.pages}
                onPageChange={(page) => {
                  list.change({ page });
                  top.current?.scrollIntoView({ block: 'start' });
                }}
              />
            </div>
          )}
          <QuestionDetailSheet
            question={preview}
            open={!!preview}
            onClose={() => setPreview(null)}
          />
        </SurfaceCard>
      )}
      <ConfirmDialog
        open={!!clearIds}
        onClose={() => {
          setClearIds(null);
          removal.reset();
        }}
        onConfirm={async () => {
          if (clearIds?.length) await removal.mutateAsync(clearIds);
        }}
        title="从错题本移除"
        message={
          <>
            {removal.isError
              ? '移除失败，请重试。'
              : '确定从错题本移除' +
                (clearIds?.length === 1
                  ? '这道题'
                  : '筛选命中的全部 ' + clearIds?.length + ' 道题（含其他页）') +
                '吗？题库原题、标记和答题日志都会保留。'}
          </>
        }
        confirmText="确认移除"
        type="danger"
        loading={removal.isPending}
      />
    </div>
  );
}
