import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { exportLearningReport, previewLearningReport, type LearningReportKind } from '../../../api';
import { ActionButton } from '../../../components/ui';

const variants = [
  { key: 'full', title: '完整报告', description: '本学科全部题目和历史作答。' },
  {
    key: 'compact',
    title: 'AI 精简报告',
    description: '最多 40 道优先复习题，每题保留最近 3 条作答记录。',
  },
] as const;

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KiB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
}

export default function LearningReportExport({ subject }: { subject?: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<LearningReportKind>('full');
  const preview = useQuery({
    queryKey: ['learning-report-preview', subject, kind],
    queryFn: () => previewLearningReport(subject!, kind),
    enabled: open && !!subject,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const save = useMutation({
    mutationFn: exportLearningReport,
    onSuccess: (report) => {
      if (!report) return;
      toast.success(`已导出学习报告（${report.questions} 道题，${report.sessions} 场答题记录）`);
      setOpen(false);
    },
  });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return;
        if (next) {
          setKind('full');
          save.reset();
        }
        setOpen(next);
      }}
    >
      <Dialog.Trigger asChild>
        <ActionButton
          size="sm"
          variant="secondary"
          icon={Download}
          disabled={!subject}
          title={subject ? '预览此科目的学习报告' : '请先选择要导出的科目'}
        >
          导出 Markdown
        </ActionButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-card border border-slate-200 bg-white p-5 shadow-popover dark:border-slate-700 dark:bg-slate-900 sm:p-6">
          <div className="space-y-1">
            <Dialog.Title className="text-lg font-bold">预览学习报告</Dialog.Title>
            <Dialog.Description className="text-sm text-slate-600 dark:text-slate-300">
              {subject} · 全部时间
            </Dialog.Description>
          </div>
          <fieldset className="grid gap-2" disabled={save.isPending}>
            <legend className="mb-2 text-sm font-semibold">报告类型</legend>
            {variants.map(({ key, title, description }) => (
              <label
                key={key}
                className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 dark:border-slate-700 dark:has-[:checked]:bg-blue-950/60"
              >
                <input
                  type="radio"
                  name="learning-report-kind"
                  className="mt-1 size-4 shrink-0 accent-blue-600"
                  aria-label={title}
                  checked={kind === key}
                  onChange={() => {
                    save.reset();
                    setKind(key);
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-xs leading-5 text-slate-600 dark:text-slate-300">
                    {description}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="rounded-lg bg-slate-100 px-3 py-2.5 dark:bg-slate-800" aria-live="polite">
            {preview.isFetching ? (
              <p className="text-sm">正在计算题量与文件大小…</p>
            ) : preview.isError ? (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                  {preview.error.message}
                </p>
                <ActionButton size="sm" variant="secondary" onClick={() => void preview.refetch()}>
                  重试预览
                </ActionButton>
              </div>
            ) : preview.data ? (
              <dl className="grid grid-cols-3 gap-2">
                {[
                  ['题目', preview.data.questions + ' 道'],
                  ['答题场次', preview.data.sessions + ' 场'],
                  ['文件大小', formatSize(preview.data.bytes)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-600 dark:text-slate-300">{label}</dt>
                    <dd className="text-sm font-bold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
          {save.isError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {save.error.message}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Dialog.Close asChild>
              <ActionButton size="sm" variant="secondary" disabled={save.isPending}>
                取消
              </ActionButton>
            </Dialog.Close>
            <ActionButton
              size="sm"
              icon={Download}
              loading={save.isPending}
              disabled={!preview.data || preview.isFetching || preview.isError || save.isPending}
              onClick={() => {
                if (preview.data) save.mutate(preview.data.previewId);
              }}
            >
              保存 Markdown
            </ActionButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
