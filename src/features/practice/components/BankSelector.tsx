import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  BrainCircuit,
  Code2,
  FileQuestion,
  FolderOpen,
  Image,
  Trash2,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
  EmptyState,
  PageHeader,
  PracticeCard,
  SelectInput,
  SurfaceCard,
} from '../../../components/ui';
import type { QuestionBank, QuestionType } from '../../../api';
import Dialog from '../../../components/Dialog';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import {
  groupPracticeBanks,
  matchesPracticeSubject,
  practiceSubjectOptions,
  subjectFromSelect,
  subjectSelectValue,
} from '../bankGroups';
import { useSubjects } from '../../question-preview/hooks/useSubjects';
import {
  ANSWER_MODE_LABELS,
  describePracticeTypes,
  getResumeQuestion,
  PRACTICE_QUESTION_TYPES,
  PRACTICE_MODE_LABELS,
  type AnswerMode,
  type PracticeDraft,
  type PracticeScope,
} from '../practiceDraft';
import { hasExamAnswer } from '../../../lib/practiceHelpers';
import ExamSetup from './ExamSetup';
import type { ExamConfig, StudyMode } from '../hooks/usePractice';

const modes: { id: StudyMode; label: string }[] = [
  { id: 'ordered', label: '顺序练习' },
  { id: 'random', label: '随机练习' },
  { id: 'study', label: '背题模式' },
  { id: 'wrong', label: '错题重练' },
];

const answerModes = [
  { id: 'paper', description: '交卷后统一查看答案和解析' },
  { id: 'feedback', description: '单选、判断选完即看答案' },
  { id: 'single', description: '每次一题，单选、判断即时反馈' },
] as const;

const bankIcons = [Image, Code2, FileQuestion, BrainCircuit];

const savedAtFormatter = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'medium',
  hourCycle: 'h23',
});

function DraftSavedAt({ timestamp }: { timestamp?: number }) {
  if (timestamp === undefined) return null;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return null;
  return (
    <span className="block text-xs tabular-nums text-slate-600 dark:text-slate-300">
      暂存于 <time dateTime={date.toISOString()}>{savedAtFormatter.format(date)}</time>
    </span>
  );
}

function draftProgress(draft: PracticeDraft) {
  const answered = draft.questions.filter((question) =>
    hasExamAnswer(draft.userAnswers[question.id]),
  ).length;
  const position =
    draft.questions.findIndex((question) => question.id === getResumeQuestion(draft)) + 1;
  return '已答 ' + answered + ' / ' + draft.questions.length + ' · 停在第 ' + position + ' 题';
}

type BankSelectorProps = {
  headerAction?: ReactNode;
  banks: QuestionBank[];
  selectedBankId: number | null;
  loading: boolean;
  onSelect: (bankId: number) => void;
  onStart: (bankId: number | null, mode: StudyMode, scope?: PracticeScope) => void;
  answerMode: AnswerMode;
  onAnswerModeChange: (mode: AnswerMode) => void;
  autoAdvance: boolean;
  onAutoAdvanceChange: (enabled: boolean) => void;
  onStartExam: (config: ExamConfig) => void;
  parkedDrafts: PracticeDraft[];
  onResume: (key: string) => void;
  onDiscard: (key: string) => void;
  examError: string;
};

