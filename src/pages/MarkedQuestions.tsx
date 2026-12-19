import { imageSummary } from '../lib/questionImages';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, Play } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { getMarkedQuestions, getQuestionById } from '../api';
import type { MarkedQuestion } from '../api/types';
import {
  ActionButton,
  PageHeader,
  Pagination,
  QuestionDetailSheet,
  SurfaceCard,
} from '../components/ui';
import { localTime } from '../features/practice/analytics';
import { readPendingPracticeAttempt, readPracticeDrafts } from '../features/practice/practiceDraft';
import { TYPE_LABELS } from '../lib/questionLabels';
import NotebookFilters from '../features/notebooks/NotebookFilters';
import { useNotebook } from '../features/notebooks/filters';

function readMarks() {
  const { active, parked } = readPracticeDrafts();
  const drafts: [string, number][] = [];
  for (const draft of [active, ...parked]) {
    if (!draft || draft.config) continue;
    const marked = new Set(draft.flagged);
    for (const q of draft.questions) {
      if (marked.has(q.id)) drafts.push([draft.clock.attemptKey, q.id]);
    }
  }
  return {
    drafts,
    exam: !!active?.config,
    busy: !!active || !!readPendingPracticeAttempt(),
  };
}

const count = (q: MarkedQuestion) => q.submitted + q.drafts;

export default function MarkedQuestions() {
  const navigate = useNavigate();
  const top = useRef<HTMLDivElement>(null);
  const [{ drafts, exam, busy }] = useState(readMarks);
  const [preview, setPreview] = useState<number>();
  const marks = useQuery({
    queryKey: ['marked-questions', drafts],
    queryFn: () => getMarkedQuestions(drafts),
    staleTime: 0,
    gcTime: 0,
    enabled: !exam,
  });
  const detail = useQuery({
    queryKey: ['marked-question-detail', preview],
    queryFn: () => getQuestionById(preview!),
    enabled: preview !== undefined && !exam,
    gcTime: 0,
  });
  const list = useNotebook(
    'marked',
    (marks.data ?? []).map((q) => ({ ...q, count: count(q), date: q.lastSubmission })),
  );
  const { results, visible, pages, page: position } = list;
  const practice = (questions: MarkedQuestion[]) => {
    const current = questions[0].subject;
    navigate('/practice', {
      state: {
        reviewIds: questions.map((q) => q.questionId),
        reviewSubject:
          current && questions.every((q) => q.subject === current) ? current : undefined,
        returnToMarks: true,
      },
    });
  };
  return (
    <div ref={top} className="mx-auto max-w-6xl space-y-5 text-slate-900 dark:text-slate-100">
      <PageHeader
        title="标记本"
        subtitle="含暂存练习中的「待回看」。同一题每场只计一次，标记 2 次及以上算反复标记。"
      />
      {busy && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100">
          {exam
            ? '模拟机考进行中，交卷后可查看标记本。'
            : '还有未完成的练习。请先暂存或交卷，再开始专项练习。'}
          <Link className="font-semibold underline underline-offset-4" to="/practice">
            返回练习
          </Link>
        </div>
      )}
      {!exam &&
        (marks.isPending ? (
          <p role="status">正在整理标记…</p>
        ) : marks.isError ? (
          <div role="alert">
            读取标记失败。{' '}
            <button className="text-primary" onClick={() => void marks.refetch()}>
              重试
            </button>
          </div>
        ) : !list.total ? (
          <SurfaceCard className="space-y-2 py-14 text-center">
            <Bookmark className="mx-auto text-amber-600" />
            <h2 className="font-semibold">还没有标记的题目</h2>
            <p className="text-sm text-slate-500 dark:text-slate-300">
              练习时点击题目右上角的「待回看」，就能在这里按科目找到它。
            </p>
            <Link to="/practice" className="inline-block text-sm font-semibold text-primary">
              去练习
            </Link>
          </SurfaceCard>
        ) : (
          <SurfaceCard padding="p-0" className="overflow-hidden">
            <NotebookFilters list={list}>
              {!busy && results.length > 0 && (
                <ActionButton icon={Play} onClick={() => practice(results)}>
                  专项练习（{results.length} 题）
                </ActionButton>
              )}
            </NotebookFilters>
            {preview !== undefined && (detail.isError || detail.data === null) && (
              <p role="alert" className="p-4 text-sm text-red-600">
                暂时无法读取这道题，请检查题库。
              </p>
            )}
            <ul className="divide-y divide-slate-200 dark:divide-slate-700">
              {visible.map((q) => (
                <li
                  key={q.questionId}
                  className="flex items-center gap-3 px-4 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 space-y-2 rounded-lg text-left"
                    aria-label={'查看题目 ' + q.questionId + ' ' + q.bankName}
                    onClick={() => setPreview(q.questionId)}
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        <Bookmark size={13} fill="currentColor" />
                        标记 {count(q)} 次
                      </span>
                      <span>
                        {q.subject || '未归类'} · {q.bankName}
                      </span>
                      <span>
                        {TYPE_LABELS[q.questionType]} · ID {q.questionId}
                      </span>
                      {q.drafts > 0 && (
                        <span className="font-semibold text-primary">未交卷 {q.drafts} 次</span>
                      )}
                    </div>
                    <p className="line-clamp-2 break-words text-[15px] font-medium leading-6">
                      {imageSummary(q.content)}
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-300">
                      <span className="font-semibold text-primary">
                        {preview === q.questionId && detail.isPending
                          ? '加载中…'
                          : '查看题目与解析'}
                      </span>
                      {q.lastSubmission && (
                        <span>最近一次带标记交卷 · {localTime(q.lastSubmission)}</span>
                      )}
                    </div>
                  </button>
                  {!busy && (
                    <ActionButton size="sm" variant="secondary" onClick={() => practice([q])}>
                      练这题
                    </ActionButton>
                  )}
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <div className="p-4">
                <Pagination
                  page={position}
                  totalPages={pages}
                  onPageChange={(next) => {
                    list.change({ page: next });
                    top.current?.scrollIntoView({ block: 'start' });
                  }}
                />
              </div>
            )}
            <QuestionDetailSheet
              question={detail.data ?? null}
              open={preview !== undefined}
              onClose={() => setPreview(undefined)}
            />
          </SurfaceCard>
        ))}
    </div>
  );
}
