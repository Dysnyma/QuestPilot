import type { QuestionBank } from '../../../api';
import { useMemo, useState } from 'react';
import { FolderOpen, FolderPlus, Loader2, Pencil, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import QuestionBankDialog from '../../../components/QuestionBankDialog';
import ConfirmDialog from '../../../components/ConfirmDialog';
import {
  ActionButton,
  AlertBanner,
  EmptyState,
  PageHeader,
  QuestionBankCard,
  SelectInput,
  SurfaceCard,
} from '../../../components/ui';
import SubjectDialog from './SubjectDialog';
import { useSubjects } from '../hooks/useSubjects';
import type { QuestionPreviewState } from '../hooks/useQuestionPreview';

type BankListPanelProps = Pick<
  QuestionPreviewState,
  | 'banks'
  | 'banksLoading'
  | 'banksError'
  | 'createDialogOpen'
  | 'setCreateDialogOpen'
  | 'editDialogOpen'
  | 'setEditDialogOpen'
  | 'deleteDialogOpen'
  | 'setDeleteDialogOpen'
  | 'editingBank'
  | 'deletingBank'
  | 'submitting'
  | 'formatDate'
  | 'handleEnterBank'
  | 'handleOpenEditDialog'
  | 'handleOpenDeleteDialog'
  | 'handleCreateBank'
  | 'handleEditBank'
  | 'handleDeleteBank'
>;

const BankListPanel = ({
  banks,
  banksLoading,
  banksError,
  createDialogOpen,
  setCreateDialogOpen,
  editDialogOpen,
  setEditDialogOpen,
  deleteDialogOpen,
  setDeleteDialogOpen,
  editingBank,
  deletingBank,
  submitting,
  formatDate,
  handleEnterBank,
  handleOpenEditDialog,
  handleOpenDeleteDialog,
  handleCreateBank,
  handleEditBank,
  handleDeleteBank,
}: BankListPanelProps) => {
  const subjects = useSubjects();
  const [params, setParams] = useSearchParams();
  const [editingSubject, setEditingSubject] = useState<string | null>();
  const [bankSubject, setBankSubject] = useState('');
  const initialBank = useMemo(() => (bankSubject ? { subject: bankSubject } : null), [bankSubject]);
  const openCreateBank = (subject = '') => {
    setBankSubject(subject);
    setCreateDialogOpen(true);
  };

  const groups = new Map<string, Map<string, QuestionBank[]>>();
  for (const subject of subjects.data ?? []) {
    groups.set(subject, new Map());
  }
  for (const bank of banks) {
    const subject = bank.subject ?? '';
    const chapter = bank.chapter ?? '';
    const chapters = groups.get(subject) ?? new Map<string, QuestionBank[]>();
    const chapterBanks = chapters.get(chapter) ?? [];
    chapterBanks.push(bank);
    chapters.set(chapter, chapterBanks);
    groups.set(subject, chapters);
  }
  const bankCount = (chapters?: Map<string, QuestionBank[]>) =>
    [...(chapters?.values() ?? [])].reduce((sum, chapterBanks) => sum + chapterBanks.length, 0);
  const ordered = <T,>(groups: Map<string, T>) =>
    [...groups].sort(
      ([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, 'zh-CN', { numeric: true }),
    );

  const subjectOptions = ordered(groups);
  const requestedSubject = params.get('subject');
  const activeSubject =
    requestedSubject !== null && groups.has(requestedSubject)
      ? requestedSubject
      : subjectOptions[0]?.[0];
  const activeChapters = activeSubject !== undefined ? groups.get(activeSubject) : undefined;
  const selectSubject = (subject: string) => {
    const next = new URLSearchParams(params);
    next.set('subject', subject);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="题库管理"
        subtitle="按科目和章节整理题库"
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="secondary"
              icon={FolderPlus}
              onClick={() => setEditingSubject(null)}
            >
              新建科目
            </ActionButton>
            <ActionButton icon={Plus} onClick={() => openCreateBank()}>
              新建题库
            </ActionButton>
          </div>
        }
      />

      {banksLoading && banks.length === 0 && (
        <SurfaceCard className="flex min-h-[260px] items-center justify-center gap-3 text-gray-500">
          <Loader2 className="size-6 animate-spin text-primary" />
          <span className="font-semibold">题库加载中...</span>
        </SurfaceCard>
      )}

      {banksError && <AlertBanner type="danger">{banksError}</AlertBanner>}
      {subjects.isError && (
        <AlertBanner type="danger">
          读取科目失败。
          <ActionButton variant="secondary" size="sm" onClick={() => void subjects.refetch()}>
            重试
          </ActionButton>
        </AlertBanner>
      )}

      {!banksLoading && !subjects.isPending && groups.size === 0 && !banksError && (
        <SurfaceCard padding="p-8">
          <EmptyState
            icon={FolderOpen}
            title="暂无题库"
            description="创建第一个题库后，就可以开始录入、管理和练习题目。"
            action={
              <ActionButton icon={Plus} onClick={() => openCreateBank()}>
                新建题库
              </ActionButton>
            }
          />
        </SurfaceCard>
      )}

      {activeChapters && (
        <section aria-labelledby="bank-subject-heading" className="min-w-0 space-y-4">
          <h2 id="bank-subject-heading" className="sr-only">
            {activeSubject || '未分类'}
          </h2>
          <SurfaceCard
            as="header"
            padding="p-3 sm:p-4"
            className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 shadow-none"
          >
            <div className="flex min-w-0 flex-[1_1_22rem] flex-wrap items-center gap-x-3 gap-y-2">
              <label className="grid min-w-0 flex-[1_1_16rem] grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm font-semibold sm:max-w-sm">
                <span className="shrink-0">筛选科目</span>
                <SelectInput
                  className="min-w-0"
                  value={activeSubject}
                  onChange={(e) => selectSubject(e.target.value)}
                >
                  {subjectOptions.map(([name]) => (
                    <option key={name} value={name}>
                      {name || '未分类题库'}
                    </option>
                  ))}
                </SelectInput>
              </label>
              <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-300">
                {bankCount(activeChapters)} 个题库
              </span>
            </div>
            {activeSubject && (
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  variant="secondary"
                  size="sm"
                  icon={Pencil}
                  aria-label={'修改科目 ' + activeSubject}
                  onClick={() => setEditingSubject(activeSubject)}
                >
                  修改科目
                </ActionButton>
                <ActionButton
                  variant="secondary"
                  size="sm"
                  icon={Plus}
                  aria-label={'在 ' + activeSubject + ' 建题库'}
                  onClick={() => openCreateBank(activeSubject)}
                >
                  在此建题库
                </ActionButton>
              </div>
            )}
          </SurfaceCard>
          {activeChapters.size === 0 && (
            <SurfaceCard
              padding="p-4"
              className="text-sm text-slate-500 shadow-none dark:text-slate-300"
            >
              该科目还没有题库。
            </SurfaceCard>
          )}
          <div className="space-y-3">
            {ordered(activeChapters).map(([chapter, chapterBanks]) => (
              <div key={chapter} className="space-y-2">
                {activeSubject &&
                  (chapter || activeChapters.size > 1) &&
                  !(chapterBanks.length === 1 && chapterBanks[0].name === chapter) && (
                    <h3 className="px-2 text-sm font-semibold text-slate-600 dark:text-slate-300">
                      {chapter || '未分章'}
                    </h3>
                  )}
                {chapterBanks.map((bank) => (
                  <QuestionBankCard
                    key={bank.id}
                    bank={bank}
                    formatDate={formatDate}
                    onClick={() => handleEnterBank(bank)}
                    onEdit={(e) => handleOpenEditDialog(bank, e)}
                    onDelete={(e) => handleOpenDeleteDialog(bank, e)}
                  />
                ))}
              </div>
            ))}
          </div>
        </section>
      )}

      {editingSubject !== undefined && (
        <SubjectDialog
          key={editingSubject === null ? 'create' : 'rename:' + editingSubject}
          subject={editingSubject}
          bankCount={editingSubject ? bankCount(groups.get(editingSubject)) : 0}
          onSaved={selectSubject}
          onClose={() => setEditingSubject(undefined)}
        />
      )}

      <QuestionBankDialog
        open={createDialogOpen}
        initialData={initialBank}
        onClose={() => setCreateDialogOpen(false)}
        onSubmit={async (data) => {
          await handleCreateBank(data);
          selectSubject(data.subject ?? '');
        }}
        loading={submitting}
        banks={banks}
      />

      <QuestionBankDialog
        open={editDialogOpen}
        onClose={() => {
          setEditDialogOpen(false);
        }}
        onSubmit={async (data) => {
          await handleEditBank(data);
          selectSubject(data.subject ?? '');
        }}
        initialData={editingBank}
        loading={submitting}
        banks={banks}
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false);
        }}
        onConfirm={handleDeleteBank}
        title="删除题库"
        message={`确定要删除题库"${deletingBank?.name}"吗？删除后该题库及其所有题目将无法恢复。`}
        confirmText="删除"
        type="danger"
        loading={submitting}
      />
    </div>
  );
};

export default BankListPanel;
