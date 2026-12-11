import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createQuestionSubject, renameQuestionSubject } from '../../../api';
import { queryKeys } from '../../../api/queryKeys';
import Dialog from '../../../components/Dialog';
import { ActionButton, AlertBanner, TextInput } from '../../../components/ui';

export default function SubjectDialog({
  subject,
  bankCount,
  onSaved,
  onClose,
}: {
  subject: string | null;
  bankCount: number;
  onSaved: (name: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(subject ?? '');
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (name: string) =>
      subject === null ? createQuestionSubject(name) : renameQuestionSubject(subject, name),
    onSuccess: async (_, savedName) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.questionBanks.all() }),
        client.invalidateQueries({ queryKey: ['practice-analytics'] }),
        client.invalidateQueries({ queryKey: ['dashboard', 'operationLogs'] }),
      ]);
      onSaved(savedName);
      onClose();
    },
  });
  const name = value.trim();

  return (
    <Dialog
      open
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
      title={subject === null ? '新建科目' : '修改科目'}
      size="sm"
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (name && name !== subject && !mutation.isPending) mutation.mutate(name);
        }}
      >
        <label className="grid gap-2 text-sm font-semibold">
          科目名称
          <TextInput
            autoFocus
            required
            value={value}
            maxLength={50}
            placeholder="例如：数据科学导论"
            onChange={(event) => {
              setValue(event.target.value);
              mutation.reset();
            }}
            disabled={mutation.isPending}
          />
        </label>
        {subject !== null && bankCount > 0 && (
          <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-300">
            保存后，这个科目下的 {bankCount} 个题库会同步使用新名称。
          </p>
        )}
        {mutation.isError && (
          <AlertBanner type="danger">
            {mutation.error instanceof Error ? mutation.error.message : String(mutation.error)}
          </AlertBanner>
        )}
        <div className="flex justify-end gap-2">
          <ActionButton
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            取消
          </ActionButton>
          <ActionButton
            type="submit"
            disabled={!name || name === subject || mutation.isPending}
            loading={mutation.isPending}
          >
            {subject === null ? '创建科目' : '保存名称'}
          </ActionButton>
        </div>
      </form>
    </Dialog>
  );
}
