import { useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, ArrowRight, Bookmark, Grid3X3, Minus, Plus, X } from 'lucide-react';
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
  AlertDialogTrigger,
} from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { readFillGradingReports, setFillGradingReport } from '../../../lib/fillGradingReview';
import { toast } from 'sonner';
import { hasExamAnswer, needsExamReview, type PracticeState } from '../hooks/usePractice';
import {
  ANSWER_MODE_LABELS,
  describePracticeTypes,
  PRACTICE_MODE_LABELS,
  usesAutomaticFeedback,
} from '../practiceDraft';
import { usePaperPosition } from '../hooks/usePaperPosition';
import { usePaperZoom } from '../hooks/usePaperZoom';
import type { SelfAssessment } from '../../../api/types';
import { questionPoints } from '../../../lib/practiceHelpers';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import AnswerNavigator, { type AnswerFilter, type PaperQuestionStatus } from './AnswerNavigator';
import SelfAssessmentForm from './SelfAssessmentForm';
import SelfAssessmentFields from './SelfAssessmentFields';
import { emptySelfAssessment, validAssessmentScore } from '../selfAssessment';
import PracticeQuestionBody from './PracticeQuestionBody';
import './practice-workspace.css';

const PracticeWorkspace = ({
  state,
  assessments,
  reviewQuestionId,
}: {
  state: PracticeState;
  assessments: SelfAssessment[] | undefined;
  reviewQuestionId?: number;
}) => {
  const [navigatorOpen, setNavigatorOpen] = useState(true);
  const [fillReports, setFillReports] = useState(readFillGradingReports);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [answerFilter, setAnswerFilter] = useState<AnswerFilter>('all');
  const [submitOpen, setSubmitOpen] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const paper = usePaperZoom(viewport);
  const jumpAfterClose = useRef<number | null>(null);
  const jumpAfterSubmitCheck = useRef<number | null>(null);
  const {
    examConfig,
    examReview,
    studyMode,
    questions,
    userAnswers,
    flagged,
    answerMode,
    isCorrect,
  } = state;
  const exam = !!examConfig;
  const studying = !exam && studyMode === 'study';
  const feedback = !exam && !examReview && !studying && answerMode !== 'paper';
  const single = feedback && answerMode === 'single';
  const [currentId, setCurrentId] = useState(state.resumeQuestionId ?? questions[0].id);
  const currentIndex = single
    ? Math.max(
        0,
        questions.findIndex(({ id }) => id === currentId),
      )
    : 0;
  const visibleQuestions = single ? questions.slice(currentIndex, currentIndex + 1) : questions;
  const checkedIds = useMemo(() => new Set(state.checkedIds), [state.checkedIds]);
  const title = examReview ? '整卷复盘' : exam ? '模拟机考' : PRACTICE_MODE_LABELS[studyMode];
  const merged = state.practiceScope?.merge;
  const bankNames = useMemo(
    () => new Map(state.banks.map(({ id, name }) => [id, name])),
    [state.banks],
  );
  const bankName = merged ? merged.subject + '合练' : bankNames.get(state.selectedBankId ?? 0);
  const typeScope = describePracticeTypes(state.practiceScope?.questionTypes);
  const typeCounts = useMemo(() => {
    const counts = new Map<PracticeState['questions'][number]['type'], number>();
    if (merged) {
      for (const question of questions)
        counts.set(question.type, (counts.get(question.type) ?? 0) + 1);
    }
    return counts;
  }, [merged, questions]);
  const statuses = useMemo(() => {
    const flaggedIds = new Set(flagged);
    return questions.map<PaperQuestionStatus>((question, index) => {
      const answered = hasExamAnswer(userAnswers[question.id]);
      const graded =
        answered &&
        (examReview || (feedback && checkedIds.has(question.id))) &&
        !needsExamReview(question);
      return {
        id: question.id,
        number: index + 1,
        type: question.type,
        answered,
        marked: flaggedIds.has(question.id),
        verdict: graded ? (isCorrect(question) ? 'correct' : 'incorrect') : undefined,
      };
    });
  }, [questions, userAnswers, flagged, examReview, feedback, checkedIds, isCorrect]);
  const unanswered = statuses.filter((question) => !question.answered);
  const marked = statuses.filter((question) => question.marked);
  const answeredCount = questions.length - unanswered.length;
  const invalidAssessmentIndex = feedback
    ? questions.findIndex((question) => {
        const draft = state.selfAssessmentDrafts[question.id];
        return draft && !validAssessmentScore(draft.score, questionPoints(question.points));
      })
    : -1;
  const remaining =
    String(Math.floor(state.examSeconds / 60)).padStart(2, '0') +
    ':' +
    String(state.examSeconds % 60).padStart(2, '0');

  const { jump, onScroll, onFocusCapture } = usePaperPosition(
    viewport,
    state.attemptKey,
    examReview ? reviewQuestionId : single ? currentId : state.resumeQuestionId,
    examReview,
  );

  const goToQuestion = (id: number) => {
    if (single && id !== currentId) setCurrentId(id);
    else jump(id);
  };

  const advanceAfterCorrect = (id: number, correct: boolean) => {
    const next = questions[currentIndex + 1];
    if (correct && questions[currentIndex].id === id && next) goToQuestion(next.id);
  };
  const autoAdvance = single && state.autoAdvance;
  const leave = () => {
    if (
      studying ||
      (!exam && !answeredCount) ||
      window.confirm(exam ? '结束本次机考并保存当前作答？' : '结束本次练习并保存当前作答？')
    ) {
      state.restart();
    }
  };

  const checkQuestion = (question: PaperQuestionStatus, filter: AnswerFilter) => {
    jumpAfterSubmitCheck.current = question.id;
    setAnswerFilter(filter);
    setNavigatorOpen(true);
    setSubmitOpen(false);
  };
  const navigator = {
    questions: statuses,
    answeredCount,
    markedCount: marked.length,
    studying,
    showVerdicts: feedback || examReview,
    currentId: single ? currentId : undefined,
    filter: answerFilter,
    onFilter: setAnswerFilter,
  };

  return (
    <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
      <section
        aria-label={title}
        className="practice-workspace flex h-full min-h-0 min-w-0 flex-col"
      >
        <header aria-label="试卷工具条" className="practice-toolbar shrink-0 border-b">
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
              <h1 className="shrink-0 text-sm font-bold text-slate-900 dark:text-slate-100">
                {title}
              </h1>
              {bankName && (
                <span title={bankName} className="practice-meta max-w-48 truncate text-sm">
                  {bankName}
                </span>
              )}
              {typeScope && <span className="practice-meta text-xs">{typeScope}</span>}
              {feedback && (
                <span className="practice-type-badge">{ANSWER_MODE_LABELS[answerMode]}</span>
              )}
              <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {studying
                  ? '共 ' + questions.length + ' 题'
                  : '已答 ' + answeredCount + ' / ' + questions.length}
              </span>
              {feedback && (
                <span className="practice-meta text-xs tabular-nums">
                  已检查 {checkedIds.size} 题
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="试卷缩放"
                title="在试卷上使用 Ctrl + 滚轮"
                className="flex h-9 items-center gap-0.5 rounded-lg border border-slate-200 px-0.5 dark:border-slate-700"
              >
                <button
                  type="button"
                  aria-label="缩小试卷"
                  disabled={!paper.canZoomOut}
                  onClick={paper.zoomOut}
                  className="grid size-8 place-items-center rounded-md hover:bg-slate-100 disabled:opacity-35 dark:hover:bg-slate-800"
                >
                  <Minus size={15} />
                </button>
                <button
                  type="button"
                  aria-label={'恢复试卷缩放，当前 ' + paper.zoom + '%'}
                  onClick={paper.resetZoom}
                  className="min-w-12 rounded-md px-1 py-1.5 text-xs font-semibold tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {paper.zoom}%
                </button>
                <button
                  type="button"
                  aria-label="放大试卷"
                  disabled={!paper.canZoomIn}
                  onClick={paper.zoomIn}
                  className="grid size-8 place-items-center rounded-md hover:bg-slate-100 disabled:opacity-35 dark:hover:bg-slate-800"
                >
                  <Plus size={15} />
                </button>
              </div>
              {exam && !examReview && (
                <span
                  role="timer"
                  aria-label="剩余时间"
                  className="rounded-md bg-primary-soft px-2.5 py-1 font-mono text-sm font-bold tabular-nums text-primary dark:bg-blue-950 dark:text-blue-300"
                >
                  {remaining}
                </span>
              )}
              <ActionButton
                size="sm"
                variant="secondary"
                icon={Grid3X3}
                className="practice-desktop-controls"
                aria-expanded={navigatorOpen}
                aria-controls="practice-desktop-navigator"
                onClick={() => setNavigatorOpen((open) => !open)}
              >
                答题卡
              </ActionButton>
              <Dialog.Trigger className="practice-mobile-controls inline-flex h-9 items-center gap-2 rounded-control border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-primary focus-visible:outline-primary dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700">
                <Grid3X3 size={15} aria-hidden="true" />
                题号
              </Dialog.Trigger>
              {examReview ? (
                <ActionButton size="sm" variant="secondary" onClick={state.endExamReview}>
                  返回成绩
                </ActionButton>
              ) : (
                <>
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    icon={ArrowLeft}
                    onClick={exam || studying ? leave : state.pausePractice}
                  >
                    {exam || studying ? '返回题库选择' : '暂存换题库'}
                  </ActionButton>
                  {!studying && (
                    <AlertDialog open={submitOpen} onOpenChange={setSubmitOpen}>
                      <AlertDialogTrigger asChild>
                        <ActionButton size="sm">
                          {exam ? '交卷' : feedback ? '结束练习' : '提交练习'}
                        </ActionButton>
                      </AlertDialogTrigger>
                      <AlertDialogContent
                        className="w-[calc(100%-2rem)]"
                        onCloseAutoFocus={(event) => {
                          if (jumpAfterSubmitCheck.current === null) return;
                          event.preventDefault();
                          goToQuestion(jumpAfterSubmitCheck.current);
                          jumpAfterSubmitCheck.current = null;
                        }}
                      >
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            {exam ? '交卷前检查' : feedback ? '结束本次练习？' : '提交前检查'}
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            {exam
                              ? '检查未答题和待回看题。到时会自动交卷。'
                              : feedback
                                ? '结束后将保存本次作答记录，并显示整卷结果。'
                                : '检查未答题和待回看题，再提交本次练习。'}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <dl className="mt-4 grid grid-cols-3 gap-2">
                          {[
                            ['已答', answeredCount],
                            ['未答', unanswered.length],
                            ['待回看', marked.length],
                          ].map(([label, count]) => (
                            <div
                              key={label}
                              className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-700"
                            >
                              <dt className="text-xs text-slate-600 dark:text-slate-300">
                                {label}
                              </dt>
                              <dd className="mt-1 text-lg font-semibold tabular-nums">{count}</dd>
                            </div>
                          ))}
                        </dl>
                        {(unanswered.length > 0 || marked.length > 0) && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {unanswered.length > 0 && (
                              <ActionButton
                                size="sm"
                                variant="secondary"
                                onClick={() => checkQuestion(unanswered[0], 'unanswered')}
                              >
                                检查未答题
                              </ActionButton>
                            )}
                            {marked.length > 0 && (
                              <ActionButton
                                size="sm"
                                variant="secondary"
                                onClick={() => checkQuestion(marked[0], 'marked')}
                              >
                                检查待回看题
                              </ActionButton>
                            )}
                          </div>
                        )}
                        {invalidAssessmentIndex >= 0 && (
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            className="mt-3"
                            onClick={() => checkQuestion(statuses[invalidAssessmentIndex], 'all')}
                          >
                            修正第 {invalidAssessmentIndex + 1} 题自评分数
                          </ActionButton>
                        )}
                        {!exam && (
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            className="mt-3"
                            onClick={leave}
                          >
                            放弃本次练习
                          </ActionButton>
                        )}
                        <AlertDialogFooter>
                          <AlertDialogCancel>继续答题</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={state.submitPaper}
                            disabled={invalidAssessmentIndex >= 0}
                          >
                            {exam ? '确认交卷' : feedback ? '结束并保存' : '确认提交'}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </>
              )}
            </div>
          </div>
        </header>
        {state.examError && (
          <AlertBanner type="danger" className="m-2 shrink-0">
            {state.examError}
          </AlertBanner>
        )}

        <div className="practice-workspace-body min-h-0 flex-1" data-navigator-open={navigatorOpen}>
          <div
            ref={viewport}
            onScroll={onScroll}
            onFocusCapture={onFocusCapture}
            style={paper.style}
            role="region"
            aria-label={single ? '当前题目' : '整卷题目'}
            tabIndex={0}
            className="relative min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 py-4 outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary [scrollbar-gutter:stable] sm:px-6"
          >
            <div className="practice-paper mx-auto divide-y overflow-hidden rounded-xl border">
              {visibleQuestions.map((question, visibleIndex) => {
                const index = single ? currentIndex : visibleIndex;
                const marked = flagged.includes(question.id);
                const checked = feedback && checkedIds.has(question.id);
                const reveal = examReview || studying || checked;
                const subjective = question.type === 'short' || question.type === 'coding';
                const groupStart =
                  merged && !single && questions[index - 1]?.type !== question.type;
                const sourceBank =
                  merged || state.studyMode === 'review' || state.practiceScope?.wrongQuestionIds
                    ? (bankNames.get(question.bankId) ?? '题库 #' + question.bankId)
                    : undefined;
                const reported = fillReports.some((report) => report.questionId === question.id);
                return (
                  <article
                    key={question.id}
                    id={'practice-question-' + question.id}
                    data-question-id={question.id}
                    tabIndex={-1}
                    aria-label={'第 ' + (index + 1) + ' 题'}
                    className="px-4 py-5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-7 sm:py-6"
                  >
                    {groupStart && (
                      <h2 className="practice-meta mb-4 flex flex-wrap items-baseline gap-x-2 border-b border-slate-200 pb-2.5 text-sm font-semibold dark:border-slate-700">
                        {TYPE_LABELS[question.type]}
                        <span className="text-xs font-normal">
                          {typeCounts.get(question.type)} 题
                        </span>
                      </h2>
                    )}
                    {!examReview && !studying && (
                      <button
                        type="button"
                        aria-pressed={marked}
                        aria-label={'标记第 ' + (index + 1) + ' 题待回看'}
                        className={cn(
                          'float-right ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition hover:bg-slate-100 dark:hover:bg-slate-800',
                          marked ? 'practice-marked-icon font-semibold' : 'practice-meta',
                        )}
                        onClick={() => state.toggleFlag(question.id)}
                      >
                        <Bookmark size={14} className={marked ? 'fill-current' : undefined} />
                        {marked ? '已标记' : '待回看'}
                      </button>
                    )}
                    <PracticeQuestionBody
                      question={question}
                      answer={userAnswers[question.id]}
                      number={index + 1}
                      sourceBank={sourceBank}
                      submitted={reveal}
                      showResult={reveal}
                      onCheck={
                        autoAdvance
                          ? (item, answer) =>
                              advanceAfterCorrect(item.id, state.checkAnswer(item, answer))
                          : feedback
                            ? state.checkAnswer
                            : undefined
                      }
                      automaticFeedback={
                        feedback && usesAutomaticFeedback(answerMode, question.type)
                      }
                      studying={studying}
                      manualReview={needsExamReview(question)}
                      correct={statuses[index].verdict === 'correct'}
                      handleAnswer={
                        autoAdvance
                          ? (id, value) => advanceAfterCorrect(id, state.handleAnswer(id, value))
                          : state.handleAnswer
                      }
                      handleFillAnswer={state.handleFillAnswer}
                      toggleMultipleAnswer={state.toggleMultipleAnswer}
                    />
                    {reveal &&
                      !studying &&
                      question.type === 'fill' &&
                      hasExamAnswer(userAnswers[question.id]) &&
                      !state.isCorrect(question) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            aria-pressed={reported}
                            onClick={() => {
                              try {
                                setFillReports(
                                  setFillGradingReport(
                                    {
                                      questionId: question.id,
                                      bankId: question.bankId,
                                      content: question.content,
                                    },
                                    !reported,
                                  ),
                                );
                              } catch {
                                toast.error('无法保存核查标记');
                              }
                            }}
                          >
                            {reported ? '已标记判分存疑' : '标记判分存疑'}
                          </ActionButton>
                          {reported && (
                            <span className="practice-meta text-xs">
                              回到首页可补录可接受答案。
                            </span>
                          )}
                        </div>
                      )}
                    {checked && subjective && !!question.answer.trim() && (
                      <div className="mt-4 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                        <SelfAssessmentFields
                          type={question.type}
                          rubric={question.rubric}
                          points={questionPoints(question.points)}
                          value={state.selfAssessmentDrafts[question.id] ?? emptySelfAssessment}
                          onChange={(value) => state.setSelfAssessmentDraft(question.id, value)}
                          draft
                        />
                      </div>
                    )}
                    {single && (
                      <nav
                        aria-label="单题导航"
                        className="practice-single-nav mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4"
                      >
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          icon={ArrowLeft}
                          disabled={index === 0}
                          onClick={() => goToQuestion(questions[index - 1].id)}
                        >
                          上一题
                        </ActionButton>
                        <span className="practice-meta text-sm tabular-nums">
                          第 {index + 1} / {questions.length} 题
                        </span>
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          icon={ArrowRight}
                          disabled={index + 1 === questions.length}
                          onClick={() => goToQuestion(questions[index + 1].id)}
                        >
                          下一题
                        </ActionButton>
                      </nav>
                    )}
                    {state.attemptKey &&
                      examReview &&
                      assessments &&
                      subjective &&
                      hasExamAnswer(userAnswers[question.id]) && (
                        <div className="mt-4">
                          <SelfAssessmentForm
                            attemptKey={state.attemptKey}
                            questionId={question.id}
                            points={questionPoints(question.points)}
                            type={question.type}
                            rubric={question.rubric}
                            saved={assessments.find((row) => row.questionId === question.id)}
                          />
                        </div>
                      )}
                  </article>
                );
              })}
            </div>
          </div>
          <aside
            id="practice-desktop-navigator"
            aria-label="答题卡"
            className="practice-desktop-navigator min-h-0 flex-col border-l"
          >
            <h2 className="practice-navigator-heading shrink-0 border-b px-4 py-3 text-base font-semibold">
              答题卡
            </h2>
            <div className="min-h-0 overflow-y-auto overscroll-contain p-3.5">
              <AnswerNavigator {...navigator} onJump={goToQuestion} />
            </div>
          </aside>
        </div>
      </section>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-slate-950/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="practice-drawer fixed inset-y-0 right-0 z-[61] flex w-[min(20rem,90vw)] flex-col border-l shadow-xl outline-none"
          onCloseAutoFocus={(event) => {
            if (jumpAfterClose.current === null) return;
            event.preventDefault();
            goToQuestion(jumpAfterClose.current);
            jumpAfterClose.current = null;
          }}
        >
          <div className="practice-navigator-heading flex items-center justify-between border-b px-4 py-3">
            <Dialog.Title className="text-base font-bold">答题卡</Dialog.Title>
            <Dialog.Close
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="关闭答题卡"
            >
              <X size={18} />
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
            <AnswerNavigator
              {...navigator}
              onJump={(id) => {
                jumpAfterClose.current = id;
                setMobileOpen(false);
              }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default PracticeWorkspace;
