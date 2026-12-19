import type { ExamQuota, PracticeAttemptInput, QuestionType } from '../../api/types';
import { hasExamAnswer } from '../../lib/practiceHelpers';
import { TYPE_LABELS } from '../../lib/questionLabels';
import type { PracticeAnswerMap, PracticeQuestion } from '../../types/viewModels';
import type { SelfAssessmentDraft } from './selfAssessment';

export type AnswerMode = 'paper' | 'feedback' | 'single';
export const PRACTICE_QUESTION_TYPES = Object.keys(TYPE_LABELS) as QuestionType[];

export type PracticeScope = {
  questionTypes?: QuestionType[];
  wrongQuestionIds?: number[];
  merge?: { subject: string; bankIds: number[] };
};

export function describePracticeTypes(types: QuestionType[] | undefined) {
  return types?.length ? types.map((type) => TYPE_LABELS[type]).join('、') : '';
}

export function usesAutomaticFeedback(mode: AnswerMode, type: QuestionType) {
  return mode !== 'paper' && (type === 'single' || type === 'boolean');
}

export const ANSWER_MODE_LABELS: Record<AnswerMode, string> = {
  paper: '整卷交卷',
  feedback: '逐题反馈',
  single: '单题练习',
};

export type StudyMode = 'ordered' | 'random' | 'study' | 'wrong' | 'review';
export type ExamConfig = {
  bankIds: number[];
  minutes: number;
  count?: number;
  quotas?: ExamQuota[];
};

export type AnswerTimes = Record<number, { first: string; last: string }>;
export type AttemptClock = { attemptKey: string; startedAt: number; pausedMs?: number };
export type PracticeDraft = {
  config: ExamConfig | null;
  deadline: number | null;
  mode: StudyMode;
  answerMode: AnswerMode;
  checkedIds: number[];
  selfAssessmentDrafts: Record<number, SelfAssessmentDraft>;
  wrongLimit?: number;
  scope?: PracticeScope;
  bankId: number | null;
  questions: PracticeQuestion[];
  userAnswers: PracticeAnswerMap;
  flagged: number[];
  clock: AttemptClock;
  answerTimes: AnswerTimes;
  pausedAt?: number;
};

export type PracticeDraftState = { active: PracticeDraft | null; parked: PracticeDraft[] };
export type PracticeBackupProgress = PracticeDraftState & { positions: Record<string, number> };
type StoredPracticeDrafts = Partial<PracticeBackupProgress> & { restoredReceipt?: string };
const DRAFTS_KEY = 'questpilot.practice-drafts';
const DRAFT_SAVE_INTERVAL_MS = 500;
let pendingDraft: PracticeDraftState | undefined;
let draftSaveTimer: number | undefined;

export const EXAM_DRAFT_KEY = 'questpilot.exam-draft';
export const PENDING_ATTEMPT_KEY = 'questpilot.pending-attempt';
const ANSWER_MODE_KEY = 'questpilot.practice-answer-mode';
const AUTO_ADVANCE_KEY = 'questpilot.practice-auto-advance';

export function readPendingPracticeAttempt(): PracticeAttemptInput | null {
  try {
    return JSON.parse(
      localStorage.getItem(PENDING_ATTEMPT_KEY) ?? 'null',
    ) as PracticeAttemptInput | null;
  } catch {
    return null;
  }
}

function readStoredPracticeDrafts() {
  return JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? 'null') as StoredPracticeDrafts | null;
}

function normalizeAnswerMode(value: unknown): AnswerMode {
  return value === 'feedback' || value === 'single' ? value : 'paper';
}

export function readAnswerModePreference(): AnswerMode {
  try {
    return normalizeAnswerMode(localStorage.getItem(ANSWER_MODE_KEY));
  } catch {
    return 'paper';
  }
}

