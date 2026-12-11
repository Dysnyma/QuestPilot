import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  backupLearningData,
  discardLearningBackupPreview,
  previewLearningBackup,
  restoreLearningData,
  type LearningBackupPreview,
} from '../../../api';
import { ActionButton, AlertBanner, SurfaceCard } from '../../../components/ui';
import {
  capturePracticeBackup,
  PRACTICE_MODE_LABELS,
  readPendingPracticeAttempt,
  readPracticeDrafts,
} from '../../practice/practiceDraft';
import { completePracticeRestore, practiceRestoreKey } from '../completePracticeRestore';

function messageFrom(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
}

function localRestoreBlock() {
  const { active, parked } = readPracticeDrafts();
  if (active || parked.length || readPendingPracticeAttempt()) {
    return '当前设备已有未交卷、已暂存或待保存的练习，无法在此恢复。';
  }
  return null;
}

export default function LearningBackupSection() {
  const client = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<'backup' | 'preview' | 'restore' | null>(null);
  const [preview, setPreview] = useState<LearningBackupPreview | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [resumeKey, setResumeKey] = useState<string | null | undefined>(undefined);
  const blocked = preview && (preview.blockedReason ?? localRestoreBlock());

  const dismiss = (opened: LearningBackupPreview) => {
    setPreview(null);
    void discardLearningBackupPreview(opened.previewId).catch(console.error);
  };

  const run = async (operation: NonNullable<typeof busy>) => {
    setBusy(operation);
    setError('');
    setMessage('');
    setResumeKey(undefined);
    try {
      if (operation === 'backup') {
        if (readPendingPracticeAttempt())
          throw new Error('请先在练习页完成答题日志保存，再进行备份。');
        const result = await backupLearningData(capturePracticeBackup());
        if (result) {
          setMessage(
            `备份完成。包含 ${result.banks} 个题库、${result.questions} 道题、${result.attempts} 场答题记录和 ${result.drafts.length} 份练习草稿。`,
          );
        }
      } else if (operation === 'preview') {
        setPreview(await previewLearningBackup());
      } else if (preview) {
        const reason = preview.blockedReason ?? localRestoreBlock();
        if (reason) throw new Error(reason);
        const result = await restoreLearningData(preview.previewId);
        dismiss(preview);
        await client.fetchQuery({
          queryKey: practiceRestoreKey,
          queryFn: completePracticeRestore,
          staleTime: 0,
        });
        await client.invalidateQueries({
          predicate: (query) => query.queryKey[0] !== practiceRestoreKey[0],
        });
        const { active, parked } = readPracticeDrafts();
        setResumeKey(active ? null : parked[0]?.clock.attemptKey);
        setMessage(
          `恢复完成。已取回 ${result.banks} 个题库、${result.questions} 道题、${result.attempts} 场答题记录和 ${result.drafts.length} 份练习草稿。`,
        );
      }
    } catch (failure) {
      setError(messageFrom(failure));
    } finally {
      setBusy(null);
    }
  };
  const summary = preview?.summary;

  return (
    <SurfaceCard padding="p-6" className="space-y-3">
      <h2 className="text-base font-bold">学习数据备份</h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        备份科目、题库、答题记录、错题、自评、模拟卷模板，以及暂存练习和答题位置。可在空白学习数据库中恢复。
      </p>
      <div className="flex flex-wrap gap-3">
        <ActionButton
          disabled={!!busy}
          loading={busy === 'backup'}
          onClick={() => void run('backup')}
        >
          备份学习数据
        </ActionButton>
        <ActionButton
          ref={trigger}
          disabled={!!busy}
          loading={busy === 'preview'}
          variant="secondary"
          onClick={() => void run('preview')}
        >
          从备份恢复
        </ActionButton>
      </div>
      {message && (
        <AlertBanner type="success">
          {message}
          {resumeKey !== undefined && (
            <Link
              to="/practice"
              state={resumeKey ? { resumeAttemptKey: resumeKey } : undefined}
              className="ml-2 font-semibold underline"
            >
              继续恢复的练习
            </Link>
          )}
        </AlertBanner>
      )}
      {error && !preview && <AlertBanner type="danger">{error}</AlertBanner>}
      <Dialog.Root
        open={!!preview}
        onOpenChange={(open) => {
          if (!open && preview && !busy) dismiss(preview);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45" />
          <Dialog.Content
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
            className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-card border border-slate-200 bg-white p-5 shadow-popover dark:border-slate-700 dark:bg-slate-900 sm:p-6"
          >
            <div className="space-y-1">
              <Dialog.Title className="text-lg font-bold">预览学习备份</Dialog.Title>
              <Dialog.Description className="break-all text-sm text-slate-600 dark:text-slate-300">
                {preview?.fileName}
              </Dialog.Description>
            </div>
            {summary && (
              <>
                <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-3 text-sm sm:grid-cols-3 dark:bg-slate-800">
                  {[
                    ['科目', summary.subjects.length],
                    ['题库', summary.banks],
                    ['题目', summary.questions],
                    ['答题场次', summary.attempts],
                    ['逐题记录', summary.answers],
                    ['错题', summary.wrongQuestions],
                    ['自评', summary.selfAssessments],
                    ['模拟卷模板', summary.examTemplates],
                    ['练习草稿', summary.drafts.length],
                  ].map(([label, count]) => (
                    <div key={label}>
                      <dt className="text-xs text-slate-600 dark:text-slate-300">{label}</dt>
                      <dd className="font-bold tabular-nums">{count}</dd>
                    </div>
                  ))}
                </dl>
                {!!summary.subjects.length && (
                  <p className="break-words text-sm">{summary.subjects.join('、')}</p>
                )}
                {!summary.includesProgress && (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    这份备份未包含练习草稿和答题位置。
                  </p>
                )}
                {!!summary.drafts.length && (
                  <ul aria-label="备份中的练习草稿" className="space-y-2">
                    {summary.drafts.map((draft, index) => (
                      <li
                        key={index}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
                      >
                        <strong>
                          {draft.active ? '未交卷' : '已暂存'} ·{' '}
                          {draft.mode === 'exam' ? '模拟机考' : PRACTICE_MODE_LABELS[draft.mode]}
                        </strong>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          {draft.answered} / {draft.questions} 题已答 ·{' '}
                          {draft.savedPosition ? '上次停在' : '可从'}第 {draft.resumeQuestion} 题
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {summary.drafts.some((draft) => draft.mode === 'exam') && (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    模拟机考沿用原截止时间，到时后按机考规则交卷。
                  </p>
                )}
              </>
            )}
            {blocked && <AlertBanner type="info">{blocked}</AlertBanner>}
            {error && <AlertBanner type="danger">{error}</AlertBanner>}
            <div className="flex flex-wrap justify-end gap-2">
              <Dialog.Close asChild>
                <ActionButton variant="secondary" disabled={!!busy}>
                  取消
                </ActionButton>
              </Dialog.Close>
              <ActionButton
                disabled={!preview || !!blocked || !!busy}
                loading={busy === 'restore'}
                onClick={() => void run('restore')}
              >
                确认恢复
              </ActionButton>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </SurfaceCard>
  );
}