const BankSelector = ({
  headerAction,
  banks,
  selectedBankId,
  loading,
  onSelect,
  onStart,
  answerMode,
  onAnswerModeChange,
  autoAdvance,
  onAutoAdvanceChange,
  onStartExam,
  parkedDrafts,
  onResume,
  onDiscard,
  examError,
}: BankSelectorProps) => {
  const navigate = useNavigate();
  const [showExam, setShowExam] = useState(false);
  const [mode, setMode] = useState<StudyMode>('ordered');
  const [params, setParams] = useSearchParams();
  const { data: catalog } = useSubjects();
  const subject =
    params.get('subject') ??
    (params.get('allSubjects') === '1'
      ? null
      : (groupPracticeBanks(banks, 'subject')[0]?.[0] ?? null));
  const [chapter, setChapter] = useState('');
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>(PRACTICE_QUESTION_TYPES);
  const [discardDraft, setDiscardDraft] = useState<PracticeDraft | null>(null);
  const [discardError, setDiscardError] = useState(false);
  const discardTrigger = useRef<HTMLButtonElement | null>(null);
  const selector = useRef<HTMLDivElement>(null);
  const [merge, setMerge] = useState<{
    subject: string;
    banks: QuestionBank[];
    selected: number[];
  } | null>(null);
  const allTypes = selectedTypes.length === PRACTICE_QUESTION_TYPES.length;
  const questionTypes = allTypes ? undefined : selectedTypes;
  const scope = questionTypes ? { questionTypes } : undefined;
  const subjects = practiceSubjectOptions(banks, catalog);
  const subjectBanks = banks.filter((bank) => matchesPracticeSubject(bank, subject));
  const chapters = groupPracticeBanks(subjectBanks, 'chapter')
    .map(([name]) => name)
    .filter(Boolean);
  const visibleBanks = chapter
    ? subjectBanks.filter((bank) => bank.chapter === chapter)
    : subjectBanks;
  const availableBanks = showExam ? subjectBanks : visibleBanks;
  const subjectGroups = groupPracticeBanks(visibleBanks, 'subject');
  const bankOrder = new Map(banks.map((bank, index) => [bank.id, index]));
  const bankDraft = (bankId: number) => {
    if (mode !== 'ordered' && mode !== 'random') return undefined;
    return parkedDrafts.find(
      (draft) =>
        draft.bankId === bankId &&
        (draft.mode === 'ordered' || draft.mode === 'random') &&
        (draft.scope?.questionTypes ?? PRACTICE_QUESTION_TYPES).length === selectedTypes.length &&
        (draft.scope?.questionTypes ?? PRACTICE_QUESTION_TYPES).every((type) =>
          selectedTypes.includes(type),
        ),
    );
  };
  const shownDrafts = new Set(visibleBanks.map((bank) => bankDraft(bank.id)));
  const subjectBankIds = new Set(subjectBanks.map((bank) => bank.id));
  const otherDrafts = parkedDrafts.filter(
    (draft) =>
      !shownDrafts.has(draft) &&
      (subject === null ||
        draft.questions.every((question) => subjectBankIds.has(question.bankId))),
  );
  const setSubject = (nextSubject: string | null) => {
    const next = new URLSearchParams(params);
    if (nextSubject === null) {
      next.delete('subject');
      next.set('allSubjects', '1');
    } else {
      next.set('subject', nextSubject);
      next.delete('allSubjects');
    }
    setParams(next, { replace: true });
    setChapter('');
  };
  const clearFilters = () => setSubject(null);
  const draftTitle = (draft: PracticeDraft) =>
    (draft.scope?.merge
      ? draft.scope.merge.subject + '合练'
      : (banks.find((bank) => bank.id === draft.bankId)?.name ?? '跨题库')) +
    ' · ' +
    PRACTICE_MODE_LABELS[draft.mode] +
    (draft.scope?.questionTypes?.length
      ? ' · ' + describePracticeTypes(draft.scope.questionTypes)
      : '');
  const requestDiscard = (event: MouseEvent<HTMLButtonElement>, draft: PracticeDraft) => {
    event.stopPropagation();
    discardTrigger.current = event.currentTarget;
    setDiscardError(false);
    setDiscardDraft(draft);
  };

  return (
    <div ref={selector} tabIndex={-1} className="space-y-4 outline-none">
      <PageHeader title="练习与模拟机考" actions={headerAction} />
      {banks.length > 0 && (
        <SurfaceCard
          aria-label="题库范围"
          padding="p-3 sm:p-4"
          className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 shadow-none"
        >
          <label className="grid min-w-0 flex-[1_1_16rem] grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm font-semibold sm:max-w-sm">
            筛选科目
            <SelectInput
              className="min-w-0"
              value={subjectSelectValue(subject)}
              onChange={(event) => setSubject(subjectFromSelect(event.target.value))}
            >
              {subjects.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectInput>
          </label>
          {!showExam && (
            <label className="grid min-w-0 flex-[1_1_14rem] grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm font-medium sm:max-w-xs">
              筛选章节
              <SelectInput
                className="min-w-0"
                disabled={!chapters.length}
                value={chapter}
                onChange={(event) => setChapter(event.target.value)}
              >
                <option value="">全部章节</option>
                {chapters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectInput>
            </label>
          )}
          <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-300">
            {availableBanks.length} 个题库
          </span>
        </SurfaceCard>
      )}
      {banks.length > 0 && (
        <SurfaceCard padding="p-4" className="space-y-3">
          <div role="group" aria-label="练习方式" className="flex flex-wrap gap-2">
            {modes.map((item) => (
              <ActionButton
                key={item.id}
                variant={mode === item.id && !showExam ? 'primary' : 'secondary'}
                aria-pressed={mode === item.id && !showExam}
                onClick={() => {
                  setMode(item.id);
                  setShowExam(false);
                }}
              >
                {item.label}
              </ActionButton>
            ))}
            <ActionButton
              variant={showExam ? 'primary' : 'secondary'}
              aria-pressed={showExam}
              onClick={() => setShowExam(true)}
            >
              模拟机考
            </ActionButton>
          </div>
          {!showExam && mode !== 'study' && (
            <div
              role="group"
              aria-labelledby="practice-answer-mode-heading"
              className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700"
            >
              <h2 id="practice-answer-mode-heading" className="text-sm font-semibold">
                答题方式
              </h2>
              <div className="practice-mode-grid grid max-w-3xl gap-2">
                {answerModes.map(({ id, description }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={answerMode === id}
                    onClick={() => onAnswerModeChange(id)}
                    className="practice-mode-option rounded-lg px-3 py-2.5 text-left"
                  >
                    <span className="block text-sm font-semibold">{ANSWER_MODE_LABELS[id]}</span>
                    <span className="practice-mode-description mt-0.5 block text-xs leading-5">
                      {description}
                    </span>
                  </button>
                ))}
              </div>
              {answerMode === 'single' && (
                <label className="inline-flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(event) => onAutoAdvanceChange(event.target.checked)}
                    aria-labelledby="practice-auto-advance-label"
                    aria-describedby="practice-auto-advance-hint"
                    className="size-4 shrink-0 accent-blue-600"
                  />
                  <span id="practice-auto-advance-label" className="text-sm font-semibold">
                    答对后自动下一题
                  </span>
                  <span
                    id="practice-auto-advance-hint"
                    className="practice-mode-description text-xs"
                  >
                    答错时停在本题，可查看解析。
                  </span>
                </label>
              )}
            </div>
          )}
          {!showExam && (
            <fieldset className="min-w-0 border-t border-slate-200 pt-2.5 dark:border-slate-700">
              <legend className="pr-2 text-sm font-semibold">练习题型</legend>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={allTypes}
                    ref={(input) => {
                      if (input) input.indeterminate = !allTypes && selectedTypes.length > 0;
                    }}
                    onChange={(event) =>
                      setSelectedTypes(event.target.checked ? PRACTICE_QUESTION_TYPES : [])
                    }
                    className="size-4 accent-blue-600"
                  />
                  全选题型
                </label>
                {PRACTICE_QUESTION_TYPES.map((type) => (
                  <label
                    key={type}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTypes.includes(type)}
                      className="size-4 accent-blue-600"
                      onChange={(event) =>
                        setSelectedTypes((current) =>
                          event.target.checked
                            ? PRACTICE_QUESTION_TYPES.filter(
                                (item) => item === type || current.includes(item),
                              )
                            : current.filter((item) => item !== type),
                        )
                      }
                    />
                    {TYPE_LABELS[type]}
                  </label>
                ))}
              </div>
              {!selectedTypes.length && (
                <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                  至少选择一种题型后开始练习。
                </p>
              )}
            </fieldset>
          )}
        </SurfaceCard>
      )}
      {examError && <AlertBanner type="danger">{examError}</AlertBanner>}
      {showExam && availableBanks.length > 0 && (
        <ExamSetup
          key={subjectSelectValue(subject)}
          banks={subjectBanks}
          scoped={subject !== null}
          loading={loading}
          onStartExam={onStartExam}
        />
      )}
      {!showExam && otherDrafts.length > 0 && (
        <SurfaceCard padding="p-4" className="space-y-3">
          <h2 className="text-sm font-semibold">其他已暂存练习</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {otherDrafts.map((draft) => (
              <li
                key={draft.clock.attemptKey}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 space-y-1">
                  <span className="font-semibold">{draftTitle(draft)}</span>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {draftProgress(draft)}
                  </p>
                  <DraftSavedAt timestamp={draft.pausedAt} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    disabled={loading}
                    onClick={() => onResume(draft.clock.attemptKey)}
                  >
                    继续练习
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    disabled={loading}
                    onClick={(event) => requestDiscard(event, draft)}
                  >
                    删除暂存
                  </ActionButton>
                </div>
              </li>
            ))}
          </ul>
        </SurfaceCard>
      )}

      {banks.length === 0 ? (
        <SurfaceCard padding="p-8">
          <EmptyState
            icon={AlertCircle}
            title="暂无题库"
            description="先创建题库并添加题目，即可开始练习。"
            action={
              <ActionButton onClick={() => navigate('/question-preview')}>
                前往题库管理
              </ActionButton>
            }
          />
        </SurfaceCard>
      ) : !availableBanks.length ? (
        <SurfaceCard padding="p-6">
          <EmptyState
            icon={FolderOpen}
            title="没有符合筛选条件的题库"
            action={
              <ActionButton variant="secondary" onClick={clearFilters}>
                清除筛选
              </ActionButton>
            }
          />
        </SurfaceCard>
      ) : (
        !showExam && (
          <div className="space-y-7">
            {subjectGroups.map(([name, group]) => {
              const title = name || '未分类';
              const orderedBanks = groupPracticeBanks(group, 'chapter').flatMap(
                ([, banks]) => banks,
              );
              return (
                <section key={name} aria-label={title} className="practice-bank-section space-y-4">
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-1 pb-2.5 dark:border-slate-700">
                    <h2 className="flex items-center gap-2 break-all text-lg font-bold">
                      <FolderOpen size={18} aria-hidden="true" className="shrink-0 text-primary" />
                      {title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {subject === null && (
                        <span className="text-xs tabular-nums text-slate-500 dark:text-slate-300">
                          {group.length} 个题库
                        </span>
                      )}
                      {name && group.length > 1 && (
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          disabled={loading || !selectedTypes.length}
                          aria-label={title + '科目合练'}
                          onClick={() =>
                            setMerge({
                              subject: name,
                              banks: group,
                              selected: group.map((bank) => bank.id),
                            })
                          }
                        >
                          科目合练
                        </ActionButton>
                      )}
                    </div>
                  </header>
                  <div className="practice-bank-grid grid gap-4">
                    {orderedBanks.map((bank, order) => {
                      const index = bankOrder.get(bank.id) ?? 0;
                      const draft = bankDraft(bank.id);
                      return (
                        <motion.div
                          key={bank.id}
                          className="min-w-0"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(order, 6) * 0.04 }}
                        >
                          <PracticeCard
                            bank={bank}
                            icon={bankIcons[index % bankIcons.length]}
                            index={index}
                            selected={selectedBankId === bank.id}
                            onSelect={() => onSelect(bank.id)}
                            actionLabel={draft ? '继续练习' : undefined}
                            progress={draft ? draftProgress(draft) : undefined}
                            draftDetails={draft && <DraftSavedAt timestamp={draft.pausedAt} />}
                            onDiscard={draft && ((event) => requestDiscard(event, draft))}
                            disabled={loading || (!draft && !selectedTypes.length)}
                            onStart={(event: MouseEvent<HTMLButtonElement>) => {
                              event.stopPropagation();
                              if (draft) onResume(draft.clock.attemptKey);
                              else onStart(bank.id, mode, scope);
                            }}
                          />
                        </motion.div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )
      )}
      <AlertDialog
        open={discardDraft !== null}
        onOpenChange={(open) => !open && setDiscardDraft(null)}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (discardTrigger.current?.isConnected) discardTrigger.current.focus();
            else selector.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>删除这次暂存练习？</AlertDialogTitle>
            <AlertDialogDescription>
              {discardDraft && (
                <>
                  <span className="block">{draftTitle(discardDraft)}</span>
                  <DraftSavedAt timestamp={discardDraft.pausedAt} />
                  <span className="mt-2 block">本次暂存的答案和答题进度将被移除，无法恢复。</span>
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {discardError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              删除失败，请重试。
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="danger"
              onClick={(event) => {
                event.preventDefault();
                if (!discardDraft) return;
                try {
                  onDiscard(discardDraft.clock.attemptKey);
                  setDiscardDraft(null);
                } catch {
                  setDiscardError(true);
                }
              }}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {merge && (
        <Dialog open title={merge.subject + '科目合练'} onClose={() => setMerge(null)}>
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              选择至少两个题库。同类题会排在一起，每道题标明来源。
            </p>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">合练题库</legend>
              {merge.banks.map((bank) => (
                <label
                  key={bank.id}
                  className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-blue-600"
                    checked={merge.selected.includes(bank.id)}
                    onChange={(event) =>
                      setMerge({
                        ...merge,
                        selected: event.target.checked
                          ? [...merge.selected, bank.id]
                          : merge.selected.filter((id) => id !== bank.id),
                      })
                    }
                  />
                  <span className="min-w-0 break-words">{bank.name}</span>
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="practice-mode-description text-xs leading-6">
                {questionTypes ? describePracticeTypes(questionTypes) : '全部题型'}
              </span>
              <ActionButton
                disabled={merge.selected.length < 2 || loading}
                onClick={() => {
                  onStart(null, mode, {
                    questionTypes,
                    merge: {
                      subject: merge.subject,
                      bankIds: merge.banks
                        .filter((bank) => merge.selected.includes(bank.id))
                        .map((bank) => bank.id),
                    },
                  });
                  setMerge(null);
                }}
              >
                开始合练
              </ActionButton>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
};

export default BankSelector;
