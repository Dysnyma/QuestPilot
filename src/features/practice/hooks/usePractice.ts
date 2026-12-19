import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import api, { getReviewQuestions } from '../../../api';
import type { PaginatedResult, PracticeAttemptInput, PracticeAttemptStatus } from '../../../api';
import {
  hasExamAnswer,
  isFillAnswerCorrect,
  normalizeFillAnswer,
  questionPoints,
  shuffleArray,
  shuffleQuestionOptions,
} from '../../../lib/practiceHelpers';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { fillAnswerVariants } from '../../../lib/fillBlank';
import { assessmentRecord, type SelfAssessmentDraft } from '../selfAssessment';
import { useQuestionBanks } from '../../../contexts/QuestionBankContext';
import type {
  PracticeAnswerMap,
  PracticeAnswerValue,
  PracticeQuestion,
  PracticeResultView,
} from '../../../types/viewModels';

import {
  forgetPracticeQuestion,
  flushPracticeDraft,
  getResumeQuestion,
  newClock,
  PENDING_ATTEMPT_KEY,
  readPendingPracticeAttempt,
  readPracticeDrafts,
  schedulePracticeDraft,
  writePracticeDrafts,
  type PracticeDraft,
  type PracticeDraftState,
  type PracticeScope,
  PRACTICE_QUESTION_TYPES,
  readAnswerModePreference,
  readAutoAdvancePreference,
  rememberAnswerMode,
  rememberAutoAdvance,
  usesAutomaticFeedback,
  type AnswerMode,
  type AnswerTimes,
  type AttemptClock,
  type ExamConfig,
  type StudyMode,
} from '../practiceDraft';

export type { ExamConfig, StudyMode } from '../practiceDraft';
export { hasExamAnswer } from '../../../lib/practiceHelpers';

function objectiveCorrect(question: PracticeQuestion, answer: PracticeAnswerValue | undefined) {
  if (question.type === 'multiple') {
    const correct = question.answer.split('|').sort();
    const actual = Array.isArray(answer) ? [...answer].sort() : [];
    return JSON.stringify(correct) === JSON.stringify(actual);
  }
  if (question.type === 'fill') return isFillAnswerCorrect(question, answer);
  return answer === question.answer;
}

export function needsExamReview(question: PracticeQuestion) {
  return question.type === 'short' || question.type === 'coding' || !question.answer.trim();
}

async function loadPages<T>(getPage: (page: number) => Promise<PaginatedResult<T>>) {
  const first = await getPage(1);
  const pages = await Promise.all(
    Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, index) => getPage(index + 2)),
  );
  return [first, ...pages].flatMap((page) => page.data);
}

const loadBank = (bankId: number) =>
  loadPages((page) => api.question.getByBankId(bankId, { page, pageSize: 1000 }));

