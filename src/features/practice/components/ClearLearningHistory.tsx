import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { clearLearningHistory } from '../../../api';
import {
  ActionButton,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  SelectInput,
} from '../../../components/ui';
import { subjectFromSelect, subjectSelectValue } from '../bankGroups';

export default function ClearLearningHistory({
  subject,
  subjects,
}: {
  subject: string | null;
  subjects: { value: string; label: string }[];
}) {
  const client = useQueryClient();
  const [scopeValue, setScopeValue] = useState('');
  const [open, setOpen] = useState(false);
  const scopeSubject = subjectFromSelect(scopeValue);
  const scopeLabel = subjects.find((option) => option.value === scopeValue)?.label;
  const clear = useMutation({
    mutationFn: clearLearningHistory,
    onSuccess: async () => {
      await Promise.all(
        [
          'practice-analytics',
          'practice-history',
          'dashboard',
          'wrongBook',
          'self-assessments',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
      setOpen(false);
      toast.success(
        scopeSubject === null ? '已清除全部答题数据' : '已清除「' + scopeLabel + '」的答题数据',
      );
    },
  });

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (clear.isPending) return;
        if (next) {
          clear.reset();
          const selected = subjectSelectValue(subject);
          setScopeValue(
            subject !== null && subjects.some((option) => option.value === selected)
              ? selected
              : '',
          );
        }
        setOpen(next);
      }}
    >
      <AlertDialogTrigger asChild>
        <ActionButton size="sm" variant="secondary" icon={Trash2}>
          清除答题数据
        </ActionButton>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>清除答题数据</AlertDialogTitle>
          <AlertDialogDescription>
            清除所选范围内所有时间的答题日志、学习统计、自评、错题和复习进度。题库与未交卷草稿会保留。此操作无法撤销。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="mt-4 grid gap-1 text-sm font-medium">
          清除范围
          <SelectInput
            value={scopeValue}
            disabled={clear.isPending}
            onChange={(event) => {
              clear.reset();
              setScopeValue(event.target.value);
            }}
          >
            <option value="" disabled>
              请选择清除范围
            </option>
            {subjects.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </label>
        {clear.isError && (
          <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
            {clear.error instanceof Error ? clear.error.message : '清除失败，请重试。'}
          </p>
        )}
        <AlertDialogFooter className="flex-wrap">
          <AlertDialogCancel disabled={clear.isPending}>取消</AlertDialogCancel>
          <AlertDialogAction
            variant="danger"
            loading={clear.isPending}
            disabled={clear.isPending || !scopeLabel}
            onClick={(event) => {
              event.preventDefault();
              clear.mutate(
                scopeSubject === null
                  ? { kind: 'all' }
                  : scopeSubject === ''
                    ? { kind: 'uncategorized' }
                    : { kind: 'subject', name: scopeSubject },
              );
            }}
          >
            {!scopeLabel
              ? '确认清除'
              : scopeSubject === null
                ? '清除全部答题数据'
                : '清除所选科目答题数据'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
