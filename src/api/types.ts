import type { z } from 'zod';
import type {
  QuestionTypeSchema,
  ThemeTypeSchema,
  QuestionBankSchema,
  QuestionOptionSchema,
  QuestionSchema,
  ApiConfigSchema,
  AiParseResultSchema,
} from './schemas';

export type QuestionType = z.infer<typeof QuestionTypeSchema>;
export type ThemeType = z.infer<typeof ThemeTypeSchema>;
export type QuestionBank = z.infer<typeof QuestionBankSchema>;
export type QuestionOption = z.infer<typeof QuestionOptionSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type ApiConfig = z.infer<typeof ApiConfigSchema>;
export type AiParseResult = z.infer<typeof AiParseResultSchema>;

export interface CreateQuestionBankInput {
  name: string;
  description?: string;
  subject?: string;
  chapter?: string;
}

export interface CreateQuestionInput {
  bankId?: number;
  type: QuestionType;
  content: string;
  options?: QuestionOption[] | null;
  answer: string;
  analysis?: string | null;
  sourceMeta?: Record<string, unknown> | null;
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface QueryOptions {
  page?: number;
  pageSize?: number;
  type?: QuestionType | null;
}

export interface DashboardStats {
  completedAttempts?: number;
  totalQuestions: number;
  todayQuestions: number;
  weekQuestions: number;
  typeDistribution: Array<{ type: QuestionType; count: number }>;
}

export interface OperationLog {
  id: number;
  action: string;
  detail: string;
  createdAt: string;
}

export interface DraftData {
  type: QuestionType;
  content: string;
  options?: QuestionOption[];
  answer?: string;
  answers?: string[];
  fillAnswers?: string[];
  analysis?: string;
  savedAt: string;
}

export interface ParseError {
  row?: number;
  index?: number;
  field?: string;
  message: string;
}

export interface ParseResult {
  valid: CreateQuestionInput[];
  errors: ParseError[];
  totalRows: number;
}

export interface ImportResult {
  success: number;
  failed: number;
  errors: ParseError[];
}

export interface FileSelectionResult {
  success: boolean;
  canceled: boolean;
  filePath: string | null;
}

export interface SaveDialogResult {
  success: boolean;
  canceled: boolean;
  filePath?: string;
  count?: number;
}

export interface ApiConnectionResult {
  success: boolean;
  message?: string;
}

export interface LegacyDatabaseCandidate {
  path: string;
  exists: boolean;
  hasUserData: boolean;
  inspectError?: string | null;
}

export interface LegacyDatabaseStatus {
  targetPath: string;
  targetExists: boolean;
  targetHasUserData: boolean;
  candidates: LegacyDatabaseCandidate[];
  recommendedAction: string;
}

export interface LegacyDatabaseReplaceResult {
  success: boolean;
  backupPath?: string | null;
  targetPath?: string;
}

export interface AiMessage {
  role: string;
  content: string;
}

export interface AiChatResult {
  success: boolean;
  message?: string;
  content: string;
}

export interface Prompt {
  id: number;
  name: string;
  content: string;
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatHistory {
  id: number;
  title?: string | null;
  messages: unknown;
  promptId?: number | null;
  createdAt: string;
  updatedAt: string;
}

export type PracticeAttemptStatus = 'submitted' | 'timed_out' | 'abandoned';
export type PracticeAttemptMode = 'ordered' | 'random' | 'wrong' | 'exam' | 'review';

export interface PracticeAttemptQuestion {
  bankId: number;
  questionId: number;
  position: number;
  snapshot: Pick<Question, 'type' | 'content' | 'options' | 'answer' | 'analysis'> & {
    flagged?: boolean;
    points?: number;
    rubric?: string | null;
    code?: string | null;
    fillAnswers?: string[][];
  };
  answer: string | string[] | null;
  outcome: 'correct' | 'incorrect' | 'unanswered' | 'review';
  isCorrect: boolean | null;
  firstAnswerAt: string | null;
  lastAnswerAt: string | null;
}

export interface PracticeAttemptInput {
  attemptKey: string;
  mode: PracticeAttemptMode;
  status: PracticeAttemptStatus;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  questions: PracticeAttemptQuestion[];
  selfAssessments?: SelfAssessment[];
}

export interface PracticeAttemptSummary extends Omit<PracticeAttemptInput, 'questions'> {
  id: number;
  bankCount: number;
  total: number;
  answered: number;
  graded: number;
  correct: number;
}

export type PracticeAttemptReview = Omit<PracticeAttemptInput, 'selfAssessments'>;

export interface PracticeHistory {
  sessions: PracticeAttemptSummary[];
  totalSessions: number;
  completedSessions: number;
  averageDurationMs: number;
  byType: {
    questionType: QuestionType;
    seen: number;
    answered: number;
    graded: number;
    correct: number;
  }[];
}

export interface PracticeRecordInput {
  bankId: number;
  total: number;
  correct: number;
  wrong: number;
  accuracy: number;
}

export interface PracticeRecord extends PracticeRecordInput {
  id: number;
  createdAt: string;
}

export interface PracticeStats {
  bankId: number;
  bankName: string;
  practiceCount: number;
  avgAccuracy: number;
  lastPractice?: string | null;
}

export interface WrongBookPracticeResult {
  questionId: number;
  bankId: number;
  isCorrect: boolean;
}

export interface DuplicateGroup {
  keepId: number;
  duplicateIds: number[];
  sampleContent: string;
  count: number;
}

export interface DedupResult {
  groups: DuplicateGroup[];
  totalDuplicateCount: number;
}

export interface WrongBookItem {
  questionId: number;
  bankId: number;
  wrongCount: number;
  correctCount: number;
  addedAt: string;
  lastWrongAt: string;
  question: Question;
}

export interface ExamQuota {
  kind: QuestionType;
  count: number;
  points: number;
}

export interface ExamTemplate {
  name: string;
  bankIds: number[];
  minutes: number;
  quotas: ExamQuota[];
}

export interface SelfAssessment {
  questionId: number;
  score: number | null;
  note: string;
  checkedPoints?: string[];
}

export type LearningHistoryScope =
  | { kind: 'all' }
  | { kind: 'subject'; name: string }
  | { kind: 'uncategorized' };

export interface AnalyticsFilter {
  since?: string;
  until?: string;
  subject?: string;
  chapter?: string;
  bankId?: number;
  mode?: PracticeAttemptMode;
}

export interface AnswerMetrics {
  seen: number;
  answered: number;
  graded: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  flagged: number;
  pendingSelf: number;
  selfGraded: number;
  partialSelf: number;
  missingReference: number;
  earnedPoints: number;
  gradedPoints: number;
}

export interface AnalyticsActivity {
  completed: number;
  timedOut: number;
  abandoned: number;
  durationMs: number;
  averageMs: number | null;
  medianMs: number | null;
  shortestMs: number | null;
  longestMs: number | null;
}

export interface AnalyticsBreakdown {
  key: string;
  label: string;
  completed: number;
  answers: AnswerMetrics;
}

export interface AnalyticsQuestion {
  questionId: number;
  bankId: number;
  questionType: QuestionType;
  content: string;
  available: boolean;
  answers: AnswerMetrics;
  lastAt: string;
  lastResult:
    | 'correct'
    | 'incorrect'
    | 'unanswered'
    | 'pending_self'
    | 'missing_reference'
    | 'self_graded'
    | 'partial';
  recovered: number;
}

export interface MarkedQuestion {
  questionId: number;
  bankId: number;
  subject: string | null;
  bankName: string;
  questionType: QuestionType;
  content: string;
  submitted: number;
  drafts: number;
  lastSubmission: string | null;
}

export interface TodayReviewItem {
  questionId: number;
  subject: string | null;
  bankName: string;
  content: string;
  wrongSinceCorrect: number;
  unanswered: boolean;
  flagged: boolean;
}

export interface PracticeAnalytics {
  activity: AnalyticsActivity;
  answers: AnswerMetrics;
  uniqueQuestions: number;
  days: Array<{ day: string; activity: AnalyticsActivity; answers: AnswerMetrics }>;
  byType: AnalyticsBreakdown[];
  byBank: AnalyticsBreakdown[];
  byMode: AnalyticsBreakdown[];
  bySubject: AnalyticsBreakdown[];
  byChapter: AnalyticsBreakdown[];
  questions: AnalyticsQuestion[];
  recent: Array<{
    sessionId: number;
    finishedAt: string;
    mode: PracticeAttemptMode;
    status: PracticeAttemptStatus;
    durationMs: number;
    banks: number[];
    answers: AnswerMetrics;
  }>;
}
