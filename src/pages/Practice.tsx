import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSelfAssessments } from '../api';
import { formatPoints, questionPoints } from '../lib/practiceHelpers';
import { Link, useLocation } from 'react-router-dom';
import { Play, RotateCcw, Trophy } from 'lucide-react';
import { ActionButton, AlertBanner, ResultSummary } from '../components/ui';
import BankSelector from '../features/practice/components/BankSelector';
import PracticeReviewList, {
  type ReviewFilter,
} from '../features/practice/components/PracticeReviewList';
import PracticeWorkspace from '../features/practice/components/PracticeWorkspace';
import {
  hasExamAnswer,
  needsExamReview,
  usePractice,
} from '../features/practice/hooks/usePractice';

const pagePadding = 'h-full overflow-auto px-6 py-7 [scrollbar-gutter:stable] lg:px-9 lg:py-8';

const Practice = () => {
  const state = usePractice();
  const location = useLocation();
  const [reviewNavigation, setReviewNavigation] = useState<{
    attemptKey?: string;
    filter: ReviewFilter;
    questionId?: number;
  }>({ filter: 'all' });
  const activeReview =
    reviewNavigation.attemptKey === state.attemptKey
      ? reviewNavigation
      : { attemptKey: state.attemptKey, filter: 'all' as const };
  const openReview = (questionId?: number) => {
    setReviewNavigation({ ...activeReview, questionId });
    state.beginExamReview();
  };
  const practiceRequest = location.state as {
    reviewIds?: number[];
    reviewSubject?: string;
    fromTodayReview?: boolean;
    returnToMarks?: boolean;
    wrongQuestionIds?: number[];
    wrongBankId?: number | null;
    wrongLimit?: number;
    resumeAttemptKey?: string;
    returnToReviewSuggestions?: string;
  } | null;
  const reviewReturnSearch = practiceRequest?.returnToReviewSuggestions;
  const returnToReviewSuggestions =
    typeof reviewReturnSearch === 'string' && !state.pendingAttempt ? (
      <Link
        to={{ pathname: '/practice-stats', search: reviewReturnSearch }}
        state={{ openReviewSuggestions: true }}
        className="inline-flex items-center rounded-control px-3 py-2 text-sm font-semibold text-primary hover:bg-primary-soft"
      >
        返回 AI 复习清单
      </Link>
    ) : null;
  const loadedRequest = useRef<string>();
  const { startPractice, startReview, resumePractice } = state;
  useEffect(() => {
    if (
      !practiceRequest ||
      state.practicing ||
      state.pendingAttempt ||
      loadedRequest.current === location.key
    )
      return;
    if (practiceRequest.resumeAttemptKey) {
      loadedRequest.current = location.key;
      resumePractice(practiceRequest.resumeAttemptKey);
      return;
    }
    if (practiceRequest.reviewIds?.length) {
      loadedRequest.current = location.key;
      void startReview(practiceRequest.reviewIds, practiceRequest.reviewSubject);
      return;
    }
    const limit = practiceRequest.wrongLimit;
    if (!limit || !Number.isSafeInteger(limit) || limit < 1) return;
    loadedRequest.current = location.key;
    void startPractice(
      practiceRequest.wrongBankId ?? null,
      'wrong',
      limit,
      practiceRequest.wrongQuestionIds
        ? { wrongQuestionIds: practiceRequest.wrongQuestionIds }
        : undefined,
    );
  }, [
    practiceRequest,
    state.practicing,
    state.pendingAttempt,
    location.key,
    startPractice,
    startReview,
    resumePractice,
  ]);
  const { practiceResult, practicing, examConfig, examReview } = state;
  const exam = !!examConfig;
  const selfAssessments = useQuery({
    queryKey: ['self-assessments', state.attemptKey],
    queryFn: () => getSelfAssessments(state.attemptKey!),
    enabled: !!practiceResult && !!state.attemptKey && !state.pendingAttempt,
  });
  const assessments = selfAssessments.isSuccess ? (selfAssessments.data ?? []) : undefined;
  const reviewIds = [
    ...new Set([
      ...state.reviewIds,
      ...(assessments ?? [])
        .filter(
          (row) =>
            row.score != null &&
            row.score <
              questionPoints(
                state.questions.find((question) => question.id === row.questionId)?.points,
              ),
        )
        .map((row) => row.questionId),
    ]),
  ];

  const logNotice = state.savingLog ? (
    <p role="status" className="mb-3 text-sm text-slate-500">
      正在保存答题日志…
    </p>
  ) : state.historyError ? (
    <AlertBanner type="danger" className="mb-3">
      <div className="flex flex-wrap items-center gap-3">
        答题日志保存失败。
        <ActionButton size="sm" variant="secondary" onClick={state.retryLog}>
          重新保存
        </ActionButton>
      </div>
    </AlertBanner>
  ) : null;

  if (practiceResult && !examReview) {
    const { total, correct, wrong, review = 0, unanswered = 0 } = practiceResult;
    const scores = state.questions.reduce(
      (result, question) => {
        const points = questionPoints(question.points);
        const provided = hasExamAnswer(state.userAnswers[question.id]);
        result.total += points;
        if (!provided) return result;
        const self = assessments?.find((row) => row.questionId === question.id);
        if (self?.score != null) result.earned += self.score;
        else if (needsExamReview(question)) result.pending++;
        else if (state.isCorrect(question)) result.earned += points;
        return result;
      },
      { total: 0, earned: 0, pending: 0 },
    );
    return (
      <div className={pagePadding}>
        {logNotice}
        {selfAssessments.isError && (
          <AlertBanner type="danger" className="mb-3">
            读取自评失败。
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => void selfAssessments.refetch()}
            >
              重试
            </ActionButton>
          </AlertBanner>
        )}
        {state.examError && (
          <AlertBanner type="danger" className="mb-3">
            {state.examError}
          </AlertBanner>
        )}
        <div className="mx-auto grid max-w-6xl items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <ResultSummary
            title={exam ? '已交卷' : '练习完成'}
            subtitle={total > review ? '显示客观题正确率' : '可在整卷复盘记录主观题得分'}
            icon={Trophy}
            score={total > review ? practiceResult.accuracy : undefined}
            stats={[
              { label: '总题数', value: total, className: 'bg-blue-50 text-gray-900' },
              { label: '正确', value: correct, className: 'bg-green-50 text-green-700' },
              { label: '未得分', value: wrong, className: 'bg-red-50 text-red-700' },
              { label: '漏答', value: unanswered, className: 'bg-gray-50 text-gray-700' },
              ...(scores.pending
                ? [
                    {
                      label: '待评题数',
                      value: scores.pending,
                      className: 'bg-gray-50 text-gray-700',
                    },
                  ]
                : []),
              ...(!exam && assessments?.length
                ? [
                    {
                      label: '已有自评',
                      value: assessments.length,
                      className: 'bg-blue-50 text-blue-800',
                    },
                  ]
                : []),
              ...(exam && assessments
                ? [
                    {
                      label: scores.pending ? '目前得分' : '整卷得分',
                      value: formatPoints(scores.earned) + ' / ' + formatPoints(scores.total),
                      className: 'bg-blue-50 text-blue-800',
                    },
                  ]
                : []),
            ]}
            actions={
              <>
                {returnToReviewSuggestions}
                {(practiceRequest?.returnToMarks || practiceRequest?.wrongQuestionIds) &&
                  !state.pendingAttempt && (
                    <Link
                      to={practiceRequest.returnToMarks ? '/marked' : '/wrong-book'}
                      className="inline-flex items-center rounded-xl px-3 text-sm font-semibold text-primary"
                    >
                      {practiceRequest.returnToMarks ? '返回标记本' : '返回错题本'}
                    </Link>
                  )}
                {practiceRequest?.fromTodayReview && !state.pendingAttempt && (
                  <Link
                    to="/dashboard"
                    className="inline-flex items-center rounded-xl px-3 text-sm font-semibold text-primary"
                  >
                    返回今日复习
                  </Link>
                )}
                <ActionButton
                  variant="secondary"
                  icon={RotateCcw}
                  onClick={state.restart}
                  disabled={!!state.pendingAttempt}
                >
                  重新选择
                </ActionButton>
                {!exam && state.studyMode !== 'review' && (
                  <ActionButton
                    variant="secondary"
                    icon={Play}
                    onClick={() => void state.repeatPractice()}
                    disabled={!!state.pendingAttempt}
                  >
                    再练一次
                  </ActionButton>
                )}
                {practiceResult.bankId !== null && !state.pendingAttempt && (
                  <Link
                    to={'/practice-history/' + practiceResult.bankId}
                    className="inline-flex items-center rounded-xl px-3 text-sm font-semibold text-primary"
                  >
                    答题日志
                  </Link>
                )}
                {reviewIds.length > 0 && (
                  <ActionButton
                    variant="secondary"
                    onClick={() => void state.startReview(reviewIds)}
                    disabled={state.loading || !!state.pendingAttempt}
                  >
                    生成复习卷（{reviewIds.length} 题）
                  </ActionButton>
                )}
                <ActionButton
                  variant="secondary"
                  className="xl:hidden"
                  onClick={() => document.getElementById('practice-review-active-filter')?.focus()}
                >
                  筛选题目
                </ActionButton>
                <ActionButton onClick={() => openReview()}>查看整卷</ActionButton>
              </>
            }
          />
          <PracticeReviewList
            state={state}
            assessments={assessments}
            filter={activeReview.filter}
            onFilter={(filter) =>
              setReviewNavigation({ ...activeReview, filter, questionId: undefined })
            }
            lastQuestionId={activeReview.questionId}
            onJump={openReview}
          />
        </div>
      </div>
    );
  }

  if (practicing && state.questions.length) {
    return (
      <PracticeWorkspace
        key={state.attemptKey}
        state={state}
        assessments={assessments}
        reviewQuestionId={activeReview.questionId}
      />
    );
  }

  return (
    <div className={pagePadding}>
      {logNotice}
      <BankSelector
        headerAction={returnToReviewSuggestions}
        banks={state.banks}
        selectedBankId={state.selectedBankId}
        loading={state.loading || !!state.pendingAttempt}
        onSelect={state.setSelectedBankId}
        onStart={(bankId, mode, scope) => void state.startPractice(bankId, mode, undefined, scope)}
        answerMode={state.answerModePreference}
        onAnswerModeChange={state.selectAnswerMode}
        autoAdvance={state.autoAdvance}
        onAutoAdvanceChange={state.selectAutoAdvance}
        onStartExam={state.startExam}
        parkedDrafts={state.parkedDrafts}
        onResume={state.resumePractice}
        onDiscard={state.discardParkedPractice}
        examError={state.examError}
      />
    </div>
  );
};

export default Practice;