export function rememberAnswerMode(mode: AnswerMode) {
  try {
    localStorage.setItem(ANSWER_MODE_KEY, mode);
  } catch {
    // A practice can still start when preferences cannot be saved.
  }
}

export function readAutoAdvancePreference() {
  try {
    return localStorage.getItem(AUTO_ADVANCE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function rememberAutoAdvance(enabled: boolean) {
  try {
    localStorage.setItem(AUTO_ADVANCE_KEY, String(enabled));
  } catch {
    // The preference still applies while the app is open.
  }
}

export const newClock = (startedAt = Date.now()): AttemptClock => ({
  attemptKey: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join(''),
  startedAt,
});

function normalizeDraft(draft: Partial<PracticeDraft> | null): PracticeDraft | null {
  try {
    if (
      !Array.isArray(draft?.questions) ||
      !draft.questions.length ||
      (draft.config && !Number.isFinite(draft.deadline))
    )
      return null;
    if (!draft.config && !draft.clock) return null;
    const start =
      draft.config && draft.deadline ? draft.deadline - draft.config.minutes * 60_000 : Date.now();
    const answerMode =
      draft.config || draft.mode === 'study' ? 'paper' : normalizeAnswerMode(draft.answerMode);
    const savedCheckedIds = new Set(
      answerMode !== 'paper' && Array.isArray(draft.checkedIds) ? draft.checkedIds : [],
    );
    return {
      config: draft.config ?? null,
      deadline: draft.deadline ?? null,
      mode: draft.mode ?? 'ordered',
      answerMode,
      checkedIds: draft.questions
        .map((question) => question.id)
        .filter((id) => savedCheckedIds.has(id) && hasExamAnswer(draft.userAnswers?.[id])),
      selfAssessmentDrafts: answerMode === 'paper' ? {} : (draft.selfAssessmentDrafts ?? {}),
      wrongLimit: draft.wrongLimit,
      scope: draft.config ? undefined : draft.scope,
      bankId: draft.bankId ?? (draft.config?.bankIds.length === 1 ? draft.config.bankIds[0] : null),
      questions: draft.questions,
      userAnswers: draft.userAnswers ?? {},
      flagged: draft.flagged ?? [],
      clock: draft.clock ?? newClock(start),
      answerTimes: draft.answerTimes ?? {},
      pausedAt: Number.isFinite(draft.pausedAt) ? draft.pausedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function readPracticeDrafts(): PracticeDraftState {
  if (pendingDraft) return pendingDraft;
  try {
    const stored = localStorage.getItem(DRAFTS_KEY);
    if (stored !== null) {
      const saved = JSON.parse(stored) as Partial<PracticeDraftState> | null;
      return {
        active: normalizeDraft(saved?.active ?? null),
        parked: Array.isArray(saved?.parked)
          ? saved.parked
              .map(normalizeDraft)
              .filter(
                (draft): draft is PracticeDraft =>
                  !!draft && !draft.config && draft.pausedAt !== undefined,
              )
          : [],
      };
    }
    return {
      active: normalizeDraft(JSON.parse(localStorage.getItem(EXAM_DRAFT_KEY) ?? 'null')),
      parked: [],
    };
  } catch {
    return { active: null, parked: [] };
  }
}

export function writePracticeDrafts(state: PracticeDraftState) {
  let previous: StoredPracticeDrafts | null = null;
  try {
    previous = readStoredPracticeDrafts();
  } catch {
    // A broken snapshot can be replaced by the current session.
  }
  const { positions, restoredReceipt } = previous ?? {};
  localStorage.setItem(DRAFTS_KEY, JSON.stringify({ ...state, positions, restoredReceipt }));
  pendingDraft = undefined;
  window.clearTimeout(draftSaveTimer);
  draftSaveTimer = undefined;
}

export function flushPracticeDraft() {
  window.clearTimeout(draftSaveTimer);
  draftSaveTimer = undefined;
  if (!pendingDraft) return;
  try {
    writePracticeDrafts(pendingDraft);
  } catch (error) {
    console.error('保存练习进度失败:', error);
  }
}

export function schedulePracticeDraft(state: PracticeDraftState) {
  pendingDraft = state;
  // Save periodically during continuous typing as well as after short bursts.
  draftSaveTimer ??= window.setTimeout(flushPracticeDraft, DRAFT_SAVE_INTERVAL_MS);
}

export const readPracticeDraft = () => readPracticeDrafts().active;

const QUESTION_POSITIONS_KEY = 'questpilot.practice-positions';
const QUESTION_POSITION_KEY = 'questpilot.practice-position';

function readPracticePositions(): Record<string, number> {
  return (
    readStoredPracticeDrafts()?.positions ??
    JSON.parse(localStorage.getItem(QUESTION_POSITIONS_KEY) ?? '{}') ??
    {}
  );
}

function writePracticePositions(positions: Record<string, number>) {
  const stored = readStoredPracticeDrafts();
  if (stored?.positions) {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify({ ...stored, positions }));
  } else {
    localStorage.setItem(QUESTION_POSITIONS_KEY, JSON.stringify(positions));
  }
}

export function forgetPracticeQuestion(attemptKey: string) {
  try {
    const positions = readPracticePositions();
    delete positions[attemptKey];
    writePracticePositions(positions);
    const legacy = JSON.parse(localStorage.getItem(QUESTION_POSITION_KEY) ?? 'null');
    if (legacy?.attemptKey === attemptKey) localStorage.removeItem(QUESTION_POSITION_KEY);
  } catch {
    // Completing a practice does not require the position cache.
  }
}

export const PRACTICE_MODE_LABELS: Record<StudyMode, string> = {
  ordered: '顺序练习',
  random: '随机练习',
  study: '背题模式',
  wrong: '错题重练',
  review: '复习卷',
};

export function rememberPracticeQuestion(attemptKey: string, questionId: number) {
  try {
    const positions = readPracticePositions();
    positions[attemptKey] = questionId;
    writePracticePositions(positions);
  } catch {
    // The current paper still works when storage is unavailable.
  }
}

function savedPosition(draft: PracticeDraft) {
  try {
    let saved = readPracticePositions()[draft.clock.attemptKey];
    if (saved === undefined && !readStoredPracticeDrafts()?.positions) {
      const legacy = JSON.parse(localStorage.getItem(QUESTION_POSITION_KEY) ?? 'null');
      if (legacy?.attemptKey === draft.clock.attemptKey) saved = legacy.questionId as number;
    }
    if (saved !== undefined && draft.questions.some((question) => question.id === saved))
      return saved;
  } catch {
    // A missing or invalid position falls back to the first unanswered question.
  }
}

export function getResumeQuestion(draft: PracticeDraft) {
  const saved = savedPosition(draft);
  if (saved !== undefined) return saved;
  return (
    draft.questions.find((question) => !hasExamAnswer(draft.userAnswers[question.id])) ??
    draft.questions[0]
  ).id;
}

export function capturePracticeBackup(): PracticeBackupProgress {
  const draftState = readPracticeDrafts();
  const positions = Object.fromEntries(
    [draftState.active, ...draftState.parked].flatMap((draft) => {
      if (!draft) return [];
      const id = savedPosition(draft);
      return id === undefined ? [] : [[draft.clock.attemptKey, id]];
    }),
  );
  return { ...draftState, positions };
}

export function restorePracticeBackup(progress: PracticeBackupProgress, receipt: string) {
  if (readStoredPracticeDrafts()?.restoredReceipt === receipt) return;
  const { active, parked } = readPracticeDrafts();
  if (active || parked.length || readPendingPracticeAttempt()) {
    throw new Error('当前设备已有练习进度，无法写入备份草稿。');
  }
  localStorage.setItem(DRAFTS_KEY, JSON.stringify({ ...progress, restoredReceipt: receipt }));
}