export const usePractice = () => {
  const { banks, fetchBanks: refreshBanks } = useQuestionBanks();
  const queryClient = useQueryClient();

  const [storedDrafts] = useState(readPracticeDrafts);
  const draft = storedDrafts.active;
  const [parkedDrafts, setParkedDrafts] = useState(storedDrafts.parked);
  const [resumePosition, setResumePosition] = useState(() =>
    draft ? { key: draft.clock.attemptKey, id: getResumeQuestion(draft) } : undefined,
  );
  const [clock, setClock] = useState<AttemptClock | null>(draft?.clock ?? null);
  const [answerTimes, setAnswerTimes] = useState<AnswerTimes>(draft?.answerTimes ?? {});
  const [pendingAttempt, setPendingAttempt] = useState(readPendingPracticeAttempt);
  const [savingLog, setSavingLog] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [examConfig, setExamConfig] = useState<ExamConfig | null>(draft?.config ?? null);
  const [examDeadline, setExamDeadline] = useState<number | null>(draft?.deadline ?? null);
  const [examSeconds, setExamSeconds] = useState(0);
  const [examReview, setExamReview] = useState(false);
  const [flagged, setFlagged] = useState<number[]>(draft?.flagged ?? []);
  const [examError, setExamError] = useState('');
  const examFinished = useRef(false);
  const [selectedBankId, setSelectedBankId] = useState<number | null>(draft?.bankId ?? null);
  const [questions, setQuestions] = useState<PracticeQuestion[]>(draft?.questions ?? []);
  const [studyMode, setStudyMode] = useState<StudyMode>(draft?.mode ?? 'ordered');
  const [answerModePreference, setAnswerModePreference] = useState(readAnswerModePreference);
  const [autoAdvance, setAutoAdvance] = useState(readAutoAdvancePreference);
  const [answerMode, setAnswerMode] = useState<AnswerMode>(draft?.answerMode ?? 'paper');
  const [checkedIds, setCheckedIds] = useState<number[]>(draft?.checkedIds ?? []);
  const [selfAssessmentDrafts, setSelfAssessmentDrafts] = useState<
    Record<number, SelfAssessmentDraft>
  >(draft?.selfAssessmentDrafts ?? {});
  const [wrongLimit, setWrongLimit] = useState(draft?.wrongLimit);
  const [practiceScope, setPracticeScope] = useState(draft?.scope);
  const [userAnswers, setUserAnswers] = useState<PracticeAnswerMap>(draft?.userAnswers ?? {});
  const [loading, setLoading] = useState(false);
  const [practicing, setPracticing] = useState(!!draft);
  const [practiceResult, setPracticeResult] = useState<PracticeResultView | null>(null);

  useEffect(() => {
    refreshBanks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startPractice = async (
    bankId: number | null = selectedBankId,
    mode: StudyMode = studyMode,
    limit: number | undefined = wrongLimit,
    scope?: PracticeScope,
  ) => {
    const mergedBanks = scope?.merge?.bankIds;
    if ((!bankId && !mergedBanks?.length && mode !== 'wrong') || loading || pendingAttempt) return;
    setLoading(true);
    setExamError('');
    try {
      const loadQuestions = async (id: number | null) => {
        if (mode !== 'wrong') return loadBank(id!);
        if (limit && !scope?.wrongQuestionIds) return api.wrongBook.getRandomQuestions(id, limit);
        const entries = await loadPages((page) =>
          api.wrongBook.getItems(id, { page, pageSize: 1000 }),
        );
        const selected = scope?.wrongQuestionIds && new Set(scope.wrongQuestionIds);
        const matches = selected
          ? entries.filter((entry) => selected.has(entry.questionId))
          : entries;
        return matches.map((entry) => entry.question);
      };
      const loaded = mergedBanks
        ? (await Promise.all(mergedBanks.map(loadQuestions))).flat()
        : await loadQuestions(bankId);
      if (!loaded.length)
        throw new Error(
          scope?.wrongQuestionIds
            ? '筛选范围内已没有错题，请返回错题本重新选择。'
            : mode === 'wrong'
              ? '所选题库暂无错题'
              : '所选题库暂无题目',
        );
      const types = scope?.questionTypes;
      const data = types ? loaded.filter((question) => types.includes(question.type)) : loaded;
      if (!data.length) throw new Error('所选题库没有符合题型筛选的题目，请调整题型。');
      const shuffled = mode === 'random' || (mode === 'wrong' && !!limit);
      const records = shuffled
        ? shuffleArray(data)
            .slice(0, mode === 'wrong' ? limit : undefined)
            .map((question) =>
              (question.type === 'single' || question.type === 'multiple') && question.options
                ? shuffleQuestionOptions(question)
                : question,
            )
        : data.sort((a, b) => a.id - b.id);
      if (mergedBanks) {
        records.sort((a, b) => {
          const byType =
            PRACTICE_QUESTION_TYPES.indexOf(a.type) - PRACTICE_QUESTION_TYPES.indexOf(b.type);
          return (
            byType || (shuffled ? 0 : mergedBanks.indexOf(a.bankId) - mergedBanks.indexOf(b.bankId))
          );
        });
      }
      setPracticeScope(scope);
      setWrongLimit(mode === 'wrong' ? limit : undefined);
      setQuestions(records);
      setClock(mode === 'study' ? null : newClock());
      setAnswerTimes({});
      setStudyMode(mode);
      setAnswerMode(mode === 'study' ? 'paper' : answerModePreference);
      setCheckedIds([]);
      setSelfAssessmentDrafts({});
      setExamConfig(null);
      setExamDeadline(null);
      setExamReview(false);
      examFinished.current = false;
      setUserAnswers({});
      setFlagged([]);
      setPracticing(true);
      setPracticeResult(null);
      setSelectedBankId(bankId);
    } catch (error) {
      setExamError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  const startReview = async (ids: number[], subject?: string) => {
    if (loading || pendingAttempt || !ids.length) return;
    setLoading(true);
    setExamError('');
    try {
      const selected = [...new Set(ids)];
      const records =
        subject === undefined
          ? (await Promise.all(selected.map(api.question.getById))).filter(
              (question): question is PracticeQuestion => question !== null,
            )
          : (
              await Promise.all(
                Array.from({ length: Math.ceil(selected.length / 100) }, (_, i) =>
                  getReviewQuestions(subject, selected.slice(i * 100, (i + 1) * 100)),
                ),
              )
            ).flat();
      if (subject !== undefined && records.length !== selected.length) {
        throw new Error('所选题目已移动或删除，请返回学习统计重新预览复习建议。');
      }
      if (!records.length) throw new Error('所选题目已移除');
      setSelectedBankId(
        records.every((question) => question.bankId === records[0].bankId)
          ? records[0].bankId
          : null,
      );
      setQuestions(records);
      setClock(newClock());
      setAnswerTimes({});
      setStudyMode('review');
      setPracticeScope(undefined);
      setAnswerMode(answerModePreference);
      setCheckedIds([]);
      setSelfAssessmentDrafts({});
      setExamConfig(null);
      setExamDeadline(null);
      setExamReview(false);
      examFinished.current = false;
      setUserAnswers({});
      setFlagged([]);
      setPracticing(true);
      setPracticeResult(null);
    } catch (error) {
      setExamError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  const startExam = async (config: ExamConfig) => {
    if (loading || pendingAttempt || !config.bankIds.length) return;
    setLoading(true);
    setExamError('');
    try {
      const records = (await Promise.all(config.bankIds.map(loadBank))).flat();
      if (!records.length) throw new Error('所选题库没有题目');
      if (config.count && config.count > records.length) {
        throw new Error(`所选题库只有 ${records.length} 题，请调整抽题数量`);
      }
      const originalOrder = config.bankIds.length === 1 && !config.count;
      const selected = config.quotas?.length
        ? config.quotas.flatMap((quota) => {
            const candidates = records.filter((row) => row.type === quota.kind);
            if (candidates.length < quota.count) {
              throw new Error(
                TYPE_LABELS[quota.kind] +
                  '需要 ' +
                  quota.count +
                  ' 题，所选题库只有 ' +
                  candidates.length +
                  ' 题',
              );
            }
            return shuffleArray(candidates)
              .slice(0, quota.count)
              .map((row) => ({ ...row, points: quota.points }));
          })
        : null;
      setQuestions(
        selected ??
          (originalOrder
            ? records.sort((a, b) => a.id - b.id)
            : shuffleArray(records).slice(0, config.count ?? records.length)),
      );
      examFinished.current = false;
      setSelectedBankId(config.bankIds.length === 1 ? config.bankIds[0] : null);
      setUserAnswers({});
      setFlagged([]);
      setExamReview(false);
      setPracticeResult(null);
      setStudyMode('ordered');
      setPracticeScope(undefined);
      setAnswerMode('paper');
      setCheckedIds([]);
      setSelfAssessmentDrafts({});
      setExamConfig(config);
      const now = Date.now();
      setClock(newClock(now));
      setAnswerTimes({});
      setExamSeconds(config.minutes * 60);
      setExamDeadline(now + config.minutes * 60_000);
      setPracticing(true);
    } catch (error) {
      setExamError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  const activeDraft = useMemo<PracticeDraft | null>(
    () =>
      clock && practicing && !practiceResult
        ? {
            config: examConfig,
            deadline: examDeadline,
            mode: studyMode,
            answerMode,
            checkedIds,
            selfAssessmentDrafts,
            wrongLimit,
            scope: practiceScope,
            bankId: selectedBankId,
            clock,
            answerTimes,
            questions,
            userAnswers,
            flagged,
          }
        : null,
    [
      clock,
      practicing,
      practiceResult,
      examConfig,
      examDeadline,
      studyMode,
      answerMode,
      checkedIds,
      selfAssessmentDrafts,
      wrongLimit,
      practiceScope,
      selectedBankId,
      answerTimes,
      questions,
      userAnswers,
      flagged,
    ],
  );

  const lastDraftState = useRef<PracticeDraftState>();
  useLayoutEffect(() => {
    const next = { active: activeDraft, parked: parkedDrafts };
    const previous = lastDraftState.current;
    lastDraftState.current = next;
    schedulePracticeDraft(next);
    if (
      activeDraft &&
      previous?.active?.clock.attemptKey === activeDraft.clock.attemptKey &&
      previous.parked === parkedDrafts
    )
      return;
    flushPracticeDraft();
  }, [activeDraft, parkedDrafts]);

  useLayoutEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flushPracticeDraft();
    };
    window.addEventListener('pagehide', flushPracticeDraft);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('pagehide', flushPracticeDraft);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      flushPracticeDraft();
    };
  }, []);

  const pausePractice = () => {
    if (!activeDraft || activeDraft.config || pendingAttempt) return;
    const parked = [{ ...activeDraft, pausedAt: Date.now() }, ...parkedDrafts];
    try {
      writePracticeDrafts({ active: null, parked });
    } catch {
      setExamError('暂存失败，当前练习仍然打开。请检查可用存储空间后重试。');
      return;
    }
    setParkedDrafts(parked);
    setExamError('');
    setPracticing(false);
    setClock(null);
  };

  const discardParkedPractice = (key: string) => {
    const parked = parkedDrafts.filter((entry) => entry.clock.attemptKey !== key);
    if (parked.length === parkedDrafts.length) return;
    writePracticeDrafts({ active: activeDraft, parked });
    setParkedDrafts(parked);
    forgetPracticeQuestion(key);
  };

  const resumePractice = (key: string) => {
    if (activeDraft || loading || pendingAttempt) return;
    const saved = parkedDrafts.find((entry) => entry.clock.attemptKey === key);
    if (!saved || saved.pausedAt === undefined) return;
    const resumed = {
      ...saved,
      pausedAt: undefined,
      clock: {
        ...saved.clock,
        pausedMs: (saved.clock.pausedMs ?? 0) + Math.max(0, Date.now() - saved.pausedAt),
      },
    };
    const parked = parkedDrafts.filter((entry) => entry !== saved);
    try {
      writePracticeDrafts({ active: resumed, parked });
    } catch {
      setExamError('恢复失败，暂存草稿仍已保留。');
      return;
    }
    setParkedDrafts(parked);
    setResumePosition({ key, id: getResumeQuestion(saved) });
    setClock(resumed.clock);
    setAnswerTimes(saved.answerTimes);
    setExamConfig(null);
    setExamDeadline(null);
    setExamReview(false);
    setFlagged(saved.flagged);
    setExamError('');
    examFinished.current = false;
    setSelectedBankId(saved.bankId);
    setQuestions(saved.questions);
    setStudyMode(saved.mode);
    setAnswerMode(saved.answerMode);
    setCheckedIds(saved.checkedIds);
    setSelfAssessmentDrafts(saved.selfAssessmentDrafts);
    setWrongLimit(saved.wrongLimit);
    setPracticeScope(saved.scope);
    setUserAnswers(saved.userAnswers);
    setPracticeResult(null);
    setPracticing(true);
  };

  const saveLog = useCallback(
    async (attempt: PracticeAttemptInput) => {
      setSavingLog(true);
      setHistoryError(false);
      setPendingAttempt(attempt);
      try {
        try {
          localStorage.setItem(PENDING_ATTEMPT_KEY, JSON.stringify(attempt));
        } catch {
          /* SQLite can still save. */
        }
        await api.practice.saveAttempt(attempt);
        forgetPracticeQuestion(attempt.attemptKey);
        if (attempt.selfAssessments?.length) {
          queryClient.setQueryData(
            ['self-assessments', attempt.attemptKey],
            attempt.selfAssessments,
          );
        }
        void queryClient.invalidateQueries({ queryKey: ['practice-history'] });
        void queryClient.invalidateQueries({ queryKey: ['practice-analytics'] });
        void queryClient.invalidateQueries({ queryKey: ['wrongBook'] });
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        setPendingAttempt(null);
        try {
          localStorage.removeItem(PENDING_ATTEMPT_KEY);
        } catch {
          /* Retries are idempotent. */
        }
      } catch {
        setHistoryError(true);
      } finally {
        setSavingLog(false);
      }
    },
    [queryClient],
  );

  useEffect(() => {
    const pending = readPendingPracticeAttempt();
    if (pending) void saveLog(pending);
  }, [saveLog]);

  const markAnswer = useCallback((questionId: number, nonEmpty: boolean) => {
    const time = new Date().toISOString();
    setAnswerTimes((previous) => {
      const first = previous[questionId]?.first;
      if (!first && !nonEmpty) return previous;
      return { ...previous, [questionId]: { first: first ?? time, last: time } };
    });
  }, []);

  const answersLocked = !!practiceResult || studyMode === 'study';

  const markChecked = useCallback((questionId: number) => {
    setCheckedIds((ids) => (ids.includes(questionId) ? ids : [...ids, questionId]));
  }, []);

  const checkAnswer = useCallback(
    (question: PracticeQuestion, answer: PracticeAnswerValue | undefined) => {
      if (
        answersLocked ||
        examConfig ||
        answerMode === 'paper' ||
        checkedIds.includes(question.id) ||
        !hasExamAnswer(answer)
      ) {
        return false;
      }
      markChecked(question.id);
      return !needsExamReview(question) && objectiveCorrect(question, answer);
    },
    [answerMode, answersLocked, checkedIds, examConfig, markChecked],
  );

  const handleAnswer = useCallback(
    (questionId: number, answer: string) => {
      if (
        answersLocked ||
        checkedIds.includes(questionId) ||
        (examDeadline !== null && Date.now() >= examDeadline)
      )
        return false;
      const hasAnswer = !!answer.trim();
      markAnswer(questionId, hasAnswer);
      setUserAnswers((previous) => ({ ...previous, [questionId]: answer }));
      if (hasAnswer && !examConfig && answerMode !== 'paper') {
        const question = questions.find(({ id }) => id === questionId);
        if (question && usesAutomaticFeedback(answerMode, question.type)) {
          markChecked(questionId);
          return !needsExamReview(question) && objectiveCorrect(question, answer);
        }
      }
      return false;
    },
    [
      answerMode,
      answersLocked,
      checkedIds,
      examConfig,
      examDeadline,
      markAnswer,
      markChecked,
      questions,
    ],
  );

  const handleFillAnswer = useCallback(
    (questionId: number, blankCount: number, index: number, value: string) => {
      if (
        answersLocked ||
        checkedIds.includes(questionId) ||
        (examDeadline !== null && Date.now() >= examDeadline)
      )
        return;
      markAnswer(questionId, !!value.trim());
      setUserAnswers((previous) => {
        const current = normalizeFillAnswer(previous[questionId], blankCount);
        current[index] = value;
        return { ...previous, [questionId]: current };
      });
    },
    [answersLocked, checkedIds, examDeadline, markAnswer],
  );

  const toggleMultipleAnswer = useCallback(
    (questionId: number, option: string) => {
      if (
        answersLocked ||
        checkedIds.includes(questionId) ||
        (examDeadline !== null && Date.now() >= examDeadline)
      )
        return;
      markAnswer(questionId, true);
      setUserAnswers((previous) => {
        const stored = previous[questionId];
        const current = Array.isArray(stored) ? stored : [];
        const updated = current.includes(option)
          ? current.filter((id) => id !== option)
          : [...current, option].sort();
        return { ...previous, [questionId]: updated };
      });
    },
    [answersLocked, checkedIds, examDeadline, markAnswer],
  );

  const finishPractice = useCallback(
    async (status: PracticeAttemptStatus) => {
      if (examFinished.current || !clock) return;
      examFinished.current = true;
      setExamDeadline(null);
      const finish = Math.max(
        clock.startedAt,
        status === 'timed_out' && examDeadline ? examDeadline : Date.now(),
      );
      let correct = 0;
      let review = 0;
      let unanswered = 0;
      const detail: PracticeAttemptInput['questions'] = questions.map((question, index) => {
        const answer = userAnswers[question.id];
        const provided = hasExamAnswer(answer);
        const manual = needsExamReview(question);
        const judged =
          manual || (!provided && status === 'abandoned')
            ? null
            : provided && objectiveCorrect(question, answer);
        if (!provided) unanswered++;
        if (manual) review++;
        if (judged) correct++;
        return {
          bankId: question.bankId,
          questionId: question.id,
          position: index + 1,
          snapshot: {
            type: question.type,
            content: question.content,
            options: question.options,
            answer: question.answer,
            analysis: question.analysis,
            flagged: flagged.includes(question.id),
            points: questionPoints(question.points),
            code: question.code,
            rubric: question.rubric,
            fillAnswers: question.type === 'fill' ? fillAnswerVariants(question) : undefined,
          },
          answer: provided ? answer : null,
          outcome: !provided ? 'unanswered' : manual ? 'review' : judged ? 'correct' : 'incorrect',
          isCorrect: judged,
          firstAnswerAt: answerTimes[question.id]?.first ?? null,
          lastAnswerAt: answerTimes[question.id]?.last ?? null,
        };
      });
      const selfAssessments = examConfig
        ? []
        : questions.flatMap((question) => {
            const draft = selfAssessmentDrafts[question.id];
            if (
              !draft ||
              !checkedIds.includes(question.id) ||
              (question.type !== 'short' && question.type !== 'coding') ||
              !question.answer.trim() ||
              !hasExamAnswer(userAnswers[question.id])
            )
              return [];
            const record = assessmentRecord(question.id, draft, questionPoints(question.points));
            return record.score != null || record.note || record.checkedPoints?.length
              ? [record]
              : [];
          });
      const timestamp = new Date(finish).toISOString();
      const attempt: PracticeAttemptInput = {
        attemptKey: clock.attemptKey,
        mode: examConfig ? 'exam' : studyMode === 'study' ? 'ordered' : studyMode,
        status,
        startedAt: new Date(clock.startedAt).toISOString(),
        finishedAt: timestamp,
        durationMs: Math.max(0, finish - clock.startedAt - (clock.pausedMs ?? 0)),
        questions: detail,
        ...(selfAssessments.length ? { selfAssessments } : {}),
      };
      const saving = saveLog(attempt);
      if (status === 'abandoned') {
        setPracticing(false);
        setClock(null);
        setQuestions([]);
        setUserAnswers({});
        setAnswerTimes({});
        setExamConfig(null);
      } else {
        const graded = questions.length - review;
        const result: PracticeResultView = {
          total: questions.length,
          correct,
          wrong: graded - correct,
          accuracy: graded ? Math.round((correct / graded) * 100) : 0,
          bankId: selectedBankId,
          timestamp,
          review,
          unanswered,
        };
        setPracticeResult(result);
      }
      await saving;
    },
    [
      clock,
      examDeadline,
      examConfig,
      studyMode,
      questions,
      userAnswers,
      answerTimes,
      checkedIds,
      selfAssessmentDrafts,
      flagged,
      selectedBankId,
      saveLog,
    ],
  );

  useEffect(() => {
    if (!examDeadline) return;
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((examDeadline - Date.now()) / 1000));
      setExamSeconds(remaining);
      if (!remaining) void finishPractice('timed_out');
    };
    updateTimer();
    const timer = window.setInterval(updateTimer, 250);
    document.addEventListener('visibilitychange', updateTimer);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateTimer);
    };
  }, [examDeadline, finishPractice]);

  const toggleFlag = (questionId: number) => {
    setFlagged((ids) =>
      ids.includes(questionId) ? ids.filter((id) => id !== questionId) : [...ids, questionId],
    );
  };

  const restart = () => {
    if (clock && practicing && !practiceResult) {
      void finishPractice('abandoned');
      return;
    }
    setClock(null);
    setExamConfig(null);
    setExamDeadline(null);
    setExamReview(false);
    setPracticing(false);
    setPracticeResult(null);
    setPracticeScope(undefined);
    setQuestions([]);
    setUserAnswers({});
    setExamError('');
  };

  const isCorrect = useCallback(
    (question: PracticeQuestion) =>
      hasExamAnswer(userAnswers[question.id]) &&
      objectiveCorrect(question, userAnswers[question.id]),
    [userAnswers],
  );

  return {
    banks,
    selectedBankId,
    setSelectedBankId,
    questions,
    userAnswers,
    loading,
    practicing,
    practiceResult,
    attemptKey: clock?.attemptKey,
    resumeQuestionId: clock?.attemptKey === resumePosition?.key ? resumePosition?.id : undefined,
    parkedDrafts,
    discardParkedPractice,
    pausePractice,
    resumePractice,
    startPractice,
    practiceScope,
    repeatPractice: () => startPractice(selectedBankId, studyMode, wrongLimit, practiceScope),
    startReview,
    reviewIds: practiceResult
      ? questions
          .filter(
            (question) =>
              flagged.includes(question.id) ||
              (!needsExamReview(question) &&
                (!hasExamAnswer(userAnswers[question.id]) ||
                  !objectiveCorrect(question, userAnswers[question.id]))),
          )
          .map((question) => question.id)
      : [],
    startExam,
    examConfig,
    examSeconds,
    examReview,
    examError,
    flagged,
    toggleFlag,
    studyMode,
    answerMode,
    answerModePreference,
    autoAdvance,
    selectAutoAdvance: (enabled: boolean) => {
      setAutoAdvance(enabled);
      rememberAutoAdvance(enabled);
    },
    selectAnswerMode: (mode: AnswerMode) => {
      setAnswerModePreference(mode);
      rememberAnswerMode(mode);
    },
    checkedIds,
    checkAnswer,
    selfAssessmentDrafts,
    setSelfAssessmentDraft: (id: number, value: SelfAssessmentDraft) => {
      setSelfAssessmentDrafts((drafts) => ({ ...drafts, [id]: value }));
    },
    beginExamReview: () => setExamReview(true),
    endExamReview: () => setExamReview(false),
    submitPaper: () =>
      void finishPractice(
        examDeadline !== null && Date.now() >= examDeadline ? 'timed_out' : 'submitted',
      ),
    savingLog,
    pendingAttempt,
    historyError,
    retryLog: () => {
      if (pendingAttempt) void saveLog(pendingAttempt);
    },
    handleAnswer,
    handleFillAnswer,
    toggleMultipleAnswer,
    restart,
    isCorrect,
  };
};

export type PracticeState = ReturnType<typeof usePractice>;
