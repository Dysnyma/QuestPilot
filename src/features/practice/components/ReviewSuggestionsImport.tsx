import * as Dialog from '@radix-ui/react-dialog';
import { useMutation } from '@tanstack/react-query';
import { ClipboardList, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getReviewQuestions } from '../../../api';
import { ActionButton, TextareaInput } from '../../../components/ui';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { readPracticeDraft } from '../practiceDraft';
import {
  parseReviewSuggestions,
  readReviewSuggestionsDraft,
  writeReviewSuggestionsDraft,
  type ReviewSuggestionsDraft,
} from '../reviewSuggestions';

export default function ReviewSuggestionsImport({ bankNames }: { bankNames: Map<number, string> }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(readReviewSuggestionsDraft);
  const [storageError, setStorageError] = useState(false);
  const [draftBlocked, setDraftBlocked] = useState(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const openedOnReturn = useRef<string>();
  const save = (next: ReviewSuggestionsDraft) => {
    setDraft(next);
    setStorageError(!writeReviewSuggestionsDraft(next));
  };
  const { mutate: loadPreview, ...preview } = useMutation({
    mutationFn: async (source: ReviewSuggestionsDraft) => {
      const { subject, suggestions, duplicates } = parseReviewSuggestions(source.input);
      const questions = await getReviewQuestions(
        subject,
        suggestions.map(({ questionId }) => questionId),
      );
      const byId = new Map(questions.map((question) => [question.id, question]));
      return {
        subject,
        duplicates,
        entries: suggestions.map(({ questionId, reason }) => ({
          questionId,
          reason,
          question: byId.get(questionId),
        })),
      };
    },
    onSuccess: (data, source) => {
      save({
        input: source.input,
        selected:
          source.selected ??
          data.entries.flatMap(({ questionId, question }) => (question ? [questionId] : [])),
        showPreview: true,
      });
      setDraftBlocked(!!readPracticeDraft());
    },
  });
  const ready = preview.data?.entries.filter(({ question }) => question) ?? [];
  const selected = ready.filter(({ questionId }) => draft.selected?.includes(questionId));
  const unavailable = (preview.data?.entries.length ?? 0) - ready.length;
  const hasPreview = !!preview.data;
  const hasSavedInput = !!draft.input.trim();
  const openDraft = useCallback(() => {
    setOpen(true);
    if (draft.showPreview && hasSavedInput) loadPreview(draft);
  }, [draft, hasSavedInput, loadPreview]);
  const resumeRequested = (location.state as { openReviewSuggestions?: boolean } | null)
    ?.openReviewSuggestions;
  useEffect(() => {
    if (!resumeRequested || !hasSavedInput || openedOnReturn.current === location.key) return;
    openedOnReturn.current = location.key;
    openDraft();
  }, [hasSavedInput, location.key, openDraft, resumeRequested]);

  useEffect(() => {
    if (hasPreview) previewHeading.current?.focus();
  }, [hasPreview]);

  const start = () => {
    if (!preview.data || !selected.length) return;
    if (readPracticeDraft()) {
      setDraftBlocked(true);
      return;
    }
    navigate(
      {
        pathname: '/practice',
        search: '?' + new URLSearchParams({ subject: preview.data.subject }),
      },
      {
        state: {
          reviewIds: selected.map(({ questionId }) => questionId),
          reviewSubject: preview.data.subject,
        },
      },
    );
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (preview.isPending) return;
        if (next) {
          openDraft();
        } else {
          setOpen(false);
          preview.reset();
        }
      }}
    >
      <Dialog.Trigger asChild>
        <ActionButton size="sm" variant="secondary" icon={ClipboardList}>
          {hasSavedInput ? '继续 AI 复习建议' : '导入 AI 复习建议'}
        </ActionButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-card border border-slate-200 bg-white p-5 shadow-popover dark:border-slate-700 dark:bg-slate-900 sm:p-6">
          <div className="space-y-1">
            <Dialog.Title ref={previewHeading} tabIndex={-1} className="text-lg font-bold">
              {hasPreview ? '预览 AI 复习建议' : '导入 AI 复习建议'}
            </Dialog.Title>
            <Dialog.Description className="text-sm text-slate-600 dark:text-slate-300">
              {preview.data
                ? preview.data.subject + ' · 核对题目和理由后勾选要练的题。'
                : '把 Markdown 报告交给 AI 分析，再粘贴它返回的 JSON 清单。清单和勾选会暂存在本机。'}
            </Dialog.Description>
          </div>
          {preview.data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p role="status" className="tabular-nums">
                  已选 {selected.length} / {ready.length} 题
                  {!!preview.data.duplicates && ` · 已合并 ${preview.data.duplicates} 条重复建议`}
                  {!!unavailable && ` · ${unavailable} 道题不可用`}
                </p>
                <div className="flex gap-2">
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    disabled={ready.length === selected.length}
                    onClick={() =>
                      save({ ...draft, selected: ready.map(({ questionId }) => questionId) })
                    }
                  >
                    全选
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="ghost"
                    disabled={!selected.length}
                    onClick={() => save({ ...draft, selected: [] })}
                  >
                    清空选择
                  </ActionButton>
                </div>
              </div>
              <ul aria-label="题目建议预览" className="min-h-0 space-y-2 overflow-y-auto pr-1">
                {preview.data.entries.map(({ questionId, question, reason }) => (
                  <li key={questionId}>
                    <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 text-sm has-[:checked]:border-blue-400 dark:border-slate-700">
                      <input
                        type="checkbox"
                        aria-label={'选择题目 ' + questionId}
                        checked={!!question && (draft.selected?.includes(questionId) ?? false)}
                        disabled={!question}
                        onChange={(event) =>
                          save({
                            ...draft,
                            selected: event.target.checked
                              ? [...(draft.selected ?? []), questionId]
                              : (draft.selected ?? []).filter((id) => id !== questionId),
                          })
                        }
                        className="mt-0.5 size-4 shrink-0 accent-blue-600"
                      />
                      <span className="min-w-0 space-y-1">
                        <span className="block font-semibold">
                          #{questionId}
                          {question &&
                            ` · ${TYPE_LABELS[question.type]} · ${bankNames.get(question.bankId) ?? '题库 #' + question.bankId}`}
                        </span>
                        <span className="block whitespace-pre-wrap break-words">
                          {question?.content ?? '题目已删除、不存在或不属于此科目。'}
                        </span>
                        <span className="block whitespace-pre-wrap break-words text-xs leading-5 text-slate-600 dark:text-slate-300">
                          <strong>复习理由</strong> {reason}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {draftBlocked && (
                <p className="text-sm text-amber-800 dark:text-amber-300" role="status">
                  请先结束或暂存当前练习，再生成专项练习。
                  <Link
                    to="/practice"
                    state={{ returnToReviewSuggestions: location.search }}
                    className="ml-2 font-semibold underline"
                  >
                    继续未交卷练习
                  </Link>
                </p>
              )}
            </>
          ) : (
            <>
              <label className="grid gap-1.5 text-sm font-semibold">
                AI 返回的复习清单
                <TextareaInput
                  rows={7}
                  spellCheck={false}
                  placeholder={
                    '{"subject":"科目名称","questions":[{"questionId":123,"reason":"复习理由"}]}'
                  }
                  value={draft.input}
                  disabled={preview.isPending}
                  onChange={(event) => {
                    save({ input: event.target.value, selected: null, showPreview: false });
                    if (preview.isError) preview.reset();
                  }}
                />
              </label>
              {preview.isError && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                  {preview.error.message}
                </p>
              )}
            </>
          )}
          {storageError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              无法暂存清单。离开前请保留 AI 的原回复。
            </p>
          )}
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            <Dialog.Close asChild>
              <ActionButton size="sm" variant="ghost" disabled={preview.isPending}>
                关闭
              </ActionButton>
            </Dialog.Close>
            {preview.data ? (
              <>
                <ActionButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    save({ ...draft, showPreview: false });
                    preview.reset();
                  }}
                >
                  返回修改
                </ActionButton>
                <ActionButton
                  size="sm"
                  icon={Play}
                  disabled={!selected.length || draftBlocked}
                  onClick={start}
                >
                  生成专项练习（{selected.length} 题）
                </ActionButton>
              </>
            ) : (
              <ActionButton
                size="sm"
                loading={preview.isPending}
                disabled={!hasSavedInput || preview.isPending}
                onClick={() => loadPreview(draft)}
              >
                预览清单
              </ActionButton>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
